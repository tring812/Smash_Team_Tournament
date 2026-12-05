'use strict';
/**
 * Điều phối theo SÂN — cách chạy giải phong trào thực tế: lịch giờ chỉ là dự kiến, sân nào trống thì
 * BTC "gọi" trận kế tiếp vào sân đó.
 *
 *  - Sân BẬN khi có trận đang đánh (status 'live') hoặc trận đã gọi vào sân mà chưa có điểm
 *    (called_at IS NOT NULL, status 'pending'/'scheduled').
 *  - VĐV BẬN khi đang ở một trận như trên (kể cả nội dung khác) → không gọi trận khác của họ.
 *  - VĐV vừa đánh xong < `rest_minutes` phút (cài đặt giải, mặc định 10) được ưu tiên nghỉ (gợi ý né, BTC vẫn gọi được).
 *  - Gợi ý "trận kế tiếp" cho từng sân trống: tham lam, ưu tiên trận lịch dự kiến ở chính sân đó,
 *    rồi trận có giờ dự kiến sớm nhất, rồi theo vòng — giống cách trọng tài bàn chính gọi trận.
 */
const { notFound, conflict, unprocessable } = require('../errors');
const {
  withTx, requireOrganizer, logEvent, participantKey, FINAL_STATUSES, assertTournamentOpen,
} = require('./tournamentService');
const { presentMatch, MATCH_SELECT, requireStaffName, runQueries, CLEAR_NO_SHOW, occupyingSql, isOccupying, effectiveRefSql, effectiveRef, courtNamer } = require('./shared');

/** Tên sân hiển thị trong thông báo (số hiệu BTC đặt). @param {Queryable} c @param {string} tid @param {number|null|undefined} n */
const cname = async (c, tid, n) => (await courtNamer(c, tid))(n);

/** @typedef {import('./tournamentService').Pool} Pool */
/** @typedef {import('./tournamentService').Queryable} Queryable */
/** @typedef {import('./tournamentService').Viewer} Viewer */


/** Trận đang chiếm sân/VĐV (SQL, alias m). */
const OCCUPYING = occupyingSql('m.');

/** Cột người chơi để tính khoá VĐV (chống 1 người ở 2 sân). */
const PLAYER_COLS = `ea.player1_athlete_id AS a1a, ea.player1_user_id AS a1u, ea.player1_name AS a1n,
  ea.player2_athlete_id AS a2a, ea.player2_user_id AS a2u, ea.player2_name AS a2n,
  eb.player1_athlete_id AS b1a, eb.player1_user_id AS b1u, eb.player1_name AS b1n,
  eb.player2_athlete_id AS b2a, eb.player2_user_id AS b2u, eb.player2_name AS b2n`;

/** @param {any} r @returns {{ key: string, name: string }[]} */
function playersOf(r) {
  return [[r.a1a, r.a1u, r.a1n], [r.a2a, r.a2u, r.a2n], [r.b1a, r.b1u, r.b1n], [r.b2a, r.b2u, r.b2n]]
    .filter(([, , n]) => n)
    .map(([a, u, n]) => ({ key: /** @type {string} */ (participantKey(a, u, n)), name: n }));
}


/** Trọng tài hiệu lực của trận (SQL, alias m): gán riêng, không thì trọng tài sân. */
const EFFECTIVE_REF = effectiveRefSql('m', '(SELECT cr.user_id FROM court_referees cr WHERE cr.tournament_id = m.tournament_id AND cr.court = m.court)');

/** VĐV `athleteId` là một người chơi của trận (SQL, alias m). */
const PLAYS_IN = (param) => `EXISTS (SELECT 1 FROM entries e WHERE e.id IN (m.entry_a_id, m.entry_b_id)
  AND ${param} IN (e.player1_athlete_id, e.player2_athlete_id))`;

/**
 * Người kiêm trọng tài: VĐV của trận `r` (cột từ PLAYER_COLS) có gắn tài khoản → Map user_id → tên VĐV.
 * @param {Queryable} c @param {any} r @returns {Promise<Map<string, string>>}
 */
async function linkedPlayerUsers(c, r) {
  const ids = [r.a1a, r.a2a, r.b1a, r.b2a].filter(Boolean);
  if (!ids.length) return new Map();
  const { rows } = await c.query('SELECT user_id, full_name FROM athletes WHERE id = ANY($1::uuid[]) AND user_id IS NOT NULL', [ids]);
  return new Map(rows.map((x) => [x.user_id, x.full_name]));
}

