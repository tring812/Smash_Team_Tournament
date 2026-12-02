"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, CalendarClock, Clock, Coffee, Megaphone, PenLine, Search, Sparkles, Undo2, UserCheck } from "lucide-react";
import { api, fmtTime, isoToVnLocal } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { useLive } from "../../../../lib/useLive";
import { useMatchPatches } from "../../../../lib/useMatchPatches";
import { makeMatcher, shortTeamName } from "../../../../lib/playerSearch";
import { LATE_MINUTES, isOnCourt, projectSchedule, type Projection } from "../../../../lib/projection";
import type { CourtBoard, Match, ScheduleSlot, Side, Staff } from "../../../../lib/types";
import { Button, CardSkeleton, Modal, PageHeader, textInputClass } from "../../../../components/ui";
import { matchTitle } from "../../../../components/MatchViews";
import { useAdmin } from "../AdminContext";
import { MoveMatchModal } from "../MoveMatchModal";
import { NoRefereeHint, RefereeOptions } from "../RefereeOptions";

type QueueItem = CourtBoard["queue"][number];
type CourtRow = CourtBoard["courts"][number];

const MIN = 60_000;
const dayOf = (iso: string) => isoToVnLocal(iso).slice(0, 10);
const timeOf = (iso: string) => isoToVnLocal(iso).slice(11, 16);
const fmtDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Mã đội gọn trong ô: "MS-A1" → "A1" (mã nội dung hiện riêng); chưa có mã → tên gọn. */
const code = (s: Side | null) => s?.code?.replace(/^[^-]+-/, "") || (s ? shortTeamName(s).split(" / ")[0]! : "?");
const pair = (m: Match) => `${code(m.a)}–${code(m.b)}`;
const where = (m: Match) => (m.stage === "group" ? `Bảng ${m.groupName} · ${m.roundLabel}` : m.roundLabel);
const searchText = (m: Match) => `${m.category.code} ${m.a?.code ?? ""} ${m.b?.code ?? ""} ${m.a?.name ?? ""} ${m.b?.name ?? ""} ${where(m)}`;
const isWaiting = (m: Match) => (m.status === "pending" || m.status === "scheduled") && !m.calledAt;
const isDone = (m: Match) => m.status === "finished" || m.status === "walkover";
const scoreLine = (m: Match) => m.games.map((g) => `${g[0]}-${g[1]}`).join(", ");
const hasPoints = (m: Match) => m.games.some((g) => g[0] + g[1] > 0);
/** "12′" kể từ `iso`. */
const since = (iso: string | null, now: number) => (iso ? `${Math.max(0, Math.floor((now - new Date(iso).getTime()) / MIN))}′` : "");

type Tone = "wait" | "late" | "called" | "live" | "done";
const TONE: Record<Tone, { cell: string; text: string; dot: string }> = {
  wait: { cell: "border-l-slate-300 bg-surface", text: "text-slate-500", dot: "bg-slate-400" },
  late: { cell: "border-l-amber-400 bg-surface", text: "text-amber-700", dot: "bg-amber-500" },
  called: { cell: "border-l-amber-500 bg-amber-50", text: "text-amber-800", dot: "bg-amber-500" },
  live: { cell: "border-l-red-600 bg-red-50", text: "text-red-700", dot: "bg-red-600" },
  done: { cell: "border-l-emerald-500 bg-slate-50", text: "text-emerald-700", dot: "bg-emerald-600" },
};

/** Trạng thái ngắn của một trận trong ô sân `court`: chờ / trễ +N′ / đã gọi / đang đánh / xong. */
function statusOf(m: Match, p: Projection | undefined, court: number | null): { tone: Tone; label: string } {
  if (isDone(m)) return { tone: "done", label: m.status === "walkover" ? "W.O." : "Xong" };
  const elsewhere = court !== null && m.court !== null && m.court !== court ? ` · S${m.court}` : "";
  if (m.status === "live") return { tone: "live", label: `Đang đánh${elsewhere}` };
  if (isOnCourt(m)) return { tone: "called", label: `Đã gọi${elsewhere}` };
  if (p && p.delay >= LATE_MINUTES) return { tone: "late", label: `Trễ +${p.delay}′` };
  return { tone: "wait", label: "Chờ" };
}

