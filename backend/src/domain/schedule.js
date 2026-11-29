'use strict';
/**
 * Xếp lịch sân — tham lam (greedy), tất định.
 *
 * Ràng buộc cứng:
 *  - một người không đánh 2 trận cùng khung giờ (kể cả khác nội dung);
 *  - trận có `after` (nhánh loại trực tiếp) chỉ bắt đầu khi mọi trận dẫn vào đã xếp xong
 *    và cách ít nhất `gap` khung (mặc định 2 = nghỉ 1 khung);
 *  - `blocked`: sân/người đang bận (trận đang đánh) không dùng được ở khung đầu tiên;
 *  - `fixed`: các trận đã cố định lịch (giai đoạn khác hoặc trận đã giữ lịch), chặn sân & VĐV ở mọi khung trùng giờ.
 * Ràng buộc mềm: cố gắng cho nghỉ 1 khung giữa hai trận liên tiếp.
 */

/**
 * @typedef {Object} SchedulableMatch
 * @property {string} id
 * @property {string[]} participants  khoá người chơi (user id hoặc tên chuẩn hoá); trống nếu chưa biết đội
 * @property {number} priority        nhỏ hơn = xếp trước
 * @property {string[]} [after]       id các trận phải xong trước (trận dẫn vào trong nhánh)
 * @property {number} [minSlot]       khung sớm nhất hợp lệ (khi trận dẫn vào không nằm trong đợt xếp)
 */
/** @typedef {{ startsAt: Date, endsAt: Date, court?: number|null, participants: string[] }} FixedSlot */
/** @typedef {{ id: string, slot: number, court: number, startsAt: Date }} ScheduledSlot */

/**
 * @param {SchedulableMatch[]} matches
 * @param {{ courts: number, startAt: Date, slotMinutes: number, gap?: number,
 *           blocked?: { courts?: number[], participants?: string[] },
 *           fixed?: FixedSlot[] }} opts
 * @returns {ScheduledSlot[]}
 */
function scheduleMatches(matches, opts) {
  const { courts, startAt, slotMinutes } = opts;
  const gap = opts.gap ?? 2;
  if (!Number.isInteger(courts) || courts < 1 || courts > 50) throw new RangeError('courts phải 1..50');
  if (!Number.isInteger(slotMinutes) || slotMinutes < 5 || slotMinutes > 240) {
    throw new RangeError('slotMinutes phải 5..240');
  }
  const slotMs = slotMinutes * 60_000;
  const startMs = startAt.getTime();
  const fixed = opts.fixed ?? [];
  const ids = new Set(matches.map((m) => m.id));
  const pending = [...matches].sort((x, y) => x.priority - y.priority || (x.id < y.id ? -1 : 1));
  /** @type {Map<string, number>} */
  const slotOf = new Map();
  /** @type {ScheduledSlot[]} */
  const out = [];
  /** @type {Set<string>} */
  let prevBusy = new Set();
  for (const f of fixed) {
    if (f.startsAt.getTime() < startMs && f.endsAt.getTime() > startMs - slotMs) {
      for (const p of f.participants) prevBusy.add(p);
    }
  }
  let slot = 0;
  const maxMinSlot = matches.reduce((mx, m) => Math.max(mx, m.minSlot ?? 0), 0);
  const fixedSlots = fixed.reduce((acc, f) => acc + Math.max(1, Math.ceil((f.endsAt.getTime() - f.startsAt.getTime()) / slotMs)), 0);
  const maxSlots = maxMinSlot + matches.length * (gap + 1) + fixedSlots + 2; // chặn vòng lặp vô hạn với dữ liệu bệnh lý

  /** @param {SchedulableMatch} m */
  const ready = (m) => slot >= (m.minSlot ?? 0)
    && (m.after ?? []).every((d) => !ids.has(d) || (slotOf.has(d) && slot - /** @type {number} */ (slotOf.get(d)) >= gap));

  while (pending.length > 0 && slot <= maxSlots) {
    const slotStart = startMs + slot * slotMs;
    const slotEnd = slotStart + slotMs;
    const busy = new Set(slot === 0 ? opts.blocked?.participants ?? [] : []);
    const blockedCourts = new Set(slot === 0 ? opts.blocked?.courts ?? [] : []);
    for (const f of fixed) {
      if (f.startsAt.getTime() < slotEnd && f.endsAt.getTime() > slotStart) {
        if (f.court != null) blockedCourts.add(f.court);
        for (const p of f.participants) busy.add(p);
      }
    }
    const freeCourts = Array.from({ length: courts }, (_, i) => i + 1)
      .filter((c) => !blockedCourts.has(c));
    let used = 0;
    for (const strict of [true, false]) {
      for (let i = 0; i < pending.length && used < freeCourts.length; ) {
        const m = pending[i];
        const clash = m.participants.some((p) => busy.has(p));
        const tired = strict && m.participants.some((p) => prevBusy.has(p));
        if (!clash && !tired && ready(m)) {
          const court = freeCourts[used];
          used += 1;
          m.participants.forEach((p) => busy.add(p));
          slotOf.set(m.id, slot);
          out.push({ id: m.id, slot, court, startsAt: new Date(startAt.getTime() + slot * slotMinutes * 60_000) });
          pending.splice(i, 1);
        } else {
          i += 1;
        }
      }
    }
    prevBusy = busy;
    slot += 1;
  }
  return out;
}

/**
 * Số LƯỢT VĐV không được nghỉ: một người đánh 2 khung giờ liền nhau (khung n và n+1) tính 1 lượt.
 * @param {{ id: string, participants: string[] }[]} matches @param {{ id: string, slot: number }[]} slots
 * @returns {number}
 */
function countNoRest(matches, slots) {
  const slotOf = new Map(slots.map((s) => [s.id, s.slot]));
  /** @type {Map<string, number[]>} */
  const byPlayer = new Map();
  for (const m of matches) {
    const slot = slotOf.get(m.id);
    if (slot === undefined) continue;
    for (const p of new Set(m.participants)) byPlayer.set(p, [...(byPlayer.get(p) ?? []), slot]);
  }
  let n = 0;
  for (const list of byPlayer.values()) {
    list.sort((a, b) => a - b);
    for (let i = 1; i < list.length; i += 1) if (list[i] - list[i - 1] === 1) n += 1;
  }
  return n;
}

module.exports = { scheduleMatches, countNoRest };