/** @param {Queryable} c @param {string} tid @param {number|null} court @returns {Promise<string|null>} */
async function courtRefereeOf(c, tid, court) {
  if (court === null || court === undefined) return null;
  return (await c.query('SELECT user_id FROM court_referees WHERE tournament_id = $1 AND court = $2', [tid, court])).rows[0]?.user_id ?? null;
}

/**
 * Mỗi lượt một trọng tài chỉ cầm một sân: `userId` có đang là trọng tài hiệu lực của trận KHÁC cùng lượt với trận `m` không.
 *  - `live`: trận m đang / sắp ở sân → so với các trận đang chiếm sân (`REFEREE_BUSY`).
 *  - không `live`: so với các trận có khung giờ giao với (`at`, thời lượng của m) ở sân khác (`REFEREE_TAKEN`).
 * @param {Queryable} c @param {any} m @param {string|null} userId
 * @param {{ live: boolean, at?: string|Date|null, court?: number|null }} opts
 * @returns {Promise<{ code: 'REFEREE_BUSY'|'REFEREE_TAKEN', message: string } | null>}
 */
async function findRefereeClash(c, m, userId, opts) {
  if (!userId) return null;
  // Người kiêm VĐV: không cầm còi khi đang thi đấu (kể cả chính trận này) / có trận thi đấu cùng khung giờ.
  const athleteId = (await c.query('SELECT id FROM athletes WHERE tournament_id = $1 AND user_id = $2', [m.tournament_id, userId])).rows[0]?.id;
  if (athleteId) {
    const at = opts.live ? null : (opts.at === undefined ? m.scheduled_at : opts.at);
    const p = (await c.query(
      `SELECT m.id, m.court FROM matches m JOIN tournaments t ON t.id = m.tournament_id
        WHERE m.tournament_id = $1 AND ${PLAYS_IN('$2::uuid')} AND (m.id = $3 OR (${opts.live ? OCCUPYING : `m.status IN ('pending', 'scheduled', 'live')
          AND $4::timestamptz IS NOT NULL AND m.scheduled_at IS NOT NULL
          AND m.scheduled_at < $4::timestamptz + make_interval(mins => COALESCE($5::int, t.slot_minutes))
          AND m.scheduled_at + make_interval(mins => COALESCE(m.slot_minutes, t.slot_minutes)) > $4::timestamptz`}))
        LIMIT 1`,
      opts.live ? [m.tournament_id, athleteId, m.id] : [m.tournament_id, athleteId, m.id, at ? new Date(at).toISOString() : null, m.slot_minutes ?? null],
    )).rows[0];
    if (p) {
      return p.id === m.id
        ? { code: opts.live ? 'REFEREE_BUSY' : 'REFEREE_TAKEN', message: 'Trọng tài này là VĐV của chính trận này' }
        : opts.live
          ? { code: 'REFEREE_BUSY', message: `Trọng tài này đang thi đấu ở sân ${await cname(c, m.tournament_id, p.court)}` }
          : { code: 'REFEREE_TAKEN', message: `Trọng tài này có trận thi đấu ở sân ${await cname(c, m.tournament_id, p.court)} cùng khung giờ` };
    }
  }
  if (opts.live) {
    const r = (await c.query(
      `SELECT m.court FROM matches m WHERE m.tournament_id = $1 AND m.id <> $2 AND ${OCCUPYING} AND ${EFFECTIVE_REF} = $3 LIMIT 1`,
      [m.tournament_id, m.id, userId],
    )).rows[0];
    return r ? { code: 'REFEREE_BUSY', message: `Trọng tài này đang chấm trận ở sân ${await cname(c, m.tournament_id, r.court)} — mỗi lượt một trọng tài chỉ cầm một sân` } : null;
  }
  const at = opts.at === undefined ? m.scheduled_at : opts.at;
  if (!at) return null;
  const court = opts.court === undefined ? m.court : opts.court;
  const r = (await c.query(
    `SELECT m.court FROM matches m JOIN tournaments t ON t.id = m.tournament_id
      WHERE m.tournament_id = $1 AND m.id <> $2 AND m.status IN ('pending', 'scheduled', 'live')
        AND m.scheduled_at IS NOT NULL AND m.court IS DISTINCT FROM $4::int
        AND m.scheduled_at < $3::timestamptz + make_interval(mins => COALESCE($5::int, t.slot_minutes))
        AND m.scheduled_at + make_interval(mins => COALESCE(m.slot_minutes, t.slot_minutes)) > $3::timestamptz
        AND ${EFFECTIVE_REF} = $6 LIMIT 1`,
    [m.tournament_id, m.id, new Date(at).toISOString(), court, m.slot_minutes ?? null, userId],
  )).rows[0];
  return r ? { code: 'REFEREE_TAKEN', message: `Trọng tài của trận đã được phân công ở sân ${await cname(c, m.tournament_id, r.court)} cùng khung giờ — mỗi lượt một trọng tài chỉ cầm một sân` } : null;
}

