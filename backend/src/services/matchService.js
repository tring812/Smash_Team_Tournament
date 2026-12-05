'use strict';
/**
 * Nghiệp vụ TRẬN ĐẤU: đọc / trình bày trận, nhánh, hàng chờ trọng tài; bắt đầu trận, nhập điểm,
 * mở lại, phân công trọng tài; đưa đội thắng đi tiếp & xử walkover.
 * Tách từ tournamentService; nơi gọi require thẳng tệp này.
 */

const { roundLabel, selectGroupSeeds } = require('../domain/bracket');
const { evaluateMatch } = require('../domain/scoring');
const { effectiveRules } = require('../domain/roundRules');
const { notFound, forbidden, conflict, unprocessable } = require('../errors');
const rallies = require('./rallyStore');
const { withTx, roleIn, requireOrganizer, logEvent, groupStandings, FINAL_STATUSES, assertTournamentOpen, logAutoOngoing } = require('./tournamentService');
const { loadCategory, requireStaffName, matchSelectFrom, MATCH_SELECT, presentMatch, CLEAR_NO_SHOW, isOccupying, effectiveRefSql, effectiveRef } = require('./shared');
const courts = require('./courtService');

/** @typedef {import('./tournamentService').Pool} Pool */
/** @typedef {import('./tournamentService').Queryable} Queryable */
/** @typedef {import('./tournamentService').Viewer} Viewer */

// ───────────────────────────── Nhập điểm (trọng tài) ─────────────────────────────

/**
 * Xử thắng bỏ cuộc (walkover) cho bên kia rồi đưa đội thắng đi tiếp.
 * @param {Queryable} c @param {any} m @param {string} winnerId @param {string} actorId
 */
async function walkoverTo(c, m, winnerId, actorId) {
  await c.query(
    `UPDATE matches SET status = 'walkover', winner_entry_id = $2, finished_at = now(), version = version + 1, updated_at = now()
      WHERE id = $1`, [m.id, winnerId],
  );
  await c.query(
    `INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, 'walkover', $3::jsonb)`,
    [m.id, actorId, JSON.stringify(m.games ?? [])],
  );
  await advanceWinner(c, m, winnerId, actorId);
}

/** Hai trận cuối có thể được chốt đồng thời; khoá nội dung rồi đọc trạng thái mới nhất của cả hai. */
async function completeKnockout(c, categoryId) {
  await c.query('SELECT id FROM categories WHERE id = $1 FOR UPDATE', [categoryId]);
  await c.query(
    `UPDATE categories SET stage = 'completed' WHERE id = $1 AND stage = 'knockout'
      AND NOT EXISTS (
        SELECT 1 FROM matches WHERE category_id = $1 AND stage = 'knockout' AND next_match_id IS NULL
          AND status NOT IN ('finished', 'walkover', 'bye', 'cancelled')
      )`, [categoryId],
  );
}

/** Đưa đối thủ còn hợp lệ đi tiếp khi gặp đội đã bị truất quyền. Hai đội tranh hạng đều bị truất quyền → không trao hạng. */
async function settleDisqualifiedMatch(c, m, actorId) {
  if (!m?.entry_a_id || !m?.entry_b_id || FINAL_STATUSES.has(m.status) || m.status === 'cancelled') return false;
  const { rows: dq } = await c.query(
    'SELECT id FROM entries WHERE id IN ($1, $2) AND disqualified_at IS NOT NULL', [m.entry_a_id, m.entry_b_id],
  );
  if (dq.length === 1) {
    await walkoverTo(c, m, dq[0].id === m.entry_a_id ? m.entry_b_id : m.entry_a_id, actorId);
    return true;
  }
  if (dq.length === 2 && m.is_third_place) {
    await c.query(
      `UPDATE matches SET status = 'cancelled', finished_at = now(), version = version + 1, updated_at = now() WHERE id = $1`, [m.id],
    );
    await completeKnockout(c, m.category_id);
  }
  return false;
}

/** Trận nhận đội thắng, và trận nhận đội thua nếu đây là bán kết có tranh hạng Ba–Tư. */
const downstreamIds = (m) => [m.next_match_id, m.loser_next_match_id].filter(Boolean);

/**
 * Đưa đội thắng đi tiếp và chuyển đội thua bán kết vào trận tranh hạng Ba–Tư (nếu bật).
 * @param {Queryable} c @param {any} m @param {string} winnerId @param {string} actorId
 */
