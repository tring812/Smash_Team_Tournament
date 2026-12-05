'use strict';
/**
 * Lưới lịch sân — BTC tự xếp từng trận vào ô (khung giờ × sân), giống bảng lịch Excel.
 *
 *  - Khung giờ (`schedule_slots`) có độ dài riêng; 'break' là khung nghỉ (Khai mạc, Nghỉ trưa…), không xếp trận.
 *  - Ngày thi đấu = ngày giờ Việt Nam của `starts_at`. Khung trong giải không được chồng lên nhau.
 *  - Sửa giờ bắt đầu một khung → khung đó và MỌI khung sau trong cùng ngày dời cùng một khoảng.
 *    Sửa độ dài → các khung sau dời theo phần chênh. Xoá khung trống → các khung sau kéo lên lấp chỗ.
 *    Chèn khung → các khung sau lùi xuống.
 *  - Trận chờ trong khung dời theo (scheduled_at / slot_minutes đồng bộ với khung). Trận đã gọi / đang đánh /
 *    đã xong vẫn thuộc khung nhưng giữ nguyên giờ đã ghi.
 *  - Đặt trận vào ô: ô đã có trận chờ thì hai trận đổi chỗ; VĐV không được ở hai sân trong cùng khung giờ.
 */
const { HttpError, notFound, conflict, unprocessable } = require('../errors');
const { withTx, requireOrganizer, logEvent, assertTournamentOpen } = require('./tournamentService');
const courts = require('./courtService');
const { courtNamer } = require('./shared');

/** @typedef {import('./tournamentService').Pool} Pool */
/** @typedef {import('./tournamentService').Queryable} Queryable */
/** @typedef {import('./tournamentService').Viewer} Viewer */