/**
 * Bảng điều phối: từng sân (trọng tài, trận đang chiếm sân, gợi ý trận kế tiếp) + hàng chờ.
 * @param {Queryable} db @param {Viewer} viewer @param {string} tid
 * @param {{ now?: Date }} [opts]
 */
async function courtBoard(db, viewer, tid, opts = {}) {
  await requireOrganizer(db, tid, viewer);
  const now = opts.now ?? new Date();
  const [tRes, openRes, doneRes, refsRes, linkRes] = await runQueries(db, [
    ['SELECT courts, rest_minutes FROM tournaments WHERE id = $1', [tid]],
    [`SELECT sel.*, ${PLAYER_COLS}
        FROM (${MATCH_SELECT} WHERE m.tournament_id = $1 AND m.status IN ('pending', 'scheduled', 'live')) sel
        LEFT JOIN entries ea ON ea.id = sel.entry_a_id
        LEFT JOIN entries eb ON eb.id = sel.entry_b_id`, [tid]],
    [`SELECT m.finished_at, ${PLAYER_COLS} FROM matches m
        LEFT JOIN entries ea ON ea.id = m.entry_a_id LEFT JOIN entries eb ON eb.id = m.entry_b_id
       WHERE m.tournament_id = $1 AND m.status IN ('finished', 'walkover')
         AND m.finished_at > now() - make_interval(mins => (SELECT rest_minutes FROM tournaments WHERE id = $1))`,
      [tid]],
    [`SELECT cr.court, cr.user_id, u.full_name FROM court_referees cr JOIN users u ON u.id = cr.user_id WHERE cr.tournament_id = $1`, [tid]],
    ['SELECT id, user_id, full_name FROM athletes WHERE tournament_id = $1 AND user_id IS NOT NULL', [tid]],
  ]);
  const t = tRes.rows[0];
  if (!t) throw notFound('Không tìm thấy giải');
  const rows = openRes.rows;
  /** @type {Map<string, Date>} */
  const lastFinished = new Map();
  for (const d of doneRes.rows) {
    for (const p of playersOf(d)) {
      const prev = lastFinished.get(p.key);
      if (!prev || prev < d.finished_at) lastFinished.set(p.key, d.finished_at);
    }
  }
  const refs = refsRes.rows;

  /** @type {Map<string, { court: number|null, label: string }>} người chơi → trận đang chiếm */
  const busy = new Map();
  /** Người kiêm trọng tài: tài khoản → khoá VĐV. */
  const athleteKeyOf = new Map(linkRes.rows.map((a) => [a.user_id, { key: `a:${a.id}`, name: a.full_name }]));
  /** Người kiêm trọng tài đang THI ĐẤU (trận đang chiếm sân) → BTC biết không giao chấm được. */
  const playing = [];
  const userOfAthlete = new Map(linkRes.rows.map((a) => [`a:${a.id}`, a.user_id]));
  for (const r of rows.filter(isOccupying)) {
    for (const p of playersOf(r)) {
      busy.set(p.key, { court: r.court, label: p.name });
      const uid = userOfAthlete.get(p.key);
      if (uid) playing.push({ userId: uid, court: r.court });
    }
    const scorer = athleteKeyOf.get(effectiveRef(r.no_referee, r.referee_user_id, r.court_referee_id));
    if (scorer) busy.set(scorer.key, { court: r.court, label: scorer.name });
  }

  const ready = rows
    .filter((r) => !isOccupying(r) && r.entry_a_id && r.entry_b_id)
    .map((r) => {
      const players = playersOf(r);
      const busyWith = players.filter((p) => busy.has(p.key)).map((p) => ({ name: p.name, court: busy.get(p.key)?.court ?? null }));
      const restMs = Math.max(0, ...players.map((p) => {
        const f = lastFinished.get(p.key);
        return f ? t.rest_minutes * 60_000 - (now.getTime() - new Date(f).getTime()) : 0;
      }));
      return { r, players, busyWith, restingMinutes: Math.ceil(restMs / 60_000) };
    })
    .sort((x, y) => {
      const tx = x.r.scheduled_at ? new Date(x.r.scheduled_at).getTime() : Infinity;
      const ty = y.r.scheduled_at ? new Date(y.r.scheduled_at).getTime() : Infinity;
      return tx - ty || x.r.round - y.r.round || x.r.position - y.r.position || (x.r.category_code < y.r.category_code ? -1 : 1);
    });

  const courtCount = Math.max(t.courts, ...rows.filter(isOccupying).map((r) => r.court ?? 0));
  /** @type {Set<string>} */ const taken = new Set();
  /** @type {Set<string>} */ const takenPlayers = new Set();
  const courts = [];
  for (let n = 1; n <= courtCount; n += 1) {
    const current = rows.find((r) => r.court === n && isOccupying(r));
    const ref = refs.find((x) => x.court === n);
    let suggestion = null;
    if (!current) {
      // Ưu tiên: không bận → không đang nghỉ → lịch dự kiến ở chính sân này → giờ sớm nhất.
      const refKey = ref ? athleteKeyOf.get(ref.user_id)?.key : undefined;
      const candidates = ready.filter((c) => !taken.has(c.r.id) && !c.busyWith.length && !c.players.some((p) => takenPlayers.has(p.key) || p.key === refKey));
      const pick = candidates.find((c) => !c.restingMinutes && c.r.court === n)
        ?? candidates.find((c) => !c.restingMinutes)
        ?? candidates[0];
      if (pick) {
        suggestion = pick.r.id;
        taken.add(pick.r.id);
        for (const p of pick.players) takenPlayers.add(p.key);
      }
    }
    courts.push({
      court: n,
      referee: ref ? { id: ref.user_id, name: ref.full_name } : null,
      current: current ? presentMatch(current) : null,
      suggestionId: suggestion,
    });
  }
  return {
    restMinutes: t.rest_minutes,
    courts,
    playing,
    queue: ready.map((c) => ({ match: presentMatch(c.r), busyWith: c.busyWith, restingMinutes: c.restingMinutes })),
  };
}