async function advanceWinner(c, m, winnerId, actorId) {
  if (m.stage !== 'knockout') return;
  if (!m.next_match_id) {
    await completeKnockout(c, m.category_id);
    return;
  }
  const col = m.next_slot === 'a' ? 'entry_a_id' : 'entry_b_id';
  const putInto = async (id, entryId) => (await c.query(
    `UPDATE matches SET ${col} = $2, version = version + 1, updated_at = now() WHERE id = $1 RETURNING *`, [id, entryId],
  )).rows[0];
  const next = await putInto(m.next_match_id, winnerId);
  const third = m.loser_next_match_id
    ? await putInto(m.loser_next_match_id, winnerId === m.entry_a_id ? m.entry_b_id : m.entry_a_id)
    : null;
  await settleDisqualifiedMatch(c, next, actorId);
  await settleDisqualifiedMatch(c, third, actorId);
}

/** Khoá và kiểm tra mọi trận nhận đội trước khi đổi kết quả hoặc mở lại trận dẫn vào. */
async function assertDownstreamWaiting(c, ids) {
  if (!ids.length) return;
  let rows;
  try {
    ({ rows } = await c.query(
      'SELECT status, games, called_at FROM matches WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE NOWAIT', [ids],
    ));
  } catch (err) {
    if (err.code === '55P03') throw conflict('NEXT_STARTED', 'Trận vòng sau đang được cập nhật — hãy thử lại');
    throw err;
  }
  if (rows.length !== ids.length || rows.some((r) => !['pending', 'scheduled'].includes(r.status) || r.called_at || r.games.length)) {
    throw conflict('NEXT_STARTED', 'Trận vòng sau đã được gọi hoặc bắt đầu; hãy rút trận về hàng chờ nếu chưa đánh');
  }
}

/** Khoá giải, kiểm tra sân và VĐV rảnh trước khi nhận sân cho trận. */
async function claimMatchCourt(c, m, role, { requireCourt = false } = {}) {
  const t = (await c.query('SELECT status FROM tournaments WHERE id = $1 FOR UPDATE', [m.tournament_id])).rows[0];
  if (t.status === 'completed') throw conflict('TOURNAMENT_CLOSED', 'Giải đã kết thúc');
  if (t.status === 'draft' && role === 'referee') throw forbidden('Giải chưa công bố');
  m.tournament_status = t.status;
  if (requireCourt && !m.court) throw conflict('COURT_REQUIRED', 'Trận chưa có sân — liên hệ BTC để gán sân');
  const occupancy = await courts.lockMatch(c, m.id);
  if (m.court !== null) {
    courts.checkCourt(m.court, occupancy.t_courts);
    await courts.assertCourtFree(c, m.tournament_id, m.court, m.id);
  }
  await courts.assertPlayersFree(c, occupancy);
  if (m.court !== null && !m.referee_user_id && !m.no_referee) {
    // Ra sân thì chốt trọng tài sân vào trận (đổi trọng tài sân / chuyển sân sau đó không đổi người chấm giữa trận).
    const { rows } = await c.query(
      `UPDATE matches SET referee_user_id = (SELECT user_id FROM court_referees WHERE tournament_id = $2 AND court = $3),
              referee_from_court = true
        WHERE id = $1 RETURNING referee_user_id`,
      [m.id, m.tournament_id, m.court],
    );
    m.referee_user_id = rows[0].referee_user_id;
  }
}

/**
 * Khoá trận để NHẬP ĐIỂM (lưu tỉ số / biên bản) + kiểm tra quyền và trạng thái chung:
 * trọng tài được phân công (trận hoặc sân) hoặc BTC; giải chưa kết thúc; trận đủ 2 đội, chưa huỷ, chưa xong.
 * @param {Queryable} c @param {string} matchId @param {Viewer} viewer
 * @param {{ claim?: boolean }} [opts]
 */