const MIN = 60_000;
const VN_OFFSET_MS = 7 * 60 * MIN;
/** @param {Date|string} d @returns {string} YYYY-MM-DD theo giờ Việt Nam */
const vnDay = (d) => new Date(new Date(d).getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
const ms = (d) => new Date(d).getTime();

/** @param {any} r */
function presentSlot(r) {
  return { id: r.id, startsAt: r.starts_at, minutes: r.minutes, kind: r.kind, label: r.label ?? null };
}

/**
 * Các khung giờ của giải, theo thời gian (công khai như lịch thi đấu).
 * @param {Queryable} db @param {string} tid
 */
async function listSlots(db, tid) {
  const { rows } = await db.query(
    'SELECT id, starts_at, minutes, kind, label FROM schedule_slots WHERE tournament_id = $1 ORDER BY starts_at', [tid],
  );
  return rows.map(presentSlot);
}

/**
 * Khoá giải + kiểm tra BTC (dùng chung cho mọi thao tác ghi lưới).
 * @param {Queryable} c @param {string} tid @param {Viewer} viewer
 */
async function lockTournament(c, tid, viewer) {
  await requireOrganizer(c, tid, viewer);
  return assertTournamentOpen(c, tid);
}

/** @param {Queryable} c @param {string} tid */
async function allSlots(c, tid) {
  const { rows } = await c.query(
    'SELECT id, starts_at, minutes, kind, label FROM schedule_slots WHERE tournament_id = $1 ORDER BY starts_at FOR UPDATE', [tid],
  );
  return rows;
}

/**
 * Dời các khung `ids` thêm `deltaMs`, rồi đồng bộ giờ các trận CHỜ nằm trong khung.
 * @param {Queryable} c @param {string[]} ids @param {number} deltaMs
 */
async function shiftSlots(c, ids, deltaMs) {
  if (!ids.length || !deltaMs) return;
  await c.query(
    'UPDATE schedule_slots SET starts_at = starts_at + make_interval(secs => $2) WHERE id = ANY($1::uuid[])',
    [ids, deltaMs / 1000],
  );
}

/**
 * Trận chờ (chưa gọi, chưa đánh) trong các khung → giờ / thời lượng theo khung.
 * @param {Queryable} c @param {string[]} ids
 */
async function syncMatches(c, ids) {
  if (!ids.length) return;
  await c.query(
    `UPDATE matches m SET scheduled_at = s.starts_at, slot_minutes = s.minutes, version = m.version + 1, updated_at = now()
       FROM schedule_slots s
      WHERE m.slot_id = s.id AND s.id = ANY($1::uuid[]) AND m.status IN ('pending', 'scheduled') AND m.called_at IS NULL
        AND (m.scheduled_at IS DISTINCT FROM s.starts_at OR m.slot_minutes IS DISTINCT FROM s.minutes)`,
    [ids],
  );
}

/**
 * Không khung nào được chồng lên khung trước nó (sau mọi thay đổi, trong cùng giao dịch).
 * @param {Queryable} c @param {string} tid
 */
async function assertNoOverlap(c, tid) {
  const slots = await allSlots(c, tid);
  for (let i = 1; i < slots.length; i += 1) {
    const prev = slots[i - 1];
    if (ms(slots[i].starts_at) < ms(prev.starts_at) + prev.minutes * MIN) {
      throw conflict('SLOT_OVERLAP', 'Khung giờ bị chồng lên khung trước — hãy rút ngắn khung trước hoặc chọn giờ muộn hơn');
    }
  }
}

/** Các khung sau `slot` trong cùng ngày. @param {any[]} slots @param {any} slot */
const laterSameDay = (slots, slot) => slots.filter((s) => ms(s.starts_at) > ms(slot.starts_at) && vnDay(s.starts_at) === vnDay(slot.starts_at));

/**
 * Thêm `count` khung liên tiếp. Vị trí: sau khung `afterSlotId`, hoặc lúc `startAt`, hoặc nối vào cuối lịch
 * (giải chưa có khung → giờ khai mạc). Khung cùng ngày bắt đầu từ chỗ chèn trở đi lùi xuống cho vừa.
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid
 * @param {{ afterSlotId?: string, startAt?: string, count: number, minutes: number, kind: 'play'|'break', label?: string|null }} input
 */
async function createSlots(pool, viewer, tid, input) {
  return withTx(pool, async (c) => {
    const t = await lockTournament(c, tid, viewer);
    const slots = await allSlots(c, tid);
    /** @type {number} */
    let startMs;
    if (input.afterSlotId) {
      const after = slots.find((s) => s.id === input.afterSlotId);
      if (!after) throw notFound('Không tìm thấy khung giờ');
      startMs = ms(after.starts_at) + after.minutes * MIN;
    } else if (input.startAt) {
      startMs = ms(input.startAt);
    } else if (slots.length) {
      const last = slots[slots.length - 1];
      startMs = ms(last.starts_at) + last.minutes * MIN;
    } else {
      startMs = ms(t.starts_at);
    }
    const blockEnd = startMs + input.count * input.minutes * MIN;
    const later = slots.filter((s) => ms(s.starts_at) >= startMs && vnDay(s.starts_at) === vnDay(startMs));
    if (later.length && ms(later[0].starts_at) < blockEnd) {
      const ids = later.map((s) => s.id);
      await shiftSlots(c, ids, blockEnd - ms(later[0].starts_at));
      await syncMatches(c, ids);
    }
    for (let i = 0; i < input.count; i += 1) {
      await c.query(
        'INSERT INTO schedule_slots (tournament_id, starts_at, minutes, kind, label) VALUES ($1, $2, $3, $4, $5)',
        [tid, new Date(startMs + i * input.minutes * MIN).toISOString(), input.minutes, input.kind, input.label || null],
      );
    }
    await assertNoOverlap(c, tid);
    await logEvent(c, tid, null, viewer.id, 'slot_edit', {
      op: 'create', at: new Date(startMs).toISOString(), count: input.count, minutes: input.minutes, kind: input.kind,
      shifted: later.length && ms(later[0].starts_at) < blockEnd ? later.length : 0,
    });
    return listSlots(c, tid);
  });
}

/**
 * Sửa khung: giờ bắt đầu (khung này + các khung sau trong ngày dời cùng khoảng), độ dài (các khung sau dời
 * theo phần chênh), nhãn, loại.
 * @param {Pool} pool @param {Viewer} viewer @param {string} slotId
 * @param {{ startAt?: string, minutes?: number, label?: string|null, kind?: 'play'|'break' }} input
 */
async function updateSlot(pool, viewer, slotId, input) {
  return withTx(pool, async (c) => {
    const found = (await c.query('SELECT tournament_id FROM schedule_slots WHERE id = $1', [slotId])).rows[0];
    if (!found) throw notFound('Không tìm thấy khung giờ');
    const tid = found.tournament_id;
    await lockTournament(c, tid, viewer);
    const slots = await allSlots(c, tid);
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) throw notFound('Không tìm thấy khung giờ');
    const kind = input.kind ?? slot.kind;
    if (kind === 'break' && slot.kind !== 'break') {
      const used = await c.query(`SELECT 1 FROM matches WHERE slot_id = $1 AND status NOT IN ('cancelled', 'bye') LIMIT 1`, [slotId]);
      if (used.rows.length) throw conflict('SLOT_NOT_EMPTY', 'Khung đang có trận — gỡ trận ra trước khi đổi thành khung nghỉ');
    }
    const later = laterSameDay(slots, slot);
    const dStart = input.startAt ? ms(input.startAt) - ms(slot.starts_at) : 0;
    const minutes = input.minutes ?? slot.minutes;
    const dLater = dStart + (minutes - slot.minutes) * MIN;
    // Dời các khung sau TRƯỚC (về phía muộn) / SAU (về phía sớm) không quan trọng: ràng buộc trùng giờ kiểm cuối câu lệnh.
    await c.query(
      `UPDATE schedule_slots SET starts_at = starts_at + make_interval(secs => $2), minutes = $3, kind = $4, label = $5
        WHERE id = $1`,
      [slotId, dStart / 1000, minutes, kind, input.label === undefined ? slot.label : input.label || null],
    );
    await shiftSlots(c, later.map((s) => s.id), dLater);
    await syncMatches(c, [slotId, ...later.map((s) => s.id)]);
    await assertNoOverlap(c, tid);
    await logEvent(c, tid, null, viewer.id, 'slot_edit', {
      op: 'update', slotId,
      from: { at: slot.starts_at, minutes: slot.minutes, kind: slot.kind, label: slot.label },
      to: { at: new Date(ms(slot.starts_at) + dStart).toISOString(), minutes, kind },
      shifted: dLater ? later.length : 0, shiftMinutes: dLater / MIN,
    });
    return { tournamentId: tid, slots: await listSlots(c, tid) };
  });
}