/**
 * Khoá trận để điều phối + kiểm tra cơ bản.
 * @param {Queryable} c @param {string} matchId
 */
async function lockMatch(c, matchId) {
  const { rows } = await c.query(
    `SELECT m.*, t.courts AS t_courts, t.slot_minutes AS t_slot_minutes, ${PLAYER_COLS}
       FROM matches m JOIN tournaments t ON t.id = m.tournament_id
       LEFT JOIN entries ea ON ea.id = m.entry_a_id LEFT JOIN entries eb ON eb.id = m.entry_b_id
      WHERE m.id = $1 FOR UPDATE OF m`,
    [matchId],
  );
  if (!rows[0]) throw notFound('Không tìm thấy trận');
  return rows[0];
}

/** @param {number} court @param {number} max */
function checkCourt(court, max) {
  if (!Number.isInteger(court) || court < 1 || court > Math.max(max, 1)) throw unprocessable(`Sân phải từ 1 đến ${max}`);
}

/**
 * Sân `court` có đang bị trận khác chiếm không (đang đánh / đã gọi).
 * @param {Queryable} c @param {string} tid @param {number} court @param {string} exceptId
 */
async function assertCourtFree(c, tid, court, exceptId) {
  const { rows } = await c.query(
    `SELECT m.id FROM matches m WHERE m.tournament_id = $1 AND m.court = $2 AND m.id <> $3 AND ${OCCUPYING} LIMIT 1`,
    [tid, court, exceptId],
  );
  if (rows[0]) throw conflict('COURT_BUSY', `Sân ${await cname(c, tid, court)} đang có trận — kết thúc hoặc rút trận đó trước`);
}

/**
 * Không VĐV nào của trận đang ở trận khác (đang đánh / đã gọi).
 * @param {Queryable} c @param {any} m
 */
async function assertPlayersFree(c, m) {
  const mine = new Map(playersOf(m).map((p) => [p.key, p.name]));
  const { rows } = await c.query(
    `SELECT m.court, ${PLAYER_COLS} FROM matches m
       LEFT JOIN entries ea ON ea.id = m.entry_a_id LEFT JOIN entries eb ON eb.id = m.entry_b_id
      WHERE m.tournament_id = $1 AND m.id <> $2 AND ${OCCUPYING}`,
    [m.tournament_id, m.id],
  );
  for (const r of rows) {
    const clash = playersOf(r).find((p) => mine.has(p.key));
    if (clash) throw conflict('PLAYER_BUSY', `${clash.name} đang ở sân ${await cname(c, m.tournament_id, r.court)} — chờ trận đó xong rồi gọi`);
  }
  const linked = await linkedPlayerUsers(c, m);
  if (!linked.size) return;
  const ref = (await c.query(
    `SELECT m.court, ${EFFECTIVE_REF} AS ref FROM matches m
      WHERE m.tournament_id = $1 AND m.id <> $2 AND ${OCCUPYING} AND ${EFFECTIVE_REF} = ANY($3::uuid[]) LIMIT 1`,
    [m.tournament_id, m.id, [...linked.keys()]],
  )).rows[0];
  if (ref) throw conflict('PLAYER_BUSY', `${linked.get(ref.ref)} đang cầm còi sân ${await cname(c, m.tournament_id, ref.court)} — chờ trận đó xong rồi gọi`);
}