async function lockScorable(c, matchId, viewer, opts = {}) {
  // Chạy ở MỖI điểm trọng tài bấm → 1 lượt gọi DB: đọc luôn vai trò người xem và trọng tài phụ trách sân
  // (trước là 3 câu: trận, roleIn, court_referees). DB ở xa thì mỗi lượt vài chục ms.
  const { rows } = await c.query(
    `SELECT m.*, cat.points_to_win, cat.max_points, cat.games_to_win, cat.round_rules, cat.is_doubles, t.status AS tournament_status,
            t.deleted_at AS tournament_deleted_at,
            (SELECT max(k.round) FROM matches k WHERE k.category_id = m.category_id AND k.stage = 'knockout') AS ko_rounds,
            (SELECT s.role FROM tournament_staff s WHERE s.tournament_id = m.tournament_id AND s.user_id = $2::uuid) AS viewer_role,
            (SELECT cr.user_id FROM court_referees cr WHERE cr.tournament_id = m.tournament_id AND cr.court = m.court) AS court_referee_id
       FROM matches m JOIN categories cat ON cat.id = m.category_id JOIN tournaments t ON t.id = m.tournament_id
      WHERE m.id = $1 FOR UPDATE OF m`,
    [matchId, viewer?.id ?? null],
  );
  const m = rows[0];
  if (!m) throw notFound('Không tìm thấy trận');
  // Cùng quy tắc với roleIn(), nhưng đã đọc sẵn trong câu SELECT trên — kể cả quy tắc giải đã xoá (mềm):
  // không ai (cả quản trị viên) nhập điểm / bắt đầu trận được nữa, chỉ khôi phục giải.
  const role = !viewer || m.tournament_deleted_at ? null : viewer.role === 'admin' ? 'admin' : m.viewer_role ?? null;
  if (!role) throw forbidden();
  if (role === 'referee') {
    // Trọng tài chỉ được nhập điểm trận đã được BTC phân công cho mình (gán riêng cho trận, hoặc phụ trách sân của trận).
    const assigned = effectiveRef(m.no_referee, m.referee_user_id, m.court ? m.court_referee_id : null);
    if (!assigned) throw forbidden('Trận này chưa được BTC phân công trọng tài');
    if (assigned !== viewer.id) throw forbidden('Trận này đã phân công cho trọng tài khác');
  }
  if (m.tournament_status === 'completed') throw conflict('TOURNAMENT_CLOSED', 'Giải đã kết thúc');
  if (m.tournament_status === 'draft' && role === 'referee') throw forbidden('Giải chưa công bố');
  if (!m.entry_a_id || !m.entry_b_id) throw conflict('MISSING_ENTRY', 'Trận chưa đủ 2 đội');
  if (m.status === 'cancelled') throw conflict('MATCH_CANCELLED', 'Trận đã bị huỷ do có đội bị truất quyền');
  if (FINAL_STATUSES.has(m.status)) throw conflict('MATCH_CLOSED', 'Trận đã kết thúc');
  // Trọng tài chỉ điều khiển trận (bắt đầu, chọn giao / nhận cầu, cộng điểm, xử thắng…) sau khi BTC bấm "Gọi" ở
  // Điều phối sân. BTC / quản trị viên không bị chặn (vẫn bắt đầu / nhập điểm thẳng được).
  if (role === 'referee' && m.status !== 'live' && !m.called_at) {
    throw conflict('MATCH_NOT_CALLED', 'Trận chưa được BTC gọi vào sân — chờ BTC bấm "Gọi" ở Điều phối sân rồi mới điều khiển trận');
  }
  if (opts.claim !== false && m.status !== 'live') {
    // Ghi điểm/chọn giao đầu tiên tự nhận sân, cùng khoá với thao tác điều phối.
    await claimMatchCourt(c, m, role);
  }
  return { m, role, rules: effectiveRules(m, m.stage, m.round, m.ko_rounds, m.is_third_place) };
}

/**
 * Nhận sân và bắt đầu trận; cùng khoá theo giải với gọi / chuyển sân để không nhận trùng.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId @param {{ version: number }} input
 */