/**
 * Xoá khung KHÔNG có trận; các khung sau trong ngày kéo lên để khung kế tiếp bắt đầu đúng giờ khung bị xoá.
 * @param {Pool} pool @param {Viewer} viewer @param {string} slotId
 */
async function deleteSlot(pool, viewer, slotId) {
  return withTx(pool, async (c) => {
    const found = (await c.query('SELECT tournament_id FROM schedule_slots WHERE id = $1', [slotId])).rows[0];
    if (!found) throw notFound('Không tìm thấy khung giờ');
    const tid = found.tournament_id;
    await lockTournament(c, tid, viewer);
    const slots = await allSlots(c, tid);
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) throw notFound('Không tìm thấy khung giờ');
    const used = await c.query(`SELECT 1 FROM matches WHERE slot_id = $1 AND status NOT IN ('cancelled', 'bye') LIMIT 1`, [slotId]);
    if (used.rows.length) throw conflict('SLOT_NOT_EMPTY', 'Khung đang có trận — gỡ hoặc chuyển trận sang khung khác trước khi xoá');
    const later = laterSameDay(slots, slot);
    await c.query('DELETE FROM schedule_slots WHERE id = $1', [slotId]);
    const delta = later.length ? ms(slot.starts_at) - ms(later[0].starts_at) : 0;
    await shiftSlots(c, later.map((s) => s.id), delta);
    await syncMatches(c, later.map((s) => s.id));
    await logEvent(c, tid, null, viewer.id, 'slot_edit', {
      op: 'delete', slotId, at: slot.starts_at, minutes: slot.minutes, kind: slot.kind, shifted: delta ? later.length : 0,
    });
    return { tournamentId: tid, slots: await listSlots(c, tid) };
  });
}