/**
 * GỌI trận vào sân: sân và VĐV phải rảnh. Giờ gọi lưu ở called_at — KHÔNG ghi đè giờ dự kiến (scheduled_at);
 * sân dự kiến được giữ ở planned_court để "Rút về" trả lại. Tuỳ chọn chọn luôn trọng tài cho trận.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId
 * @param {{ court: number, refereeUserId?: string|null, now?: Date }} input
 */
async function callMatch(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const m = await lockMatch(c, matchId);
    await requireOrganizer(c, m.tournament_id, viewer);
    // Khoá theo giải để 2 BTC bấm gọi cùng lúc không cùng chiếm một sân. Giải đã kết thúc thì không ai bắt đầu /
    // nhập điểm được nữa → gọi ra sân chỉ làm kẹt sân.
    await assertTournamentOpen(c, m.tournament_id);
    if (!['pending', 'scheduled'].includes(m.status)) {
      throw conflict('MATCH_NOT_WAITING', m.status === 'live' ? 'Trận đang đánh' : 'Trận không còn ở trạng thái chờ');
    }
    if (!m.entry_a_id || !m.entry_b_id) throw conflict('MISSING_ENTRY', 'Trận chưa đủ 2 đội');
    checkCourt(input.court, m.t_courts);
    await assertCourtFree(c, m.tournament_id, input.court, m.id);
    await assertPlayersFree(c, m);
    const changeRef = input.refereeUserId !== undefined;
    // "Chưa có trọng tài" (BTC chọn) giữ nguyên khi gọi; gán người lúc gọi thì bỏ cờ này.
    const noRef = !changeRef && m.no_referee;
    // Ra sân thì chốt trọng tài hiệu lực vào trận: đổi trọng tài sân / chuyển sân sau đó không đổi người chấm giữa trận.
    const refId = noRef ? null : (changeRef ? input.refereeUserId : m.referee_user_id) ?? await courtRefereeOf(c, m.tournament_id, input.court);
    const refName = changeRef && refId ? await requireStaffName(c, m.tournament_id, refId) : null;
    // Người chấm chốt từ trọng tài sân (không gán riêng) → rút về thì trận lại "theo sân".
    const fromCourt = noRef || changeRef ? false : m.referee_user_id ? m.referee_from_court : refId !== null;
    const refClash = await findRefereeClash(c, m, refId, { live: true });
    if (refClash) throw conflict(refClash.code, refClash.message);
    const now = input.now ?? new Date();
    const { rows } = await c.query(
      `UPDATE matches SET planned_court = CASE WHEN called_at IS NULL THEN court ELSE planned_court END,
              court = $2, called_at = $3, referee_user_id = $4, no_referee = $5, referee_from_court = $6, ${CLEAR_NO_SHOW},
              version = version + 1, updated_at = now()
        WHERE id = $1 RETURNING id`,
      [m.id, input.court, now.toISOString(), refId, noRef, fromCourt],
    );
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'call_match', {
      matchId: m.id, court: input.court, fromCourt: m.court, plannedAt: m.scheduled_at,
      ...(changeRef ? { referee: refName } : {}),
    });
    if (changeRef && input.refereeUserId !== m.referee_user_id) {
      await c.query(
        `INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, 'assign_referee', $3::jsonb)`,
        [m.id, viewer.id, JSON.stringify(m.games)],
      );
      await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'assign_referee', { matchId: m.id, referee: refName });
    }
    return rows[0];
  });
}

/**
 * RÚT trận đã gọi về hàng chờ (chưa có điểm). Trận đã bấm "Bắt đầu" mà tỉ số còn 0-0 cũng rút được (huỷ gọi).
 * Đã có điểm thì dùng "chuyển sân".
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId
 */
async function uncallMatch(pool, viewer, matchId) {
  return withTx(pool, async (c) => {
    const m = await lockMatch(c, matchId);
    await requireOrganizer(c, m.tournament_id, viewer);
    await uncallLocked(c, viewer, m, { allowScorelessLive: true });
    return { id: m.id };
  });
}