async function startMatch(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const { m, role } = await lockScorable(c, matchId, viewer, { claim: false });
    if (input.version !== m.version) {
      throw conflict('VERSION_CONFLICT', 'Trận vừa được cập nhật — tải lại trước khi bắt đầu');
    }
    if (m.status === 'live') throw conflict('MATCH_ALREADY_STARTED', 'Trận đã bắt đầu');
    await claimMatchCourt(c, m, role, { requireCourt: true });
    const { rows } = await c.query(
      `UPDATE matches SET status = 'live', called_at = COALESCE(called_at, now()), ${CLEAR_NO_SHOW},
              planned_court = CASE WHEN called_at IS NULL THEN court ELSE planned_court END,
              referee_user_id = COALESCE(referee_user_id, $2), version = version + 1, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [m.id, role === 'referee' ? viewer.id : null],
    );
    await c.query('INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, $3, $4::jsonb)',
      [m.id, viewer.id, 'start', JSON.stringify(m.games)]);
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'start_match', { matchId, court: m.court });
    if (m.tournament_status === 'published') await c.query("UPDATE tournaments SET status = 'ongoing' WHERE id = $1", [m.tournament_id]);
    await logAutoOngoing(c, m, viewer.id);
    // tournament_started: giải vừa chuyển sang "đang diễn ra" → kênh trực tiếp báo thay đổi toàn bộ (xem routes/matches).
    return { ...rows[0], tournament_started: m.tournament_status === 'published' };
  });
}

/**
 * Trọng tài/BTC lưu tỉ số, kết thúc trận hoặc xử thắng do bỏ cuộc.
 * Dùng optimistic locking: client gửi `version` đã đọc; lệch → 409 kèm trạng thái mới nhất.
 * Trận có biên bản (match_rallies) mà tỉ số gửi lên khác biên bản → ghi mốc "BTC sửa tay" (override) vào biên bản.
 *
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId
 * @param {{ action: 'save'|'finish'|'walkover', version: number, games?: [number, number][], walkoverWinner?: 'a'|'b' }} input
 */
async function recordScore(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const { m, role, rules } = await lockScorable(c, matchId, viewer, { claim: input.action !== 'walkover' });
    if (input.version !== m.version) {
      throw conflict('VERSION_CONFLICT', 'Tỉ số vừa được cập nhật ở thiết bị khác — đã tải lại bản mới nhất',
        { current: { games: m.games, version: m.version, status: m.status } });
    }

    // Bỏ cuộc giữ nguyên tỉ số đã ghi trên server: không nhận tỉ số chưa kiểm tra từ client.
    const games = input.action === 'walkover' ? m.games : input.games ?? m.games;
    /** @type {string} */ let status;
    /** @type {string|null} */ let winnerId = null;

    if (input.action === 'walkover') {
      if (input.walkoverWinner !== 'a' && input.walkoverWinner !== 'b') throw unprocessable('Chọn bên thắng do bỏ cuộc');
      winnerId = input.walkoverWinner === 'a' ? m.entry_a_id : m.entry_b_id;
      status = 'walkover';
    } else {
      const ev = evaluateMatch(games, rules);
      if (!ev.valid) throw unprocessable(ev.error ?? 'Tỉ số không hợp lệ');
      if (input.action === 'finish') {
        if (!ev.complete) throw unprocessable('Trận chưa đủ số game thắng để kết thúc');
        winnerId = ev.winner === 'a' ? m.entry_a_id : m.entry_b_id;
        status = 'finished';
      } else {
        status = 'live';
      }
    }

    if (input.action !== 'walkover' && JSON.stringify(games) !== JSON.stringify(m.games)) {
      await rallies.recordOverride(c, matchId, games, viewer.id);
    }
    const { rows: upd } = await c.query(
      `UPDATE matches SET games = $2::jsonb, status = $3, winner_entry_id = $4,
               called_at = CASE WHEN $3 = 'live' THEN COALESCE(called_at, now()) ELSE called_at END,
              referee_user_id = COALESCE(referee_user_id, $5), ${CLEAR_NO_SHOW},
              finished_at = CASE WHEN $4::uuid IS NULL THEN NULL ELSE now() END,
              version = version + 1, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [matchId, JSON.stringify(games), status, winnerId, role === 'referee' ? viewer.id : null],
    );
    await c.query(
      'INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, $3, $4::jsonb)',
      [matchId, viewer.id, input.action, JSON.stringify(games)],
    );
    if (m.tournament_status === 'published') {
      await c.query(`UPDATE tournaments SET status = 'ongoing' WHERE id = $1`, [m.tournament_id]);
      await logAutoOngoing(c, m, viewer.id);
    }
    /** @type {string[]} */ let changed = [matchId];
    if (winnerId) {
      await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'score_confirm',
        { matchId, games: input.action === 'walkover' ? null : games, walkover: input.action === 'walkover', winner: winnerId === m.entry_a_id ? 'a' : 'b' });
      await advanceWinner(c, m, winnerId, viewer.id);
      // Mọi trận giao dịch này đã ghi (đưa đội thắng sang trận sau, walkover dây chuyền khi đối thủ bị truất quyền…)
      // đều mang updated_at = now() của giao dịch → kênh trực tiếp chỉ báo đúng các trận đó.
      const { rows: touched } = await c.query(
        'SELECT id FROM matches WHERE category_id = $1 AND updated_at = now()', [m.category_id],
      );
      changed = [...new Set([matchId, ...touched.map((r) => r.id)])];
    }
    // score_only: trận đã đang đánh, chỉ lưu tỉ số (không đổi trạng thái / sân) → bảng điều phối sân chỉ vá tỉ số.
    return { ...upd[0], changed_match_ids: changed, tournament_started: m.tournament_status === 'published', score_only: m.status === 'live' && status === 'live' };
  });
}