/** @param {any} m trận đã khoá — chỉ trận CHỜ (chưa gọi, chưa có điểm) mới đặt / gỡ / đổi ô được. */
function assertWaiting(m) {
  if (!['pending', 'scheduled'].includes(m.status) || m.called_at) {
    throw conflict('MATCH_NOT_WAITING', m.status === 'live' || m.called_at
      ? 'Trận đã gọi vào sân hoặc đang đánh — không đổi ô được nữa'
      : 'Trận đã kết thúc hoặc đã huỷ');
  }
}

/** @param {Queryable} c @param {string} matchId */
async function unplace(c, matchId) {
  await c.query(
    `UPDATE matches SET slot_id = NULL, court = NULL, scheduled_at = NULL, slot_minutes = NULL,
            status = CASE WHEN status = 'scheduled' THEN 'pending' ELSE status END, version = version + 1, updated_at = now()
      WHERE id = $1`, [matchId],
  );
}

/**
 * Đặt trận đã khoá `m` vào ô (khung `s`, sân `court`) — kiểm tra trùng sân / trùng VĐV theo giờ.
 * @param {Queryable} c @param {any} m @param {any} s @param {number} court
 */
async function put(c, m, s, court) {
  // Loại trực tiếp: không đặt bán kết trước tứ kết… (trận vòng sau chưa có đội nên kiểm tra trùng VĐV không bắt được).
  await courts.assertBracketOrder(c, m, ms(s.starts_at), s.minutes * MIN);
  const issue = await courts.findScheduleConflict(c, { ...m, slot_minutes: s.minutes }, court, s.starts_at);
  if (issue) throw conflict(issue.code, issue.message);
  await c.query(
    `UPDATE matches SET slot_id = $2, court = $3, scheduled_at = $4, slot_minutes = $5,
            status = CASE WHEN status = 'pending' THEN 'scheduled' ELSE status END, version = version + 1, updated_at = now()
      WHERE id = $1`,
    [m.id, s.id, court, s.starts_at, s.minutes],
  );
}

/**
 * Đặt trận vào ô / gỡ khỏi lưới (`slotId: null`). Ô đã có trận CHỜ → hai trận đổi chỗ (trận kia về ô cũ của trận này,
 * hoặc về "Chưa xếp" nếu trận này chưa có ô).
 * @param {Pool} pool @param {Viewer} viewer @param {string} matchId
 * @param {{ slotId: string|null, court?: number }} input
 * @returns {Promise<{ tournamentId: string, matchIds: string[] }>}
 */