/** Tỉ số còn 0-0 (chưa ai ghi điểm nào). @param {unknown} games */
const isScoreless = (games) => !Array.isArray(games) || games.every((g) => Array.isArray(g) && g.every((x) => !x));

/**
 * Rút trận `m` (đã khoá bằng lockMatch, đã kiểm quyền) về hàng chờ — dùng chung cho rút một trận và rút hàng loạt.
 * `allowScorelessLive`: nhận cả trận đang đánh mà tỉ số còn 0-0 → về lại trạng thái chờ, tỉ số rỗng, xoá biên bản
 * (chỉ có chọn giao cầu); trọng tài bắt đầu lại khi gọi lần sau.
 * @param {Queryable} c @param {Viewer} viewer @param {any} m @param {{ allowScorelessLive?: boolean }} [opts]
 */
async function uncallLocked(c, viewer, m, { allowScorelessLive = false } = {}) {
  const started = m.status === 'live';
  if (started) {
    if (!allowScorelessLive || !isScoreless(m.games)) {
      throw conflict('NOT_CALLED', 'Trận đã có điểm — dùng "Chuyển sân" thay vì rút');
    }
  } else if (!m.called_at || !['pending', 'scheduled'].includes(m.status)) {
    throw conflict('NOT_CALLED', 'Trận chưa được gọi vào sân');
  }
  // Trả về đúng giờ (không đổi) và SÂN DỰ KIẾN ban đầu → trận về lại vị trí cũ trong hàng chờ.
  // Trận đang đánh 0-0: về lại "chờ" (có giờ → scheduled), tỉ số rỗng.
  await c.query(
    `UPDATE matches SET called_at = NULL, court = planned_court, planned_court = NULL, ${CLEAR_NO_SHOW},
            status = CASE WHEN status = 'live' THEN (CASE WHEN scheduled_at IS NULL THEN 'pending' ELSE 'scheduled' END) ELSE status END,
            games = CASE WHEN status = 'live' THEN '[]'::jsonb ELSE games END,
            -- Người chấm chốt từ trọng tài sân → trận lại "theo sân". Dữ liệu trước migration 028 (cờ false):
            -- vẫn nhận ra khi người chấm đang là trọng tài sân.
            referee_user_id = CASE WHEN referee_from_court OR referee_user_id = $2 THEN NULL ELSE referee_user_id END,
            referee_from_court = false, version = version + 1, updated_at = now()
      WHERE id = $1`,
    [m.id, await courtRefereeOf(c, m.tournament_id, m.court)],
  );
  if (started) await c.query('DELETE FROM match_rallies WHERE match_id = $1', [m.id]);
  await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'uncall_match', {
    matchId: m.id, court: m.court, toCourt: m.planned_court, ...(started ? { wasLive: true } : {}),
  });
}

/**
 * Kiểm tra trận chờ tại `(court, at)` có trùng sân hoặc VĐV với trận nào đang mở cùng khung giờ không
 * (tính theo `slot_minutes` thực tế từng trận, mặc định `t_slot_minutes`).
 * @param {Queryable} c @param {any} m @param {number|null} court @param {string|Date} at
 * @returns {Promise<{ code: 'COURT_TAKEN'|'PLAYER_TAKEN'|'REFEREE_TAKEN', message: string } | null>}
 */
async function findScheduleConflict(c, m, court, at) {
  const atMs = new Date(at).getTime();
  const durMs = (m.slot_minutes ?? m.t_slot_minutes) * 60_000;
  const maxSpanSec = 240 * 60;
  const { rows: near } = await c.query(
    `SELECT m.id, m.court, m.scheduled_at, COALESCE(m.slot_minutes, $5) AS eff_slot_minutes, ${EFFECTIVE_REF} AS eff_ref, ${PLAYER_COLS}
       FROM matches m
       LEFT JOIN entries ea ON ea.id = m.entry_a_id LEFT JOIN entries eb ON eb.id = m.entry_b_id
      WHERE m.tournament_id = $1 AND m.id <> $2 AND m.status IN ('pending', 'scheduled', 'live')
        AND m.scheduled_at IS NOT NULL
        AND m.scheduled_at > $3::timestamptz - make_interval(secs => $4)
        AND m.scheduled_at < $3::timestamptz + make_interval(secs => $6)`,
    [m.tournament_id, m.id, new Date(at).toISOString(), maxSpanSec, m.t_slot_minutes, durMs / 1000],
  );
  const mine = new Map(playersOf(m).map((p) => [p.key, p.name]));
  const linked = await linkedPlayerUsers(c, m);
  for (const r of near) {
    const rStart = new Date(r.scheduled_at).getTime();
    const rEnd = rStart + r.eff_slot_minutes * 60_000;
    if (!(rStart < atMs + durMs && rEnd > atMs)) continue;
    if (court !== null && r.court === court) {
      return { code: 'COURT_TAKEN', message: `Sân ${await cname(c, m.tournament_id, court)} đã có trận khác trong khung giờ này` };
    }
    const clash = playersOf(r).find((p) => mine.has(p.key));
    if (clash) {
      return { code: 'PLAYER_TAKEN', message: `${clash.name} đã có trận khác trong khung giờ này (sân ${await cname(c, m.tournament_id, r.court)})` };
    }
    if (r.eff_ref && linked.has(r.eff_ref)) {
      return { code: 'PLAYER_TAKEN', message: `${linked.get(r.eff_ref)} cầm còi sân ${await cname(c, m.tournament_id, r.court)} trong khung giờ này` };
    }
  }
  return findRefereeClash(c, m, effectiveRef(m.no_referee, m.referee_user_id, await courtRefereeOf(c, m.tournament_id, court)), { live: false, at, court });
}