/**
 * Đính chính kết quả mà không mở lại trận, nhận sân hoặc ghi đè biên bản cũ.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId
 * @param {{action: 'finish', version: number, games: [number, number][], reason: string}
 *   | {action: 'walkover', version: number, walkoverWinner: 'a'|'b', reason: string}} input
 */
async function correctResult(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const ref = (await c.query('SELECT tournament_id, category_id, stage FROM matches WHERE id = $1', [matchId])).rows[0];
    if (!ref) throw notFound('Không tìm thấy trận');
    await requireOrganizer(c, ref.tournament_id, viewer);
    const cat = await loadCategory(c, ref.category_id, ref.stage === 'group');
    const m = (await c.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId])).rows[0];
    if (!m) throw notFound('Không tìm thấy trận');
    if (!['finished', 'walkover'].includes(m.status) || !m.entry_a_id || !m.entry_b_id) {
      throw conflict('NOT_FINISHED', 'Chỉ sửa kết quả của trận đã kết thúc hoặc xử bỏ cuộc');
    }
    if (input.version !== m.version) throw conflict('VERSION_CONFLICT', 'Kết quả vừa được cập nhật — tải lại trước khi sửa');
    const reason = input.reason?.trim();
    if (!reason || reason.length < 3 || reason.length > 300) throw unprocessable('Lý do sửa kết quả phải từ 3 đến 300 ký tự');

    const status = input.action === 'finish' ? 'finished' : 'walkover';
    const games = input.action === 'finish' ? input.games : m.games;
    let side;
    if (input.action === 'finish') {
      const koRounds = m.stage === 'knockout'
        ? (await c.query("SELECT max(round) AS rounds FROM matches WHERE category_id = $1 AND stage = 'knockout'", [m.category_id])).rows[0].rounds
        : 0;
      const ev = evaluateMatch(games, effectiveRules(cat, m.stage, m.round, koRounds, m.is_third_place));
      if (!ev.valid || !ev.complete) throw unprocessable(ev.error ?? 'Tỉ số chưa đủ số game thắng');
      side = ev.winner;
    } else {
      side = input.walkoverWinner;
    }
    const winnerId = side === 'a' ? m.entry_a_id : m.entry_b_id;
    const winnerChanged = winnerId !== m.winner_entry_id;
    const gamesChanged = JSON.stringify(games) !== JSON.stringify(m.games);
    if (!winnerChanged && !gamesChanged && status === m.status) throw conflict('RESULT_UNCHANGED', 'Kết quả không thay đổi');

    if (winnerChanged && m.stage === 'knockout') {
      const dq = await c.query('SELECT 1 FROM entries WHERE id = $1 AND disqualified_at IS NOT NULL', [winnerId]);
      if (dq.rows.length) throw conflict('WINNER_DISQUALIFIED', 'Không thể đưa đội đã bị truất quyền đi tiếp');
      await assertDownstreamWaiting(c, downstreamIds(m));
    }
    const qualifiers = async () => JSON.stringify(selectGroupSeeds(
      await groupStandings(c, cat.id),
      { advancePerGroup: cat.advance_per_group, thirdPlace: Boolean(cat.third_place) },
    ));
    const beforeSeeds = m.stage === 'group' && cat.stage !== 'groups' ? await qualifiers() : null;
    await c.query(
      `UPDATE matches SET status = $2, games = $3::jsonb, winner_entry_id = $4, version = version + 1, updated_at = now()
        WHERE id = $1`, [m.id, status, JSON.stringify(games), winnerId],
    );
    if (beforeSeeds !== null && beforeSeeds !== await qualifiers()) {
      throw conflict('QUALIFIERS_CHANGED', 'Sửa kết quả sẽ đổi đội hoặc vị trí trong nhánh đã tạo; chưa thể lưu');
    }
    if (winnerChanged && m.next_match_id) await advanceWinner(c, m, winnerId, viewer.id);
    if (gamesChanged) await rallies.recordOverride(c, matchId, games, viewer.id);
    await c.query(
      `INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, 'score_correct', $3::jsonb)`,
      [m.id, viewer.id, JSON.stringify(games)],
    );
    const labels = await c.query('SELECT id, player1_name, player2_name FROM entries WHERE id IN ($1, $2)', [m.entry_a_id, m.entry_b_id]);
    const names = new Map(labels.rows.map((r) => [r.id, [r.player1_name, r.player2_name].filter(Boolean).join(' / ')]));
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'score_correct', {
      matchId, reason, teams: [names.get(m.entry_a_id), names.get(m.entry_b_id)],
      before: { status: m.status, games: m.games, winner: m.winner_entry_id === m.entry_a_id ? 'a' : 'b' },
      after: { status, games, winner: side },
    });
    return { tournament_id: m.tournament_id };
  });
}