/**
 * ĐIỀU PHỐI SÂN — màn hình BTC dùng suốt ngày thi đấu.
 * Lưới gọn hàng = khung giờ, cột = sân (cùng lưới với Xếp lịch sân); hàng "Trên sân" là tình trạng thực tế từng sân.
 * Mỗi ô chỉ tóm tắt mã đội + trạng thái; nhấn ô (hoặc tên sân) mới mở bảng thao tác: trận trên sân, trận của ô,
 * tìm và gọi trận chờ vào sân, trọng tài sân / trận. Tự cập nhật qua SSE, polling chỉ dự phòng.
 */
export default function CourtsPage() {
  const { t, version, busy, act, setError } = useAdmin();
  // Trọng tài nhập điểm / BTC khác gọi trận → bảng sân tải lại ngay (mọi thay đổi); lưới chỉ vá đúng trận vừa đổi.
  const { tick, anyTick, matchEvent, live } = useLive(t.id);
  const board = usePoll((s) => api<CourtBoard>(`/tournaments/${t.id}/courts`, { signal: s }), [t.id, version, anyTick], live ? 20_000 : 5_000);
  const staff = usePoll((s) => api<Staff[]>(`/tournaments/${t.id}/staff`, { signal: s }), [t.id, version], 120_000);
  const slotsPoll = usePoll((s) => api<ScheduleSlot[]>(`/tournaments/${t.id}/slots`, { signal: s }), [t.id, version, tick], 60_000);
  const matchesPoll = usePoll((s) => api<Match[]>(`/tournaments/${t.id}/matches`, { signal: s }), [t.id, version, tick], live ? 60_000 : 15_000);
  const patch = useMatchPatches(matchEvent);
  const matches = useMemo(() => (matchesPoll.data ?? []).filter((m) => m.status !== "cancelled" && m.status !== "bye").map(patch), [matchesPoll.data, patch]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(i); }, []);
  const proj = useMemo(() => projectSchedule(matches, now, t.slot_minutes), [matches, now, t.slot_minutes]);

  const slots = useMemo(() => slotsPoll.data ?? [], [slotsPoll.data]);
  const days = useMemo(() => [...new Set(slots.map((s) => dayOf(s.startsAt)))].sort(), [slots]);
  const today = dayOf(new Date(now).toISOString());
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : days.includes(today) ? today : days[0] ?? null;
  const daySlots = useMemo(() => slots.filter((s) => dayOf(s.startsAt) === day), [slots, day]);
  const nowSlot = daySlots.find((s) => { const st = new Date(s.startsAt).getTime(); return st <= now && now < st + s.minutes * MIN; }) ?? null;
  const byCell = useMemo(() => {
    const m = new Map<string, Match[]>();
    for (const x of matches) {
      if (!x.slotId) continue;
      const k = `${x.slotId}:${x.plannedCourt ?? x.court}`;
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  }, [matches]);

  const b = board.data;
  const queueById = useMemo(() => new Map((b?.queue ?? []).map((q) => [q.match.id, q])), [b]);
  /** Bản trận trong bảng sân (cập nhật lạc quan khi đổi trọng tài) — ưu tiên hơn bản trong lưới. */
  const boardMatch = useMemo(() => {
    const m = new Map<string, Match>();
    for (const c of b?.courts ?? []) if (c.current) m.set(c.current.id, c.current);
    for (const q of b?.queue ?? []) m.set(q.match.id, q.match);
    return m;
  }, [b]);
  const fresh = (m: Match) => boardMatch.get(m.id) ?? m;

  // Gọi / rút / chuyển sân chỉ đổi bảng sân + vài trận → tải lại riêng hai thứ đó (không tải lại thông tin giải).
  const boardOnly = { local: () => { void board.refresh(); void matchesPoll.refresh(); } };
  const doCall = (m: Match, court: number) =>
    act(() => api(`/matches/${m.id}/call`, { method: "POST", body: { court } }), `Đã gọi ${m.a?.name} – ${m.b?.name} vào sân ${court}`, boardOnly);
  /** Trọng tài sân / trận: đổi ngay trên bảng, chỉ khoá ô đó; lỗi → báo và tải lại bảng sân. */
  const [savingCourt, setSavingCourt] = useState<number | null>(null);
  const [savingMatch, setSavingMatch] = useState<string | null>(null);
  async function setCourtReferee(court: number, refereeUserId: string) {
    const who = (staff.data ?? []).find((s) => s.user_id === refereeUserId);
    board.mutate((bd) => ({ ...bd, courts: bd.courts.map((c) => (c.court === court ? { ...c, referee: who ? { id: who.user_id, name: who.full_name } : null } : c)) }));
    setSavingCourt(court);
    try {
      await api(`/tournaments/${t.id}/courts/${court}/referee`, { method: "PUT", body: { refereeUserId: refereeUserId || null } });
    } catch (e) {
      setError(`Giao trọng tài sân ${court} thất bại: ${(e as Error).message}`);
      void board.refresh();
    } finally {
      setSavingCourt(null);
    }
  }
  async function assignMatchReferee(m: Match, refereeUserId: string) {
    const who = (staff.data ?? []).find((s) => s.user_id === refereeUserId);
    const patchRef = who ? { id: who.user_id, name: who.full_name } : null;
    const applyMatch = (x: Match, updated?: Match) => (x.id === m.id ? (updated ?? { ...x, referee: patchRef }) : x);
    const applyBoard = (updated?: Match) => board.mutate((bd) => ({
      ...bd,
      courts: bd.courts.map((c) => (c.current?.id === m.id ? { ...c, current: applyMatch(c.current, updated) } : c)),
      queue: bd.queue.map((q) => (q.match.id === m.id ? { ...q, match: applyMatch(q.match, updated) } : q)),
    }));
    applyBoard();
    setSavingMatch(m.id);
    try {
      applyBoard(await api<Match>(`/matches/${m.id}/referee`, { method: "PUT", body: { refereeUserId: refereeUserId || null } }));
    } catch (e) {
      setError(`Chọn trọng tài trận ${m.a?.name ?? "?"} – ${m.b?.name ?? "?"} thất bại: ${(e as Error).message}`);
      void board.refresh();
    } finally {
      setSavingMatch(null);
    }
  }
  /** Gọi trận TRƯỚC giờ khai mạc → hỏi lại (dễ bấm nhầm khi đang chuẩn bị). */
  const [early, setEarly] = useState<{ m: Match; court: number } | null>(null);
  const beforeOpening = now < new Date(t.starts_at).getTime();
  /** Rút về trận ĐÃ CÓ ĐIỂM → hỏi lại. */
  const [uncalling, setUncalling] = useState<{ m: Match; court: number } | null>(null);
  const uncall = (m: Match, court: number) =>
    act(() => api(`/matches/${m.id}/uncall`, { method: "POST" }), `Đã rút trận khỏi sân ${court}`, boardOnly);
  const [moving, setMoving] = useState<Match | null>(null);

  // Bảng thao tác của một ô: chỉ mở khi nhấn ô / tên sân.
  const [sheet, setSheet] = useState<{ court: number; slotId: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const openSheet = (court: number, slotId: string | null) => { setQuery(""); setSheet({ court, slotId }); };
  const closeSheet = () => setSheet(null);
  const onCall = (m: Match, court: number) => { closeSheet(); if (beforeOpening) setEarly({ m, court }); else void doCall(m, court); };
  const onUncall = (m: Match, court: number) => { closeSheet(); if (hasPoints(m)) setUncalling({ m, court }); else void uncall(m, court); };
  const onMove = (m: Match) => { closeSheet(); setMoving(m); };

  // Mở trang / đổi ngày → cuộn lưới tới khung đang diễn ra.
  const gridRef = useRef<HTMLDivElement>(null);
  const nowRowRef = useRef<HTMLTableRowElement>(null);
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    const box = gridRef.current;
    if (!box || !day || !daySlots.length || scrolledFor.current === day) return;
    scrolledFor.current = day;
    const row = nowRowRef.current;
    if (row) box.scrollTop = Math.max(0, row.offsetTop - (box.querySelector("thead")?.clientHeight ?? 0) - 4);
  });

  const courts = b?.courts ?? [];
  const busyCourts = courts.filter((c) => c.current).map((c) => c.court);
  const count = {
    free: courts.filter((c) => !c.current).length,
    called: courts.filter((c) => c.current && c.current.status !== "live").length,
    live: courts.filter((c) => c.current?.status === "live").length,
  };

  // ----- nội dung bảng thao tác -----
  const sc = sheet ? courts.find((c) => c.court === sheet.court) : undefined;
  const sheetSlot = sheet?.slotId ? slots.find((s) => s.id === sheet.slotId) ?? null : null;
  const cellMatches = sheet && sheetSlot ? (byCell.get(`${sheetSlot.id}:${sheet.court}`) ?? []).filter((m) => m.id !== sc?.current?.id) : [];
  const listed = new Set([sc?.current?.id, ...cellMatches.map((m) => m.id)]);
  const rank = (q: QueueItem) => (q.match.id === sc?.suggestionId ? 0 : (q.match.plannedCourt ?? q.match.court) === sheet?.court ? 1 : 2);
  const pool = sheet ? (b?.queue ?? []).filter((q) => !listed.has(q.match.id)).sort((x, y) => rank(x) - rank(y)) : [];
  const matcher = makeMatcher(query);
  const found = pool.filter((q) => !matcher || matcher.test(searchText(q.match)));
  const LIMIT = 40;

  const rowProps = {
    court: sheet?.court ?? 0, courtBusy: Boolean(sc?.current), busy, staff: staff.data ?? [], savingMatch, proj,
    courtRef: sc?.referee ?? null, onCall, onMove, onAssignRef: assignMatchReferee,
    onOpenCourt: (c: number) => openSheet(c, sheet?.slotId ?? null),
  };

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Ngày thi đấu" title="Điều phối sân"
        desc="Lưới giờ × sân theo lịch đã xếp. Nhấn một ô hoặc tên sân để xem trận, tìm và gọi trận vào sân." />

      <NoRefereeHint staff={staff.data} slug={t.slug} />
      {board.error && <p role="alert" className="text-red-700">{board.error}</p>}
      {!b ? <CardSkeleton rows={4} /> : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {days.length > 1 && (
              <div role="tablist" aria-label="Ngày thi đấu" className="flex gap-1 overflow-x-auto">
                {days.map((d, i) => (
                  <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => setPickedDay(d)}
                    className={`min-h-9 shrink-0 cursor-pointer rounded-full px-3 text-xs font-bold ${d === day ? "bg-black text-white" : "border border-slate-200 bg-surface text-slate-700 hover:border-slate-400"}`}>
                    N{i + 1} · {fmtDay(d)}{d === today && " · hôm nay"}
                  </button>
                ))}
              </div>
            )}
            <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <Count dot="bg-emerald-600" label="Trống" n={count.free} />
              <Count dot="bg-amber-500" label="Đã gọi" n={count.called} />
              <Count dot="bg-red-600" label="Đang đánh" n={count.live} />
              <Count dot="bg-slate-400" label="Chờ gọi" n={b.queue.length} />
            </dl>
            <div className="ml-auto flex items-center gap-3 text-xs text-slate-500">
              <span className="flex items-center gap-1.5"><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-600" : "bg-slate-400"}`} />{live ? "Trực tiếp" : "Tự cập nhật 5 giây"}</span>
              <Link href={`/t/${t.slug}/admin/schedule`} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-slate-200 bg-surface px-3 font-bold text-slate-700 hover:border-slate-400">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden />Xếp lịch
              </Link>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-sm">
            <div ref={gridRef} className="max-h-[calc(100dvh-13rem)] overflow-auto overscroll-x-contain">
              <table className="w-full border-separate border-spacing-0 text-xs" style={{ minWidth: `${3.25 + courts.length * 5.25}rem` }}>
                <thead className="sticky top-0 z-20">
                  <tr className="bg-slate-50">
                    <th scope="col" className="sticky left-0 z-30 w-13 border-b border-r border-slate-200 bg-slate-50 px-2 py-1 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500">Giờ</th>
                    {courts.map((c) => (
                      <th key={c.court} scope="col" className="border-b border-r border-slate-200 p-0 last:border-r-0">
                        <button type="button" onClick={() => openSheet(c.court, nowSlot?.id ?? null)} aria-label={`Mở sân ${c.court}`}
                          className="flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-none! px-1 text-xs font-bold text-slate-800 hover:bg-slate-100">
                          <span aria-hidden className={`h-2 w-2 rounded-full ${!c.current ? "bg-emerald-600" : c.current.status === "live" ? "bg-red-600" : "bg-amber-500"}`} />
                          Sân {c.court}
                        </button>
                      </th>
                    ))}
                  </tr>
                  <tr className="bg-surface">
                    <th scope="row" className="sticky left-0 z-30 border-b-2 border-r border-b-slate-300 border-r-slate-200 bg-surface px-2 text-left text-[10px] font-bold uppercase leading-tight text-primary">Trên<br />sân</th>
                    {courts.map((c) => (
                      <td key={c.court} className="border-b-2 border-r border-b-slate-300 border-r-slate-100 p-0.5 last:border-r-0">
                        <NowCell c={c} sug={c.suggestionId ? queueById.get(c.suggestionId)?.match : undefined} now={now}
                          onOpen={() => openSheet(c.court, nowSlot?.id ?? null)} />
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!daySlots.length && (
                    <tr>
                      <td colSpan={courts.length + 1} className="px-3 py-6 text-center text-sm text-slate-500">
                        {slotsPoll.data ? <>Chưa có lưới giờ. Tạo khung giờ và xếp trận ở <Link href={`/t/${t.slug}/admin/schedule`} className="font-bold text-primary underline">Xếp lịch sân</Link>; vẫn gọi trận được bằng cách nhấn tên sân.</> : "Đang tải lưới giờ…"}
                      </td>
                    </tr>
                  )}
                  {daySlots.map((s) => {
                    const isNow = s.id === nowSlot?.id;
                    const time = timeOf(s.startsAt);
                    if (s.kind === "break") {
                      return (
                        <tr key={s.id}>
                          <th scope="row" className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-100 px-2 py-1 text-left font-mono text-[11px] font-bold text-slate-500">{time}</th>
                          <td colSpan={courts.length} className="border-b border-slate-200 bg-[repeating-linear-gradient(135deg,var(--color-slate-100)_0_6px,var(--color-surface)_6px_12px)] px-2 py-1 text-center text-[11px] font-semibold text-slate-500">
                            <span className="inline-flex items-center gap-1.5"><Coffee className="h-3.5 w-3.5" aria-hidden />{s.label ?? "Nghỉ"}</span>
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={s.id} ref={isNow ? nowRowRef : undefined} aria-current={isNow ? "time" : undefined}>
                        <th scope="row" className={`sticky left-0 z-10 border-b border-r border-slate-200 px-2 py-1 text-left align-middle ${isNow ? "bg-primary text-white" : "bg-slate-50 text-slate-900"}`}>
                          <span className="block font-mono text-[12px] font-bold leading-tight">{time}</span>
                          <span className={`block text-[9px] leading-tight ${isNow ? "text-white/80" : "text-slate-400"}`}>{isNow ? "bây giờ" : `${s.minutes}′`}</span>
                        </th>
                        {courts.map((c) => {
                          const here = byCell.get(`${s.id}:${c.court}`) ?? [];
                          const first = here.find((m) => !isDone(m)) ?? here[0];
                          const st = first ? statusOf(first, proj.get(first.id), c.court) : null;
                          const picked = sheet?.court === c.court && sheet.slotId === s.id;
                          return (
                            <td key={c.court} className={`border-b border-r border-slate-100 p-0.5 last:border-r-0 ${isNow ? "bg-primary/5" : ""}`}>
                              <button type="button" onClick={() => openSheet(c.court, s.id)}
                                aria-label={`Sân ${c.court} lúc ${time}: ${first && st ? `${first.category.code} ${pair(first)}, ${st.label}${here.length > 1 ? `, thêm ${here.length - 1} trận` : ""}` : "trống"}`}
                                className={`flex min-h-11 w-full cursor-pointer flex-col justify-center rounded-md! border-l-[3px] px-1.5 py-0.5 text-left transition-shadow hover:ring-1 hover:ring-slate-300 ${st ? TONE[st.tone].cell : "border-l-transparent"} ${picked ? "ring-2 ring-primary" : ""}`}>
                                {first && st && (
                                  <>
                                    <span className="flex min-w-0 items-baseline gap-1">
                                      <span className="shrink-0 text-[9px] font-bold text-slate-400">{first.category.code}</span>
                                      <span className={`truncate font-mono text-[12px] font-bold ${st.tone === "done" ? "text-slate-400" : "text-slate-900"}`}>{pair(first)}</span>
                                      {here.length > 1 && <span className="ml-auto shrink-0 rounded bg-slate-200 px-1 text-[9px] font-bold text-slate-700">+{here.length - 1}</span>}
                                    </span>
                                    <span className={`flex min-w-0 items-center gap-1 text-[10px] font-semibold leading-tight ${TONE[st.tone].text}`}>
                                      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE[st.tone].dot}`} /><span className="truncate">{st.label}</span>
                                    </span>
                                  </>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <ul aria-label="Chú thích" className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
            {([["wait", "Chờ"], ["late", "Trễ +N′ (dự kiến)"], ["called", "Đã gọi"], ["live", "Đang đánh"], ["done", "Xong"]] as const).map(([k, label]) => (
              <li key={k} className="flex items-center gap-1"><span aria-hidden className={`h-2 w-2 rounded-full ${TONE[k].dot}`} />{label}</li>
            ))}
            <li className="text-slate-400">· S3 = đang ở sân khác ô lịch</li>
          </ul>
        </>
      )}

      <Modal open={Boolean(sheet && sc)} onClose={closeSheet} maxWidth="max-w-lg"
        title={sheet ? `Sân ${sheet.court}${sheetSlot ? ` · ${timeOf(sheetSlot.startsAt)}` : ""}` : ""}>
        {sheet && sc && (
          <div className="space-y-4">
            <section aria-label={`Tình trạng sân ${sc.court}`} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${!sc.current ? "bg-emerald-50 text-emerald-700" : sc.current.status === "live" ? "bg-red-600 text-white" : "bg-amber-400 text-black"}`}>
                  {!sc.current ? "Trống" : sc.current.status === "live" ? "Đang đánh" : "Đã gọi"}{sc.current?.courtSince && <> · {since(sc.current.courtSince, now)}</>}
                </span>
                <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-bold text-slate-500">
                  <UserCheck className="h-4 w-4 shrink-0" aria-hidden /><span className="sr-only">Trọng tài sân {sc.court}</span>
                  <select value={sc.referee?.id ?? ""} disabled={savingCourt === sc.court} aria-busy={savingCourt === sc.court}
                    onChange={(e) => void setCourtReferee(sc.court, e.target.value)}
                    className={`${textInputClass} min-h-10 cursor-pointer py-1.5 text-xs sm:text-xs`}>
                    <option value="">— Chưa có trọng tài sân —</option>
                    <RefereeOptions staff={staff.data ?? []} />
                  </select>
                </label>
              </div>
              {sc.current ? (
                <div className="mt-3">
                  <p className="text-xs text-slate-500">{matchTitle(sc.current)}</p>
                  <p className="font-bold text-slate-900">{sc.current.a?.name} <span className="font-normal text-slate-400">vs</span> {sc.current.b?.name}</p>
                  {sc.current.games.length > 0 && <p className="tabular mt-1 text-lg font-bold text-red-700">{scoreLine(sc.current)}</p>}
                  <MatchRefSelect m={sc.current} courtRef={sc.referee} staff={staff.data ?? []} saving={savingMatch === sc.current.id} onAssign={assignMatchReferee} />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/ref/${sc.current.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-black px-4 text-sm font-bold text-white hover:bg-black/85">
                      <PenLine className="h-4 w-4" aria-hidden />Bàn điểm
                    </Link>
                    <Button variant="outline" className="px-3" disabled={busy} onClick={() => onMove(sc.current!)}>
                      <ArrowRightLeft className="h-4 w-4" aria-hidden />Chuyển sân
                    </Button>
                    {sc.current.status !== "live" && (
                      <Button variant="ghost" className="px-3" disabled={busy} onClick={() => onUncall(sc.current!, sc.court)}>
                        <Undo2 className="h-4 w-4" aria-hidden />Rút về
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-500">Sân trống — chọn trận bên dưới để gọi vào sân {sc.court}.</p>
              )}
            </section>

            {sheetSlot && cellMatches.length > 0 && (
              <section aria-label="Trận xếp ở ô này">
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Lịch ô {timeOf(sheetSlot.startsAt)} · sân {sc.court}</h4>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {cellMatches.map((m) => <SheetRow key={m.id} m={fresh(m)} q={queueById.get(m.id)} withRef {...rowProps} />)}
                </ul>
              </section>
            )}

            <section aria-label={`Gọi trận vào sân ${sc.court}`}>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Trận chờ · {pool.length}</h4>
              <label className="relative block">
                <span className="sr-only">Tìm trận chờ</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Mã đội (MS-A1), tên VĐV, bảng…"
                  className={`${textInputClass} pl-9 sm:pl-9`} />
              </label>
              {sc.current && <p className="mt-2 text-xs text-amber-800">Sân đang có trận — xong hoặc rút về mới gọi được trận mới vào sân {sc.court}.</p>}
              {found.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">{pool.length ? "Không có trận khớp từ khoá." : "Không còn trận nào chờ."}</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {found.slice(0, LIMIT).map((q) => <SheetRow key={q.match.id} m={q.match} q={q} suggested={q.match.id === sc.suggestionId} {...rowProps} />)}
                </ul>
              )}
              {found.length > LIMIT && <p className="mt-2 text-center text-xs text-slate-500">Còn {found.length - LIMIT} trận — gõ để lọc thêm.</p>}
            </section>
          </div>
        )}
      </Modal>

      <MoveMatchModal key={moving?.id ?? "none"} match={moving} courts={t.courts} busyCourts={busyCourts} onClose={() => setMoving(null)}
        onDone={() => { void board.refresh(); void matchesPoll.refresh(); }} />

      <Modal open={Boolean(early)} onClose={() => setEarly(null)} title="Giải chưa khai mạc">
        {early && (
          <>
            <p className="text-sm text-slate-600">
              Giải khai mạc lúc <strong className="tabular">{fmtTime(t.starts_at)}</strong>. Vẫn gọi <strong>{early.m.a?.name} – {early.m.b?.name}</strong> vào sân {early.court} ngay bây giờ?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEarly(null)}>Huỷ</Button>
              <Button variant="primary" disabled={busy} onClick={() => { const e = early; setEarly(null); void doCall(e.m, e.court); }}>
                <Megaphone className="h-4 w-4" aria-hidden />Vẫn gọi
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal open={Boolean(uncalling)} onClose={() => setUncalling(null)} title="Rút trận đã có điểm?">
        {uncalling && (
          <>
            <p className="text-sm text-slate-600">
              Trận <strong>{uncalling.m.a?.name} – {uncalling.m.b?.name}</strong> đã có điểm ({scoreLine(uncalling.m)}). Rút về hàng chờ thì sân {uncalling.court} trống, điểm vẫn giữ.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setUncalling(null)}>Huỷ</Button>
              <Button variant="danger" disabled={busy} onClick={() => { const u = uncalling; setUncalling(null); void uncall(u.m, u.court); }}>
                <Undo2 className="h-4 w-4" aria-hidden />Vẫn rút về
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function Count({ dot, label, n }: { dot: string; label: string; n: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
      <dt>{label}</dt>
      <dd className="font-bold tabular-nums text-slate-900">{n}</dd>
    </div>
  );
}

/** Ô hàng "Trên sân": trận đang ở sân (mã đội, game đang đánh, thời gian chiếm sân) hoặc "Trống" + gợi ý trận kế tiếp. */
function NowCell({ c, sug, now, onOpen }: { c: CourtRow; sug: Match | undefined; now: number; onOpen: () => void }) {
  const m = c.current;
  const last = m?.games[m.games.length - 1];
  const tone: Tone | null = !m ? null : m.status === "live" ? "live" : "called";
  return (
    <button type="button" onClick={onOpen}
      aria-label={`Sân ${c.court} hiện tại: ${m ? `${m.category.code} ${pair(m)}, ${m.status === "live" ? "đang đánh" : "đã gọi"}` : `trống${sug ? `, gợi ý ${pair(sug)}` : ""}`}`}
      className={`flex min-h-12 w-full cursor-pointer flex-col justify-center rounded-md! border-l-[3px] px-1.5 py-0.5 text-left transition-shadow hover:ring-1 hover:ring-slate-300 ${tone ? TONE[tone].cell : "border-l-emerald-500 bg-emerald-50/60"}`}>
      {m && tone ? (
        <>
          <span className="flex min-w-0 items-baseline gap-1">
            <span className="shrink-0 text-[9px] font-bold text-slate-400">{m.category.code}</span>
            <span className="truncate font-mono text-[12px] font-bold text-slate-900">{pair(m)}</span>
          </span>
          <span className={`truncate text-[10px] font-semibold leading-tight ${TONE[tone].text}`}>
            {m.status === "live" ? `${last ? `${last[0]}-${last[1]}` : "Đang đánh"}` : "Đã gọi"} · {since(m.courtSince, now)}
          </span>
        </>
      ) : (
        <>
          <span className="text-[11px] font-bold text-emerald-700">Trống</span>
          <span className="flex min-w-0 items-center gap-0.5 text-[10px] leading-tight text-slate-500">
            {sug ? <><Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden /><span className="truncate font-mono">{pair(sug)}</span></> : "—"}
          </span>
        </>
      )}
    </button>
  );
}

/** Ô chọn trọng tài trận (trống = theo trọng tài sân). */
function MatchRefSelect({ m, courtRef, staff, saving, onAssign }: {
  m: Match; courtRef: { id: string; name: string } | null | undefined; staff: Staff[]; saving: boolean;
  onAssign: (m: Match, refereeUserId: string) => Promise<void>;
}) {
  return (
    <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-slate-600">
      <span className="shrink-0 text-slate-500">TT trận:</span>
      <select value={m.referee?.id ?? ""} disabled={saving} aria-busy={saving}
        aria-label={`Trọng tài trận ${m.a?.name ?? "?"} gặp ${m.b?.name ?? "?"}`}
        onChange={(e) => void onAssign(m, e.target.value)}
        className={`${textInputClass} min-h-10 cursor-pointer py-1.5 text-xs sm:text-xs`}>
        <option value="">{courtRef ? `— Theo TT sân (${courtRef.name}) —` : "— Chưa chọn TT (chỉ BTC) —"}</option>
        <RefereeOptions staff={staff} />
      </select>
    </label>
  );
}

/** Một trận trong bảng thao tác: trạng thái, lý do chưa gọi được, Gọi vào sân / dời / trọng tài trận. */
function SheetRow({ m, q, suggested = false, withRef = false, court, courtBusy, busy, staff, savingMatch, proj, courtRef, onCall, onMove, onAssignRef, onOpenCourt }: {
  m: Match; q: QueueItem | undefined; suggested?: boolean;
  /** Hiện ô chọn trọng tài trận (trận của ô); hàng trận chờ bỏ đi cho gọn. */
  withRef?: boolean; court: number; courtBusy: boolean; busy: boolean; staff: Staff[];
  savingMatch: string | null; proj: Map<string, Projection>; courtRef: { id: string; name: string } | null;
  onCall: (m: Match, court: number) => void; onMove: (m: Match) => void;
  onAssignRef: (m: Match, refereeUserId: string) => Promise<void>; onOpenCourt: (court: number) => void;
}) {
  const st = statusOf(m, proj.get(m.id), court);
  const waiting = isWaiting(m);
  const blocked = Boolean(q?.busyWith.length);
  const planned = m.plannedCourt ?? m.court;
  const actions = waiting && q && (
    <div className="flex shrink-0 items-center gap-1.5">
      <Button variant="primary" className="min-h-10 px-3 text-xs sm:px-3" disabled={busy || courtBusy || blocked} onClick={() => onCall(m, court)}
        aria-label={`Gọi ${m.a?.name ?? "?"} gặp ${m.b?.name ?? "?"} vào sân ${court}`}>
        <Megaphone className="h-4 w-4" aria-hidden />Gọi
      </Button>
      <Button variant="ghost" className="min-h-10 px-2.5 sm:px-2.5" disabled={busy} onClick={() => onMove(m)} aria-label={`Dời trận ${m.a?.name} gặp ${m.b?.name}`}>
        <Clock className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
  return (
    <li className="px-3 py-2.5 text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
            {m.scheduledAt && <span className="tabular font-semibold text-slate-700">{timeOf(m.scheduledAt)}{planned ? ` · S${planned}` : ""}</span>}
            <span>{matchTitle(m)}</span>
            {suggested && <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 font-bold text-primary"><Sparkles className="h-3 w-3" aria-hidden />Gợi ý</span>}
            <span className={`ml-auto inline-flex items-center gap-1 font-semibold ${TONE[st.tone].text}`}><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${TONE[st.tone].dot}`} />{st.label}</span>
          </div>
          <p className="mt-0.5 font-semibold text-slate-900">
            <span className="font-mono text-xs text-slate-500">{code(m.a)}</span> {m.a?.name ?? "Chưa rõ"} <span className="font-normal text-slate-400">vs</span>{" "}
            <span className="font-mono text-xs text-slate-500">{code(m.b)}</span> {m.b?.name ?? "Chưa rõ"}
          </p>
          {(q?.busyWith.length || q?.restingMinutes) ? (
            <p className="mt-1 flex flex-wrap gap-1">
              {q.busyWith.map((x) => (
                <span key={x.name} className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">{x.name} đang ở sân {x.court ?? "?"}</span>
              ))}
              {q.restingMinutes > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"><Coffee className="h-3 w-3" aria-hidden />Nghỉ thêm ~{q.restingMinutes}′</span>
              )}
            </p>
          ) : null}
          {isDone(m) && m.games.length > 0 && <p className="tabular mt-1 text-xs font-bold text-slate-600">{scoreLine(m)}</p>}
          {waiting && !q && <p className="mt-1 text-xs text-slate-500">Chưa đủ 2 đội — chưa gọi được.</p>}
          {isOnCourt(m) && m.court !== null && m.court !== court && (
            <Button variant="ghost" className="mt-1 min-h-9 px-2 text-xs" onClick={() => onOpenCourt(m.court!)}>Mở sân {m.court}</Button>
          )}
        </div>
        {actions}
      </div>
      {waiting && q && withRef && (
        <MatchRefSelect m={m} courtRef={planned === court ? courtRef : null} staff={staff} saving={savingMatch === m.id} onAssign={onAssignRef} />
      )}
    </li>
  );
}