/**
 * Thứ tự nhánh loại trực tiếp khi xếp giờ trận `m` lúc `atMs` (dài `durMs`): sau mọi trận dẫn vào (chưa xong thì
 * nghỉ ít nhất 1 khung giờ của giải), trước trận vòng sau (cũng cách 1 khung). Trận vòng bảng: bỏ qua.
 * Dùng cho cả "Dời trận" (PATCH /matches/:id) lẫn đặt ô trên lưới lịch sân (slotService.placeMatch).
 * @param {Queryable} c @param {any} m trận đã khoá bằng lockMatch (có t_slot_minutes) @param {number} atMs @param {number} durMs
 */
async function assertBracketOrder(c, m, atMs, durMs) {
  if (m.stage !== 'knockout') return;
  const tSlotMs = m.t_slot_minutes * 60_000;
  const { rows: feeders } = await c.query(
    `SELECT status, scheduled_at, slot_minutes FROM matches
      WHERE tournament_id = $1 AND stage = 'knockout'
        AND (next_match_id = $2 OR loser_next_match_id = $2)
        AND status NOT IN ('cancelled', 'bye') AND scheduled_at IS NOT NULL`,
    [m.tournament_id, m.id],
  );
  for (const f of feeders) {
    const fAt = new Date(f.scheduled_at).getTime();
    const fDur = (f.slot_minutes ?? m.t_slot_minutes) * 60_000;
    if (['pending', 'scheduled', 'live'].includes(f.status)) {
      if (atMs < fAt + fDur + tSlotMs) {
        throw conflict('BRACKET_ORDER', 'Trận vòng sau phải xếp sau trận dẫn vào và nghỉ ít nhất 1 khung giờ');
      }
    } else if (atMs < fAt) {
      throw conflict('BRACKET_ORDER', 'Không thể xếp trận trước giờ của trận dẫn vào');
    }
  }
  const downstreamIds = [m.next_match_id, m.loser_next_match_id].filter(Boolean);
  if (!downstreamIds.length) return;
  const { rows: downstream } = await c.query(
    `SELECT scheduled_at FROM matches
      WHERE id = ANY($1::uuid[]) AND status IN ('pending', 'scheduled', 'live') AND scheduled_at IS NOT NULL`,
    [downstreamIds],
  );
  for (const d of downstream) {
    if (atMs + durMs + tSlotMs > new Date(d.scheduled_at).getTime()) {
      throw conflict('BRACKET_ORDER', 'Không thể xếp trận muộn hơn trận vòng sau (cần nghỉ ít nhất 1 khung giờ)');
    }
  }
}

/**
 * DỜI một trận: đổi sân và/hoặc giờ dự kiến (không phải xếp lại cả giai đoạn).
 * API (PATCH /matches/:id) chỉ cho đổi sân; `scheduledAt` chỉ còn cho mã nội bộ / test dựng lịch.
 *  - Trận đang đánh / đã gọi: chỉ đổi sân, sân mới phải trống (chuyển sân giữa chừng).
 *  - Trận chờ: đổi giờ thì VĐV không được có trận khác cùng khung giờ; sân không trùng khung với trận khác.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId
 * @param {{ court?: number|null, scheduledAt?: string|null }} input
 */