/**
 * BTC mở lại trận đã kết thúc (vd trọng tài bấm nhầm "Kết thúc" / W.O.) để đánh tiếp — chỉ khi trận kế tiếp chưa bắt đầu.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId @param {{ reason?: string }} [input]
 */
async function reopenMatch(pool, viewer, matchId, input = {}) {
  return withTx(pool, async (c) => {
    const m = (await c.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId])).rows[0];
    if (!m) throw notFound('Không tìm thấy trận');
    await requireOrganizer(c, m.tournament_id, viewer);
    if (m.status !== 'finished' && m.status !== 'walkover') throw conflict('NOT_FINISHED', 'Trận chưa kết thúc');
    const dq = await c.query('SELECT 1 FROM entries WHERE id IN ($1, $2) AND disqualified_at IS NOT NULL', [m.entry_a_id, m.entry_b_id]);
    if (dq.rows.length) throw conflict('ENTRY_DISQUALIFIED', 'Trận có đội bị truất quyền — dùng Sửa kết quả để đính chính lịch sử');
    // Phục hồi cũng là nhận sân/VĐV: dùng cùng khoá với gọi sân và bắt đầu trận.
    const t = (await c.query('SELECT status FROM tournaments WHERE id = $1 FOR UPDATE', [m.tournament_id])).rows[0];
    // Giải đã kết thúc: mở lại thì trận về "đang đánh" nhưng không nhập điểm được nữa (TOURNAMENT_CLOSED) → kẹt.
    if (t.status === 'completed') throw conflict('TOURNAMENT_CLOSED', 'Giải đã kết thúc — chuyển giải về "Đang diễn ra" trước khi mở lại trận');
    if (m.stage === 'group') {
      const cat = await loadCategory(c, m.category_id, true);
      if (cat.stage !== 'groups') throw conflict('KNOCKOUT_STARTED', 'Đã tạo nhánh loại trực tiếp, không thể sửa vòng bảng');
    }
    const ids = downstreamIds(m);
    if (ids.length) {
      await assertDownstreamWaiting(c, ids);
      const col = m.next_slot === 'a' ? 'entry_a_id' : 'entry_b_id';
      await c.query(`UPDATE matches SET ${col} = NULL, version = version + 1, updated_at = now() WHERE id = ANY($1::uuid[])`, [ids]);
    } else if (m.stage === 'knockout') {
      await c.query(`UPDATE categories SET stage = 'knockout' WHERE id = $1`, [m.category_id]);
    }
    // W.O. xử trước khi ra sân (chưa gọi, chưa có điểm) → về hàng chờ; trận đã ra sân / có điểm → về "đang đánh".
    const neverPlayed = m.status === 'walkover' && !m.called_at && !m.games.some(([a, b]) => a + b > 0);
    if (!neverPlayed) {
      if (m.court !== null) await courts.assertCourtFree(c, m.tournament_id, m.court, m.id);
      await courts.assertPlayersFree(c, await courts.lockMatch(c, m.id));
    }
    const { rows } = await c.query(
      `UPDATE matches SET status = CASE WHEN $2 THEN (CASE WHEN scheduled_at IS NULL THEN 'pending' ELSE 'scheduled' END) ELSE 'live' END,
              winner_entry_id = NULL, finished_at = NULL, version = version + 1, updated_at = now()
        WHERE id = $1 RETURNING *`, [matchId, neverPlayed],
    );
    await c.query(
      `INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, 'reopen', $3::jsonb)`,
      [matchId, viewer.id, JSON.stringify(m.games)],
    );
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'match_reopen', {
      matchId, before: { status: m.status, games: m.games, winner: m.winner_entry_id === m.entry_a_id ? 'a' : 'b' },
      ...(input.reason ? { reason: input.reason } : {}),
    });
    return rows[0];
  });
}

/**
 * Kiểm tra người được chọn là trọng tài/BTC còn hoạt động của giải; trả về họ tên để ghi nhật ký.
 * @param {Queryable} c @param {string} tid @param {string} userId
 */
// ───────────────────────────── Đọc (công khai) ─────────────────────────────