async function placeMatch(pool, viewer, matchId, input) {
  return withTx(pool, async (c) => {
    const m = await courts.lockMatch(c, matchId);
    const t = await lockTournament(c, m.tournament_id, viewer);
    assertWaiting(m);
    const from = { slotId: m.slot_id, court: m.court, at: m.scheduled_at };
    if (input.slotId === null) {
      await unplace(c, m.id);
      await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'match_place', { matchId: m.id, from, to: null });
      return { tournamentId: m.tournament_id, matchIds: [m.id] };
    }
    if (input.court === undefined) throw unprocessable('Chọn sân');
    const court = input.court;
    courts.checkCourt(court, t.courts);
    const s = (await c.query('SELECT * FROM schedule_slots WHERE id = $1 AND tournament_id = $2', [input.slotId, m.tournament_id])).rows[0];
    if (!s) throw notFound('Không tìm thấy khung giờ');
    if (s.kind === 'break') throw unprocessable('Khung nghỉ không xếp trận được');
    if (m.slot_id === s.id && m.court === court) return { tournamentId: m.tournament_id, matchIds: [] };

    const occ = (await c.query(
      `SELECT id FROM matches WHERE slot_id = $1 AND COALESCE(planned_court, court) = $2 AND id <> $3
          AND status NOT IN ('cancelled', 'bye') LIMIT 1`, [s.id, court, m.id],
    )).rows[0];
    const other = occ ? await courts.lockMatch(c, occ.id) : null;
    if (other && (!['pending', 'scheduled'].includes(other.status) || other.called_at)) {
      throw conflict('CELL_TAKEN', `Sân ${(await courtNamer(c, m.tournament_id))(court)} khung này đã có trận đang đánh hoặc đã xong`);
    }
    if (other) await unplace(c, other.id);
    if (m.slot_id) await unplace(c, m.id); // ô cũ của trận này trống ra (để trận kia vào được)
    await put(c, m, s, court);
    if (other && from.slotId) {
      const back = (await c.query('SELECT * FROM schedule_slots WHERE id = $1', [from.slotId])).rows[0];
      await put(c, other, back, from.court);
    }
    await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'match_place', {
      matchId: m.id, from, to: { slotId: s.id, court, at: s.starts_at }, ...(other ? { swappedWith: other.id } : {}),
    });
    return { tournamentId: m.tournament_id, matchIds: other ? [m.id, other.id] : [m.id] };
  });
}

/**
 * Thao tác hàng loạt trên lưới (chọn nhiều trận), một giao dịch cho cả lô: một trận vướng thì không đổi trận nào và
 * lỗi nêu rõ trận đó (`details.matchId`).
 *  - `unplace`: gỡ các trận chờ khỏi lịch (về *Chưa xếp*, giữ trận và kết quả).
 *  - `uncall`: rút các trận đã gọi mà chưa có điểm về hàng chờ (dọn trận kẹt "Mời ra sân"), kể cả trận đã bắt đầu còn 0-0.
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid
 * @param {{ action: 'unplace'|'uncall', matchIds: string[] }} input
 */
async function bulkMatches(pool, viewer, tid, input) {
  return withTx(pool, async (c) => {
    await lockTournament(c, tid, viewer);
    const ids = [...new Set(input.matchIds)];
    for (const id of ids) {
      const m = await courts.lockMatch(c, id);
      if (m.tournament_id !== tid) throw notFound('Có trận không thuộc giải này');
      try {
        if (input.action === 'unplace') {
          assertWaiting(m);
          if (!m.slot_id && !m.scheduled_at) continue;
          await unplace(c, m.id);
          await logEvent(c, m.tournament_id, m.category_id, viewer.id, 'match_place',
            { matchId: m.id, from: { slotId: m.slot_id, court: m.court, at: m.scheduled_at }, to: null, bulk: true });
        } else {
          await courts.uncallLocked(c, viewer, m, { allowScorelessLive: true });
        }
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        throw new HttpError(e.status, e.code, `${matchLabel(m)}: ${e.message}`, { ...e.details, matchId: m.id });
      }
    }
    return { tournamentId: tid, matchIds: ids };
  });
}

/** Tên ngắn của trận trong thông báo lỗi hàng loạt. @param {any} m */
const matchLabel = (m) => `Trận ${m.a1n ?? '?'}${m.a2n ? ` / ${m.a2n}` : ''} – ${m.b1n ?? '?'}${m.b2n ? ` / ${m.b2n}` : ''}`;

module.exports = { listSlots, createSlots, updateSlot, deleteSlot, placeMatch, bulkMatches, vnDay };
