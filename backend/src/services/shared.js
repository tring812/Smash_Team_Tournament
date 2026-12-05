'use strict';
/**
 * Tiện ích nội bộ dùng chung giữa tournamentService và các service theo khu vực
 * (categoryService, entryService, matchService). Không phụ thuộc service nào → không vòng require.
 * Chỉ dùng nội bộ trong services/, không export ra ngoài tầng service.
 */

const { roundRobin } = require('../domain/draw');
const { roundLabel } = require('../domain/bracket');
const { effectiveRules } = require('../domain/roundRules');
const { notFound, unprocessable } = require('../errors');

/** @typedef {import('./tournamentService').Queryable} Queryable */

/** Trận đã bắt đầu hoặc có kết quả, kể cả khi trạng thái trước truất quyền đang được lưu để khôi phục. */
const STARTED_SQL = `(status IN ('live', 'finished', 'walkover') OR games <> '[]'::jsonb
  OR pre_cancel->>'status' IN ('live', 'finished', 'walkover'))`;

/** Trận đã gọi vào sân nhưng chưa có điểm ("Mời ra sân") — chưa "bắt đầu" nhưng đang chiếm sân / VĐV. */
const CALLED_SQL = `(called_at IS NOT NULL AND status IN ('pending', 'scheduled'))`;
/** Trận đang chiếm sân (đang đánh, hoặc đã gọi mà chưa bắt đầu). `alias`: tiền tố bảng, vd 'm.'. */
const occupyingSql = (alias = '') => `(${alias}status = 'live' OR (${alias}called_at IS NOT NULL AND ${alias}status IN ('pending', 'scheduled')))`;
/**
 * Người chấm hiệu lực của trận: "chưa có trọng tài" → không ai; gán riêng → người đó; không thì trọng tài sân.
 * `m`: bí danh bảng matches; `courtRef`: biểu thức SQL ra user_id trọng tài sân của trận.
 */
const effectiveRefSql = (m, courtRef) => `CASE WHEN ${m}.no_referee THEN NULL ELSE COALESCE(${m}.referee_user_id, ${courtRef}) END`;
/** Bản JS của effectiveRefSql. @param {boolean} noReferee @param {string|null|undefined} refereeUserId @param {string|null|undefined} courtRefId */
const effectiveRef = (noReferee, refereeUserId, courtRefId) => (noReferee ? null : refereeUserId ?? courtRefId ?? null);
/** Bản JS của occupyingSql cho một dòng matches. @param {{ status: string, called_at?: unknown }} r */
const isOccupying = (r) => r.status === 'live' || Boolean(r.called_at && ['pending', 'scheduled'].includes(r.status));
/** Xoá cờ "VĐV chưa vào sân" (SET …) khi trận bắt đầu / có điểm / có kết quả / bị rút về / được gọi lại. */
const CLEAR_NO_SHOW = 'no_show_side = NULL, no_show_reported_at = NULL';

/** Đội (e) thuộc nội dung (c) vẫn còn trong phạm vi thi đấu. */
const DISQUALIFIABLE_ENTRY_SQL = `(e.disqualified_at IS NULL AND (
  c.stage IN ('setup', 'groups') OR (c.stage = 'knockout' AND EXISTS (
    SELECT 1 FROM matches m WHERE m.category_id = c.id AND m.stage = 'knockout'
      AND m.status IN ('pending', 'scheduled', 'live') AND e.id IN (m.entry_a_id, m.entry_b_id)
  ))))`;

/**
 * Chạy nhiều truy vấn độc lập: song song trên Pool (giảm còn 1 vòng mạng), tuần tự trên transaction client.
 * @param {Queryable & { connect?: Function }} db @param {Array<[string, unknown[]?]>} queries
 */
async function runQueries(db, queries) {
  if (typeof db.connect === 'function') return Promise.all(queries.map(([sql, params]) => db.query(sql, params)));
  const out = [];
  for (const [sql, params] of queries) out.push(await db.query(sql, params));
  return out;
}

/**
 * Chèn các trận vòng tròn cho một bảng (1 câu lệnh batch).
 * @param {Queryable} c @param {any} cat @param {string} groupId @param {string[]} entryIds
 */