/**
 * Trọng tài (người chấm của trận) hoặc BTC báo: trận đã gọi ra sân nhưng VĐV bên `side` chưa có mặt.
 * Chỉ trận đã gọi, chưa bắt đầu. Cờ tự xoá khi trận bắt đầu / bị rút về / được gọi lại / có kết quả.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId @param {{ side: 'a'|'b'|'both' }} input
 */
async function reportNoShow(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const { m } = await lockScorable(c, matchId, viewer, { claim: false });
    if (m.status === 'live') throw conflict('MATCH_ALREADY_STARTED', 'Trận đã bắt đầu');
    if (!m.called_at) throw conflict('NOT_CALLED', 'Trận chưa được gọi vào sân');
    await c.query(
      `UPDATE matches SET no_show_side = $2, no_show_reported_at = now(), version = version + 1, updated_at = now() WHERE id = $1`,
      [m.id, input.side],
    );
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'no_show_report', { matchId, court: m.court, side: input.side });
    return { tournamentId: m.tournament_id };
  });
}

/**
 * Phân công trọng tài cho trận (null = theo trọng tài sân; `none` = "Chưa có trọng tài": không theo trọng tài sân, chỉ BTC nhập điểm).
 * Trận ĐANG ĐÁNH được khoá: đổi người chấm phải gửi `force` (BTC đã xác nhận), không thì 409 REFEREE_LOCKED.
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId @param {string|null} refereeUserId
 * @param {{ none?: boolean, force?: boolean }} [opts]
 */
