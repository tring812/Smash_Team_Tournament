import type { Match, Side } from "./types";

/**
 * GIỜ DỰ KIẾN theo diễn biến thực tế (không ghi vào máy chủ — giờ kế hoạch vẫn là `scheduledAt`).
 *
 *  - Trận đang ở sân (đang đánh / đã gọi): bắt đầu lúc gọi; dự kiến xong = bắt đầu + thời lượng,
 *    quá giờ rồi thì = bây giờ + 2′ → các trận sau tiếp tục trượt khi trận này còn kéo dài.
 *  - Trận chờ (có giờ + sân), xét theo giờ kế hoạch rồi số sân: bắt đầu = muộn nhất trong
 *    giờ kế hoạch, bây giờ, lúc sân của nó trống, lúc cả 4 VĐV đều rảnh. Không bao giờ sớm hơn kế hoạch.
 *  - Trễ chỉ lan sang sân khác qua VĐV chung; khung nghỉ tự hấp thụ trễ.
 */
export interface Projection {
  /** Giờ bắt đầu dự kiến (ms). */
  start: number;
  /** Giờ xong dự kiến (ms). */
  end: number;
  /** Lệch so với giờ kế hoạch (phút, ≥ 0). */
  delay: number;
  /** Trận đang ở sân đã quá thời lượng bao nhiêu phút (0 nếu chưa). */
  overrun: number;
}

const MIN = 60_000;
/** Lệch từ chừng này phút trở lên mới hiện nhãn "trễ". */
export const LATE_MINUTES = 5;
const OVERRUN_TAIL = 2 * MIN;

const keysOf = (s: Side | null): string[] =>
  (s?.players?.length ? s.players.map((p) => p.athleteId ?? `n:${p.name.trim().toLowerCase()}`) : s ? [`e:${s.id}`] : []);
const peopleOf = (m: Match) => [...keysOf(m.a), ...keysOf(m.b)];

/** Định dạng thời lượng đã trôi qua từ `iso` ("12′", >= 60′ → "2g15′" / "2g", >= 24g → "6 ngày"). */
export function since(iso: string | null, now: number): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const mins = Math.max(0, Math.floor((now - t) / MIN));
  if (mins < 60) return `${mins}′`;
  if (mins < 24 * 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}g${m}′` : `${h}g`;
  }
  return `${Math.floor(mins / (24 * 60))} ngày`;
}

/** Trận đang chiếm sân (đang đánh hoặc đã gọi, chưa xong). */
export const isOnCourt = (m: Match) => m.status === "live" || ((m.status === "pending" || m.status === "scheduled") && Boolean(m.calledAt));

/**
 * @param matches mọi trận của giải
 * @param now giờ hiện tại (ms)
 * @param defaultMinutes phút/trận của giải (khi trận chưa có thời lượng riêng)
 */
export function projectSchedule(matches: Match[], now: number, defaultMinutes: number): Map<string, Projection> {
  const out = new Map<string, Projection>();
  const courtFree = new Map<number, number>();
  const personFree = new Map<string, number>();
  const dur = (m: Match) => (m.slotMinutes ?? defaultMinutes) * MIN;
  const occupy = (m: Match, court: number | null, end: number) => {
    if (court !== null) courtFree.set(court, Math.max(courtFree.get(court) ?? 0, end));
    for (const p of peopleOf(m)) personFree.set(p, Math.max(personFree.get(p) ?? 0, end));
  };

  for (const m of matches) {
    if (!isOnCourt(m)) continue;
    const start = new Date(m.courtSince ?? m.calledAt ?? m.scheduledAt ?? now).getTime();
    const plannedEnd = start + dur(m);
    const end = Math.max(plannedEnd, now + OVERRUN_TAIL);
    occupy(m, m.court, end);
    const planned = m.scheduledAt ? new Date(m.scheduledAt).getTime() : start;
    out.set(m.id, { start, end, delay: Math.max(0, Math.round((start - planned) / MIN)), overrun: Math.max(0, Math.round((now - plannedEnd) / MIN)) });
  }

  const waiting = matches
    .filter((m) => (m.status === "pending" || m.status === "scheduled") && !m.calledAt && m.scheduledAt && m.court)
    .sort((x, y) => x.scheduledAt!.localeCompare(y.scheduledAt!) || (x.court ?? 0) - (y.court ?? 0));
  for (const m of waiting) {
    const planned = new Date(m.scheduledAt!).getTime();
    const people = peopleOf(m);
    const start = Math.max(planned, now, courtFree.get(m.court!) ?? 0, ...people.map((p) => personFree.get(p) ?? 0));
    const end = start + dur(m);
    occupy(m, m.court, end);
    out.set(m.id, { start, end, delay: Math.max(0, Math.round((start - planned) / MIN)), overrun: 0 });
  }
  return out;
}