async function insertRoundRobin(c, cat, groupId, entryIds) {
  const pairs = roundRobin(entryIds);
  if (!pairs.length) return 0;
  await c.query(
    `INSERT INTO matches (tournament_id, category_id, stage, group_id, round, position, entry_a_id, entry_b_id)
     SELECT $1, $2, 'group', $3, r, p, a, b
       FROM unnest($4::int[], $5::int[], $6::uuid[], $7::uuid[]) AS v(r, p, a, b)`,
    [cat.tournament_id, cat.id, groupId,
      pairs.map((p) => p.round), pairs.map((_, pos) => pos), pairs.map((p) => p.a), pairs.map((p) => p.b)],
  );
  return pairs.length;
}

/**
 * Từng VĐV của một đội: { athleteId, name }. athleteId (hồ sơ VĐV theo giải) KHÔNG phải dữ liệu cá nhân — chỉ để
 * client phân biệt hai người trùng tên (ô tìm VĐV gom theo người). MSSV/SĐT không bao giờ trả ở đây.
 */
function playersOfEntry(p1, p1Aid, p2, p2Aid) {
  return [p1 ? { athleteId: p1Aid ?? null, name: p1 } : null, p2 ? { athleteId: p2Aid ?? null, name: p2 } : null].filter(Boolean);
}

/** @param {any} e entries row */
const entryPlayers = (e) => (e ? playersOfEntry(e.player1_name, e.player1_athlete_id, e.player2_name, e.player2_athlete_id) : []);

/**
 * Mã đội theo nội dung: "<mã nội dung>-<bảng><vị trí trong bảng>", vd MS-A1. Chưa chia bảng → null.
 * BTC dùng mã này để tìm cặp đấu khi xếp sân tay.
 * @param {string} catCode @param {string|null} groupName @param {number|null} position
 */
function entryCode(catCode, groupName, position) {
  return groupName && position ? `${catCode}-${groupName}${position}` : null;
}