async function assignReferee(pool, viewer, matchId, refereeUserId, { none = false, force = false } = {}) {
  if (none) refereeUserId = null;
  return withTx(pool, async (c) => {
    const m = (await c.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId])).rows[0];
    if (!m) throw notFound('Không tìm thấy trận');
    await requireOrganizer(c, m.tournament_id, viewer);
    await assertTournamentOpen(c, m.tournament_id);
    if (FINAL_STATUSES.has(m.status) || m.status === 'cancelled') {
      throw conflict('MATCH_CLOSED', 'Không thể phân công trọng tài cho trận đã kết thúc hoặc đã huỷ');
    }
    const name = refereeUserId ? await requireStaffName(c, m.tournament_id, refereeUserId) : null;
    const courtRef = await courts.courtRefereeOf(c, m.tournament_id, m.court);
    const changesScorer = effectiveRef(m.no_referee, m.referee_user_id, courtRef) !== effectiveRef(none, refereeUserId, courtRef);
    if (m.status === 'live' && changesScorer && !force) {
      throw conflict('REFEREE_LOCKED', 'Trận đang đánh — xác nhận để đổi người chấm giữa trận');
    }
    const live = isOccupying(m);
    const clash = await courts.findRefereeClash(c, m, refereeUserId, { live });
    if (clash) throw conflict(clash.code, clash.message);
    const { rows } = await c.query(
      `UPDATE matches SET referee_user_id = $2, no_referee = $3, referee_from_court = false, version = version + 1, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [matchId, refereeUserId, none],
    );
    await c.query(
      `INSERT INTO match_score_events (match_id, actor_user_id, action, games) VALUES ($1, $2, 'assign_referee', $3::jsonb)`,
      [matchId, viewer.id, JSON.stringify(m.games)],
    );
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'assign_referee', {
      matchId, referee: name, ...(none ? { none: true } : {}), ...(m.status === 'live' && changesScorer ? { duringMatch: true } : {}),
    });
    return rows[0];
  });
}

/**
 * Danh sách trận của giải (lịch thi đấu), lọc theo sân/trạng thái/nội dung.
 * @param {Queryable} db @param {string} tid
 * @param {{ court?: number, status?: string, categoryId?: string }} [f]
 */
async function listMatches(db, tid, f = {}) {
  const { rows } = await db.query(
    `${MATCH_SELECT}
      WHERE m.tournament_id = $1
        AND ($2::int IS NULL OR m.court = $2) AND ($3::text IS NULL OR m.status = $3)
        AND ($4::uuid IS NULL OR m.category_id = $4)
      ORDER BY m.scheduled_at NULLS LAST, m.court NULLS LAST, cat.code, m.stage, m.round, m.position
      LIMIT 1000`,
    [tid, f.court ?? null, f.status ?? null, f.categoryId ?? null],
  );
  return rows.map(presentMatch);
}

/** @param {Queryable} db @param {string} matchId */
async function getMatch(db, matchId) {
  const { rows } = await db.query(`${MATCH_SELECT} WHERE m.id = $1`, [matchId]);
  if (!rows[0]) throw notFound('Không tìm thấy trận');
  return presentMatch(rows[0]);
}

/**
 * Nhánh loại trực tiếp theo vòng.
 * @param {Queryable} db @param {string} categoryId
 */
async function getBracket(db, categoryId) {
  const { rows } = await db.query(
    `${MATCH_SELECT} WHERE m.category_id = $1 AND m.stage = 'knockout' ORDER BY m.round, m.position`, [categoryId],
  );
  const third = rows.find((r) => r.is_third_place);
  const matches = rows.filter((r) => !r.is_third_place).map(presentMatch);
  const total = matches.reduce((mx, m) => Math.max(mx, m.round), 0);
  const playIn = matches.some((m) => m.round === 1 && m.status === 'bye');
  const rounds = [];
  for (let r = 1; r <= total; r += 1) {
    rounds.push({ round: r, label: roundLabel(r, total, playIn), matches: matches.filter((m) => m.round === r) });
  }
  return { rounds, thirdPlace: third ? presentMatch(third) : null };
}

/**
 * Trận mà trọng tài có thể nhập điểm: chỉ các trận đã được BTC phân công cho mình
 * (gán riêng cho trận hoặc phụ trách sân của trận). BTC/admin vẫn thấy trận chưa phân công.
 * @param {Queryable} db @param {Viewer} viewer
 */
async function refereeQueue(db, viewer) {
  const { rows } = await db.query(
    `${MATCH_SELECT}
      JOIN tournaments t ON t.id = m.tournament_id
     WHERE t.status IN ('published', 'ongoing') AND t.deleted_at IS NULL
       AND m.status IN ('scheduled', 'live', 'pending')
       AND m.entry_a_id IS NOT NULL AND m.entry_b_id IS NOT NULL
       AND (
         ${effectiveRefSql('m', 'cr.user_id')} = $1
         OR (
           ${effectiveRefSql('m', 'cr.user_id')} IS NULL
           AND ($2::boolean OR EXISTS (
             SELECT 1 FROM tournament_staff s
              WHERE s.tournament_id = m.tournament_id AND s.user_id = $1 AND s.role = 'organizer'
           ))
         )
       )
       -- Người kiêm VĐV không chấm trận mình thi đấu (máy chủ chặn khi gọi / gán) → không hiện trong danh sách chấm.
       AND NOT EXISTS (
         SELECT 1 FROM athletes a JOIN entries e ON e.id IN (m.entry_a_id, m.entry_b_id)
          WHERE a.tournament_id = m.tournament_id AND a.user_id = $1 AND a.id IN (e.player1_athlete_id, e.player2_athlete_id)
       )
     -- Trận ở sân mình phụ trách và đang đánh / đã gọi lên đầu.
     ORDER BY (m.status = 'live' OR m.called_at IS NOT NULL) DESC, (cr.user_id = $1) DESC NULLS LAST,
              m.scheduled_at NULLS LAST, m.court
     LIMIT 200`,
    [viewer.id, viewer.role === 'admin'],
  );
  return rows.map(presentMatch);
}

/**
 * Người kiêm VĐV + trọng tài: các trận chưa xong mà chính mình THI ĐẤU (hồ sơ VĐV gắn tài khoản), để Bàn trọng tài
 * nhắc khi mình được gọi ra sân. Chỉ trả trận của giải đang công bố / diễn ra; dữ liệu giống trang công khai.
 * @param {Queryable} db @param {Viewer} viewer
 */
async function myPlayerMatches(db, viewer) {
  const { rows } = await db.query(
    `${MATCH_SELECT}
      JOIN tournaments t ON t.id = m.tournament_id
     WHERE t.status IN ('published', 'ongoing') AND t.deleted_at IS NULL
       AND m.status IN ('pending', 'scheduled', 'live')
       AND EXISTS (
         SELECT 1 FROM athletes a JOIN entries e ON e.id IN (m.entry_a_id, m.entry_b_id)
          WHERE a.tournament_id = m.tournament_id AND a.user_id = $1 AND a.id IN (e.player1_athlete_id, e.player2_athlete_id)
       )
     ORDER BY (m.status = 'live' OR m.called_at IS NOT NULL) DESC, m.scheduled_at NULLS LAST, m.court
     LIMIT 50`,
    [viewer.id],
  );
  return rows.map(presentMatch);
}

module.exports = {
  MATCH_SELECT, matchSelectFrom, presentMatch, getMatch, listMatches, getBracket, refereeQueue, myPlayerMatches,
  startMatch, recordScore, correctResult, reopenMatch, assignReferee, reportNoShow, requireStaffName, lockScorable, advanceWinner, settleDisqualifiedMatch,
};