async function moveMatch(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const m = await lockMatch(c, matchId);
    await requireOrganizer(c, m.tournament_id, viewer);
    await assertTournamentOpen(c, m.tournament_id);
    if (FINAL_STATUSES.has(m.status) || m.status === 'cancelled') throw conflict('MATCH_CLOSED', 'Trận đã kết thúc hoặc đã huỷ');
    const occupying = isOccupying(m);
    const court = input.court === undefined ? m.court : input.court;
    const at = input.scheduledAt === undefined ? m.scheduled_at : input.scheduledAt;
    if (court !== null) checkCourt(court, m.t_courts);
    const atMs = at ? new Date(at).getTime() : null;
    const prevAtMs = m.scheduled_at ? new Date(m.scheduled_at).getTime() : null;
    const timeChanged = atMs !== prevAtMs;
    const targetSlot = timeChanged && at
      ? (await c.query(
        `SELECT id, minutes FROM schedule_slots WHERE tournament_id = $1 AND starts_at = $2::timestamptz AND kind = 'play'`,
        [m.tournament_id, at],
      )).rows[0] ?? null
      : null;
    const slotId = !timeChanged ? m.slot_id : (targetSlot?.id ?? null);
    const slotMinutes = !at ? null : !timeChanged ? m.slot_minutes : (targetSlot?.minutes ?? null);
    if (occupying) {
      if (input.scheduledAt !== undefined) throw unprocessable('Trận đang ở sân — chỉ chuyển sân được, không đổi giờ');
      if (court === null) throw unprocessable('Trận đang ở sân — chọn sân mới');
      if (court !== m.court) await assertCourtFree(c, m.tournament_id, court, m.id);
    } else if (at) {
      await assertBracketOrder(c, m, atMs, (slotMinutes ?? m.t_slot_minutes) * 60_000);
      const issue = await findScheduleConflict(c, { ...m, slot_minutes: slotMinutes }, court, at);
      if (issue) throw conflict(issue.code, issue.message);
    }
    // Trận chờ: có giờ → 'scheduled', bỏ giờ → về 'pending'. Trận đang đánh giữ nguyên trạng thái.
    const status = m.status === 'live' ? 'live' : at ? 'scheduled' : 'pending';
    await c.query(
      `UPDATE matches SET court = $2, scheduled_at = $3, slot_id = $4, slot_minutes = $5,
              status = $6, version = version + 1, updated_at = now() WHERE id = $1`,
      [m.id, court, at, slotId, slotMinutes, status],
    );
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'move_match',
      { matchId: m.id, from: { court: m.court, at: m.scheduled_at }, to: { court, at } });
    return { id: m.id };
  });
}

/**
 * Gán / bỏ trọng tài phụ trách một sân. Một người chỉ phụ trách một sân: đang ở sân khác thì `409 REFEREE_BUSY`,
 * trừ khi `move` = chuyển người đó từ sân cũ sang (trận đang đánh ở sân cũ giữ người chấm đã chốt).
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid @param {number} court @param {string|null} userId
 * @param {boolean} [move]
 */
async function setCourtReferee(pool, viewer, tid, court, userId, move = false) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    const t = (await c.query('SELECT courts FROM tournaments WHERE id = $1', [tid])).rows[0];
    if (!t) throw notFound('Không tìm thấy giải');
    checkCourt(court, t.courts);
    const name = userId ? await requireStaffName(c, tid, userId) : null;
    const from = userId
      ? (await c.query('SELECT court FROM court_referees WHERE tournament_id = $1 AND user_id = $2 AND court <> $3', [tid, userId, court])).rows[0]?.court ?? null
      : null;
    if (from !== null && !move) {
      throw conflict('REFEREE_BUSY', `${name} đang phụ trách sân ${await cname(c, tid, from)} — mỗi trọng tài chỉ phụ trách một sân`, { fromCourt: from });
    }
    if (from !== null) await c.query('DELETE FROM court_referees WHERE tournament_id = $1 AND court = $2', [tid, from]);
    if (userId) {
      await c.query(
        `INSERT INTO court_referees (tournament_id, court, user_id) VALUES ($1, $2, $3)
         ON CONFLICT (tournament_id, court) DO UPDATE SET user_id = EXCLUDED.user_id, assigned_at = now()`,
        [tid, court, userId],
      );
    } else {
      await c.query('DELETE FROM court_referees WHERE tournament_id = $1 AND court = $2', [tid, court]);
    }
    await logEvent(c, tid, null, viewer.id, 'court_referee', { court, referee: name, ...(from !== null ? { fromCourt: from } : {}) });
    return { court, referee: userId ? { id: userId, name } : null };
  });
}

module.exports = {
  courtBoard, callMatch, uncallMatch, uncallLocked, moveMatch, setCourtReferee, findRefereeClash, courtRefereeOf,
  lockMatch, checkCourt, assertCourtFree, assertPlayersFree, findScheduleConflict, assertBracketOrder,
};