/** @param {Queryable} db @param {string} categoryId */
async function loadCategory(db, categoryId, lock = false) {
  const { rows } = await db.query(
    `SELECT * FROM categories WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [categoryId],
  );
  if (!rows[0]) throw notFound('Không tìm thấy nội dung thi đấu');
  return rows[0];
}

/**
 * Xoá hồ sơ VĐV không còn ở đội nào (sau khi xoá đội / nội dung) — không giữ MSSV/SĐT không còn dùng.
 * @param {Queryable} c @param {string} tid
 */
async function pruneAthletes(c, tid) {
  await c.query(
    `DELETE FROM athletes a WHERE a.tournament_id = $1
       AND NOT EXISTS (SELECT 1 FROM entries e WHERE a.id IN (e.player1_athlete_id, e.player2_athlete_id))`, [tid],
  );
}

/**
 * Dọn phân công sân và trận chưa kết thúc khi gỡ nhân sự / trọng tài khỏi giải.
 * @param {Queryable} c @param {string} tid @param {string} userId @param {string} actorId
 */
async function clearStaffAssignments(c, tid, userId, actorId) {
  await c.query('DELETE FROM court_referees WHERE tournament_id = $1 AND user_id = $2', [tid, userId]);
  const { rows: unassigned } = await c.query(
    `UPDATE matches SET referee_user_id = NULL, version = version + 1, updated_at = now()
      WHERE tournament_id = $1 AND referee_user_id = $2 AND status IN ('pending', 'scheduled', 'live')
      RETURNING id, games`, [tid, userId],
  );
  for (const m of unassigned) {
    await c.query(
      `INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, 'assign_referee', $3::jsonb)`,
      [m.id, actorId, JSON.stringify(m.games)],
    );
  }
  return unassigned.length;
}

/** Kiểm tra người dùng là trọng tài/BTC đang hoạt động của giải và trả họ tên. */
async function requireStaffName(c, tid, userId) {
  const { rows } = await c.query(
    `SELECT u.full_name FROM tournament_staff s JOIN users u ON u.id = s.user_id
      WHERE s.tournament_id = $1 AND s.user_id = $2 AND u.disabled_at IS NULL`,
    [tid, userId],
  );
  if (!rows[0]) throw unprocessable('Người này chưa là trọng tài/BTC của giải (hoặc tài khoản đã bị khoá)');
  return rows[0].full_name;
}

/**
 * Tên hiển thị của sân `n`: số hiệu BTC đặt (`tournaments.court_labels[n-1]`), không có thì chính số sân.
 * @param {unknown} labels @param {number|null|undefined} n
 */
const courtName = (labels, n) => (n == null ? '?' : (Array.isArray(labels) && String(labels[n - 1] ?? '').trim()) || String(n));

/** Hàm đổi số sân → tên sân của giải (đọc `court_labels` một lần) — dùng trong thông báo lỗi. @param {Queryable} c @param {string} tid */
async function courtNamer(c, tid) {
  const labels = (await c.query('SELECT court_labels FROM tournaments WHERE id = $1', [tid])).rows[0]?.court_labels;
  return (/** @type {number|null|undefined} */ n) => courtName(labels, n);
}

/**
 * SELECT trận đầy đủ cho `presentMatch`, đọc từ `source` — bảng `matches` hoặc CTE `upd` có cùng cột.
 * @param {'matches'|'upd'} source
 */
const matchSelectFrom = (source) => `
  SELECT m.id, m.tournament_id, m.category_id, cat.code AS category_code, cat.name AS category_name,
         m.stage, g.name AS group_name, m.round, m.position, m.is_third_place, m.status, m.games, m.court, m.scheduled_at, m.called_at,
         m.slot_id, m.planned_court, m.slot_minutes,
         m.version, m.updated_at, m.referee_user_id, ru.full_name AS referee_name, m.no_referee,
         m.no_show_side, m.no_show_reported_at,
         cr.user_id AS court_referee_id, cru.full_name AS court_referee_name,
         m.entry_a_id, m.entry_b_id, m.winner_entry_id,
         ga.name AS a_group, gma.position AS a_pos, gb.name AS b_group, gmb.position AS b_pos,
         ea.player1_name AS a_p1, ea.player2_name AS a_p2, ea.club AS a_club, ea.disqualified_at IS NOT NULL AS a_dq,
         eb.player1_name AS b_p1, eb.player2_name AS b_p2, eb.club AS b_club, eb.disqualified_at IS NOT NULL AS b_dq,
         ea.player1_athlete_id AS a_p1_aid, ea.player2_athlete_id AS a_p2_aid,
         eb.player1_athlete_id AS b_p1_aid, eb.player2_athlete_id AS b_p2_aid,
         cat.points_to_win, cat.max_points, cat.games_to_win, cat.round_rules, mt.status AS tournament_status, mt.court_labels,
         (SELECT max(k.round) FROM matches k WHERE k.category_id = m.category_id AND k.stage = 'knockout') AS ko_rounds,
         -- Vòng đầu của nhánh có ô miễn đấu → "Trận phụ" (chỉ tính cho trận vòng 1 của nhánh).
         (m.stage = 'knockout' AND m.round = 1 AND NOT m.is_third_place AND EXISTS (
           SELECT 1 FROM matches k WHERE k.category_id = m.category_id AND k.stage = 'knockout' AND k.round = 1 AND k.status = 'bye'
         )) AS ko_play_in
    FROM ${source} m
    JOIN categories cat ON cat.id = m.category_id
    JOIN tournaments mt ON mt.id = m.tournament_id
    LEFT JOIN groups g ON g.id = m.group_id
    LEFT JOIN entries ea ON ea.id = m.entry_a_id
    LEFT JOIN entries eb ON eb.id = m.entry_b_id
    LEFT JOIN group_members gma ON gma.entry_id = m.entry_a_id
    LEFT JOIN groups ga ON ga.id = gma.group_id
    LEFT JOIN group_members gmb ON gmb.entry_id = m.entry_b_id
    LEFT JOIN groups gb ON gb.id = gmb.group_id
    LEFT JOIN users ru ON ru.id = m.referee_user_id
    LEFT JOIN court_referees cr ON cr.tournament_id = m.tournament_id AND cr.court = m.court
    LEFT JOIN users cru ON cru.id = cr.user_id`;
const MATCH_SELECT = matchSelectFrom('matches');

/** Định dạng trận cho client. */
function presentMatch(r) {
  const label = (p1, p2) => (p1 ? (p2 ? `${p1} / ${p2}` : p1) : null);
  return {
    id: r.id,
    tournamentId: r.tournament_id,
    // Giải đã kết thúc ('completed') → Bàn điểm khoá nhập điểm.
    tournamentStatus: r.tournament_status,
    category: { id: r.category_id, code: r.category_code, name: r.category_name },
    stage: r.stage,
    groupName: r.group_name,
    round: r.round,
    isThirdPlace: Boolean(r.is_third_place),
    roundLabel: r.is_third_place ? 'Tranh hạng Ba–Tư' : r.stage === 'knockout' ? roundLabel(r.round, r.ko_rounds, Boolean(r.ko_play_in)) : `Lượt ${r.round}`,
    position: r.position,
    status: r.status,
    games: r.games,
    court: r.court,
    // Số hiệu sân của giải (phần tử i = tên sân i+1, rỗng = số sân) → giao diện hiện đúng tên sân ở mọi nơi.
    courtLabels: r.court_labels ?? [],
    scheduledAt: r.scheduled_at,
    // Ô trên lưới lịch sân: khung + sân dự kiến (trận đã gọi sang sân khác vẫn giữ ô cũ).
    slotId: r.slot_id ?? null,
    plannedCourt: r.called_at ? r.planned_court ?? r.court : r.court,
    slotMinutes: r.slot_minutes ?? null,
    // Đã gọi vào sân nhưng chưa có điểm (status vẫn pending/scheduled).
    calledAt: ['pending', 'scheduled'].includes(r.status) ? r.called_at ?? null : null,
    // Lúc trận được gọi vào sân (giữ cả khi đang đánh) → BTC biết sân đã chiếm bao lâu.
    courtSince: r.called_at ?? null,
    version: r.version,
    updatedAt: r.updated_at,
    referee: r.referee_user_id ? { id: r.referee_user_id, name: r.referee_name } : null,
    courtReferee: r.court_referee_id ? { id: r.court_referee_id, name: r.court_referee_name } : null,
    // BTC chọn "Chưa có trọng tài": không theo trọng tài sân, chỉ BTC nhập điểm.
    noReferee: Boolean(r.no_referee),
    // Trọng tài báo VĐV đã được gọi mà chưa vào sân: bên vắng + lúc báo.
    noShow: r.no_show_side ? { side: r.no_show_side, at: r.no_show_reported_at } : null,
    a: r.entry_a_id ? {
      id: r.entry_a_id, name: label(r.a_p1, r.a_p2), club: r.a_club, disqualified: Boolean(r.a_dq),
      code: entryCode(r.category_code, r.a_group, r.a_pos),
      players: playersOfEntry(r.a_p1, r.a_p1_aid, r.a_p2, r.a_p2_aid),
    } : null,
    b: r.entry_b_id ? {
      id: r.entry_b_id, name: label(r.b_p1, r.b_p2), club: r.b_club, disqualified: Boolean(r.b_dq),
      code: entryCode(r.category_code, r.b_group, r.b_pos),
      players: playersOfEntry(r.b_p1, r.b_p1_aid, r.b_p2, r.b_p2_aid),
    } : null,
    winner: r.winner_entry_id ? (r.winner_entry_id === r.entry_a_id ? 'a' : 'b') : null,
    rules: effectiveRules(r, r.stage, r.round, r.ko_rounds, r.is_third_place),
  };
}

module.exports = {
  STARTED_SQL, CALLED_SQL, occupyingSql, isOccupying, effectiveRefSql, effectiveRef, CLEAR_NO_SHOW, DISQUALIFIABLE_ENTRY_SQL, runQueries, insertRoundRobin, playersOfEntry, entryPlayers, entryCode,
  loadCategory, pruneAthletes, clearStaffAssignments, requireStaffName, matchSelectFrom, MATCH_SELECT, presentMatch, courtName, courtNamer,
};
