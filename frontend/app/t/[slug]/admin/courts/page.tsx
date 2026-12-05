"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, CalendarClock, Check, Clock, Coffee, Copy, FileText, Megaphone, PenLine, Pencil, Search, Sparkles, Undo2, UserCheck, Video } from "lucide-react";
import { api, ApiError, fmtTime, isoToVnLocal } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { useLive } from "../../../../lib/useLive";
import { useMatchPatches } from "../../../../lib/useMatchPatches";
import { makeMatcher, shortTeamName } from "../../../../lib/playerSearch";
import { LATE_MINUTES, isOnCourt, projectSchedule, since, type Projection } from "../../../../lib/projection";
import type { CourtBoard, Match, ScheduleSlot, Side, Staff } from "../../../../lib/types";
import { NO_SHOW_WARN_MINUTES, isDone, noShowMinutes, scoreLine, matchCourt, courtName, courtShort } from "../../../../lib/match";
import { Button, Card, CardSkeleton, Modal, PageHeader, textInputClass } from "../../../../components/ui";
import { matchTitle } from "../../../../components/MatchViews";
import { useAdmin } from "../AdminContext";
import { CorrectResultModal } from "../CorrectResultModal";
import { MoveMatchModal } from "../MoveMatchModal";
import { CourtFocusBar, focusCourts, useCourtFocus } from "../CourtFocus";
import { MatchRefBaseOptions, NO_REFEREE, NoRefereeHint, RefereeOptions, followsCourtRef, matchRefValue, refereeNotes, saveMatchReferee, useRefLockConfirm, type RefNote } from "../RefereeOptions";

type QueueItem = CourtBoard["queue"][number];
type CourtRow = CourtBoard["courts"][number];

const MIN = 60_000;

/** Tên sân theo số hiệu BTC đặt (Xếp lịch sân → bấm tiêu đề cột sân). */
function useCourtName() {
  const { t } = useAdmin();
  return (n: number | null | undefined) => courtName(t.court_labels, n);
}
const dayOf = (iso: string) => isoToVnLocal(iso).slice(0, 10);
const timeOf = (iso: string) => isoToVnLocal(iso).slice(11, 16);
const fmtDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Mã đội gọn trong ô: "MS-A1" → "A1" (mã nội dung hiện riêng); chưa có mã → bỏ trống phần mã. */
const teamCode = (s: Side | null) => s?.code?.replace(/^[^-]+-/, "") || null;
const pair = (m: Match) => {
  const a = teamCode(m.a);
  const b = teamCode(m.b);
  return a || b ? `${a ?? "?"}–${b ?? "?"}` : m.roundLabel;
};
const pairNames = (m: Match) => `${shortTeamName(m.a)} vs ${shortTeamName(m.b)}`;
const where = (m: Match) => (m.stage === "group" ? `Bảng ${m.groupName} · ${m.roundLabel}` : m.roundLabel);
const searchText = (m: Match) => `${m.category.code} ${m.a?.code ?? ""} ${m.b?.code ?? ""} ${m.a?.name ?? ""} ${m.b?.name ?? ""} ${where(m)}`;
const isWaiting = (m: Match) => (m.status === "pending" || m.status === "scheduled") && !m.calledAt;
const hasPoints = (m: Match) => m.games.some((g) => g[0] + g[1] > 0);

type Tone = "wait" | "late" | "called" | "live" | "done";
const TONE: Record<Tone, { text: string; dot: string; badge: string }> = {
  wait: { text: "text-slate-500", dot: "bg-slate-400", badge: "bg-slate-100 text-slate-600" },
  late: { text: "text-amber-700", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-800" },
  called: { text: "text-amber-800", dot: "bg-amber-500", badge: "bg-amber-400 text-black" },
  live: { text: "text-red-700", dot: "bg-red-600", badge: "bg-red-600 text-white" },
  done: { text: "text-emerald-700", dot: "bg-emerald-600", badge: "bg-emerald-50 text-emerald-700" },
};

/** Trạng thái ngắn của một trận trong ô sân `court`: chờ / trễ +N′ / đã gọi / đang đánh / xong. */
function statusOf(m: Match, p: Projection | undefined, court: number | null): { tone: Tone; label: string } {
  if (isDone(m)) return { tone: "done", label: m.status === "walkover" ? "W.O." : "Xong" };
  const elsewhere = court !== null && m.court !== null && m.court !== court ? ` · ${courtShort(matchCourt(m))}` : "";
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
  const cn = useCourtName();
  // Trọng tài nhập điểm / BTC khác gọi trận → bảng sân tải lại ngay (mọi thay đổi); lưới chỉ vá đúng trận vừa đổi.
  const { tick, anyTick, matchEvent, live } = useLive(t.id);
  // Tỉ số mỗi điểm không tải lại bảng sân (anyTick bỏ qua) — vá bằng `patch` bên dưới. Mất SSE: dự phòng 10 giây.
  const board = usePoll((s) => api<CourtBoard>(`/tournaments/${t.id}/courts`, { signal: s }), [t.id, version, anyTick], live ? 20_000 : 10_000);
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

  const b = useMemo(() => board.data && {
    ...board.data,
    courts: board.data.courts.map((c) => (c.current ? { ...c, current: patch(c.current) } : c)),
  }, [board.data, patch]);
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
  // Đang có SSE thì chính thao tác này sẽ báo về (bảng sân + trận đổi) → không tải lại lần nữa.
  const boardOnly = { local: () => { if (live) return; void board.refresh(); void matchesPoll.refresh(); } };
  const doCall = (m: Match, court: number) =>
    act(() => api(`/matches/${m.id}/call`, { method: "POST", body: { court } }), `Đã gọi ${m.a?.name} – ${m.b?.name} vào sân ${cn(court)}`, boardOnly);
  /** Trọng tài sân / trận: đổi ngay trên bảng, chỉ khoá ô đó; lỗi → báo và tải lại bảng sân. */
  const [savingCourt, setSavingCourt] = useState<number | null>(null);
  const [savingMatch, setSavingMatch] = useState<string | null>(null);
  /** Người được chọn đang phụ trách sân khác → hỏi có chuyển sang sân này không (mỗi trọng tài một sân). */
  const [moveRef, setMoveRef] = useState<{ court: number; refereeUserId: string; name: string; from: number } | null>(null);
  async function setCourtReferee(court: number, refereeUserId: string, move = false) {
    const who = (staff.data ?? []).find((s) => s.user_id === refereeUserId);
    board.mutate((bd) => ({ ...bd, courts: bd.courts.map((c) => (c.court === court ? { ...c, referee: who ? { id: who.user_id, name: who.full_name } : null } : c)) }));
    setSavingCourt(court);
    try {
      await api(`/tournaments/${t.id}/courts/${court}/referee`, { method: "PUT", body: { refereeUserId: refereeUserId || null, ...(move ? { move } : {}) } });
      if (move) void board.refresh();
    } catch (e) {
      if (e instanceof ApiError && e.code === "REFEREE_BUSY" && typeof e.body.fromCourt === "number") {
        setMoveRef({ court, refereeUserId, name: who?.full_name ?? "Trọng tài", from: e.body.fromCourt });
      } else {
        setError(`Giao trọng tài sân ${cn(court)} thất bại: ${(e as Error).message}`);
      }
      void board.refresh();
    } finally {
      setSavingCourt(null);
    }
  }
  const lock = useRefLockConfirm();
  async function assignMatchReferee(m: Match, refereeUserId: string) {
    const who = (staff.data ?? []).find((s) => s.user_id === refereeUserId);
    const patchRef = who ? { id: who.user_id, name: who.full_name } : null;
    const applyMatch = (x: Match, updated?: Match) => (x.id === m.id ? (updated ?? { ...x, referee: patchRef, noReferee: refereeUserId === NO_REFEREE }) : x);
    const applyBoard = (updated?: Match) => board.mutate((bd) => ({
      ...bd,
      courts: bd.courts.map((c) => (c.current?.id === m.id ? { ...c, current: applyMatch(c.current, updated) } : c)),
      queue: bd.queue.map((q) => (q.match.id === m.id ? { ...q, match: applyMatch(q.match, updated) } : q)),
    }));
    applyBoard();
    setSavingMatch(m.id);
    try {
      const updated = await saveMatchReferee(m, refereeUserId, lock.confirm);
      if (updated) applyBoard(updated); else void board.refresh();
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
    act(() => api(`/matches/${m.id}/uncall`, { method: "POST" }), `Đã rút trận khỏi sân ${cn(court)}`, boardOnly);
  const [moving, setMoving] = useState<Match | null>(null);
  const [correcting, setCorrecting] = useState<Match | null>(null);

  // Bảng thao tác của một ô: chỉ mở khi nhấn ô / tên sân.
  const [sheet, setSheet] = useState<{ court: number; slotId: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const openSheet = (court: number, slotId: string | null) => { setQuery(""); setSheet({ court, slotId }); };
  const closeSheet = () => setSheet(null);
  const onCall = (m: Match, court: number) => { closeSheet(); if (beforeOpening) setEarly({ m, court }); else void doCall(m, court); };
  /** Trận đang đánh (0-0) hoặc đã có điểm → hỏi lại trước khi rút. */
  const onUncall = (m: Match, court: number) => { closeSheet(); if (m.status === "live" || hasPoints(m)) setUncalling({ m, court }); else void uncall(m, court); };
  const onMove = (m: Match) => { closeSheet(); setMoving(m); };
  const onCorrect = (m: Match) => { closeSheet(); setCorrecting(m); };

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
  const [focus, setFocus] = useCourtFocus();
  const shown = focusCourts(courts, (c) => c.court, focus);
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
  const history = sheet ? matches.filter((m) => isDone(m) && m.court === sheet.court && !listed.has(m.id))
    .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)) : [];

  const rowProps = {
    court: sheet?.court ?? 0, courtBusy: Boolean(sc?.current), busy, staff: staff.data ?? [], savingMatch, proj,
    courtRef: sc?.referee ?? null, onCall, onMove, onCorrect, onAssignRef: assignMatchReferee,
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {days.length > 1 && (
                <div role="tablist" aria-label="Ngày thi đấu" className="atlas-filter-bar flex gap-1 overflow-x-auto bg-slate-100 p-1">
                  {days.map((d, i) => (
                    <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => setPickedDay(d)}
                      className="atlas-choice min-h-11 shrink-0 cursor-pointer rounded-full px-3.5 text-xs font-bold transition-colors">
                      N{i + 1} · {fmtDay(d)}{d === today && " · hôm nay"}
                    </button>
                  ))}
                </div>
              )}
              <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <Count dot="bg-emerald-600" label="Trống" n={count.free} />
                <Count dot="bg-amber-500" label="Đã gọi" n={count.called} />
                <Count dot="bg-red-600" label="Đang đánh" n={count.live} />
                <Count dot="bg-slate-400" label="Chờ gọi" n={b.queue.length} />
              </dl>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span className="flex items-center gap-1.5"><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-600" : "bg-slate-400"}`} />{live ? "Trực tiếp" : "Tự cập nhật 10 giây"}</span>
              <Link href={`/t/${t.slug}/admin/schedule`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-slate-200 bg-surface px-3.5 font-bold text-slate-700 hover:border-slate-400">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden />Xếp lịch
              </Link>
            </div>
          </div>

          <CourtFocusBar courts={courts.map((c) => c.court)} labels={t.court_labels} focus={focus} onFocus={setFocus} />
          <Card className="overflow-hidden">
            <div ref={gridRef} className="max-h-[calc(100dvh-13rem)] overflow-auto overscroll-x-contain">
              <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: `${6 + shown.length * 13.5}rem` }}>
                <colgroup>
                  <col className="w-24 sm:w-28" />
                  {shown.map((c) => <col key={c.court} />)}
                </colgroup>
                <thead className="sticky top-0 z-20 bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="sticky left-0 z-30 border-b border-slate-100 bg-slate-50 px-4 py-3">Giờ</th>
                    {shown.map((c) => (
                      <th key={c.court} scope="col" className="border-b border-l border-slate-100 p-0">
                        <button type="button" onClick={() => openSheet(c.court, nowSlot?.id ?? null)} aria-label={`Mở sân ${cn(c.court)}`}
                          className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-none! px-4 py-2.5 text-left text-xs font-bold uppercase tracking-wide text-slate-500 transition-colors hover:bg-surface-2 hover:text-slate-800">
                          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${!c.current ? "bg-emerald-600" : c.current.status === "live" ? "bg-red-600" : "bg-amber-500"}`} />
                          Sân {cn(c.court)}
                        </button>
                      </th>
                    ))}
                  </tr>
                  <tr className="bg-surface normal-case tracking-normal">
                    <th scope="row" className="sticky left-0 z-30 border-b border-slate-200 bg-surface px-4 py-3 align-top text-left">
                      <span className="block text-sm font-semibold text-primary">Trên sân</span>
                      <span className="mt-0.5 block text-xs font-normal text-slate-500">Hiện tại</span>
                    </th>
                    {shown.map((c) => (
                      <td key={c.court} className="border-b border-l border-slate-200 p-0 align-top">
                        <NowCell c={c} sug={c.suggestionId ? queueById.get(c.suggestionId)?.match : undefined} now={now}
                          onOpen={() => openSheet(c.court, nowSlot?.id ?? null)} />
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!daySlots.length && (
                    <tr>
                      <td colSpan={shown.length + 1} className="px-4 py-8 text-center text-sm text-slate-500">
                        {slotsPoll.data ? <>Chưa có lưới giờ. Tạo khung giờ và xếp trận ở <Link href={`/t/${t.slug}/admin/schedule`} className="font-bold text-primary underline">Xếp lịch sân</Link>; vẫn gọi trận được bằng cách nhấn tên sân.</> : "Đang tải lưới giờ…"}
                      </td>
                    </tr>
                  )}
                  {daySlots.map((s) => {
                    const isNow = s.id === nowSlot?.id;
                    const time = timeOf(s.startsAt);
                    if (s.kind === "break") {
                      return (
                        <tr key={s.id} className="border-t border-slate-100">
                          <th scope="row" className="tabular sticky left-0 z-10 border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-left text-sm font-semibold text-slate-500">{time}</th>
                          <td colSpan={shown.length} className="border-t border-l border-slate-100 bg-[repeating-linear-gradient(135deg,var(--color-slate-100)_0_6px,var(--color-surface)_6px_12px)] px-4 py-2.5 text-center text-xs font-semibold text-slate-500">
                            <span className="inline-flex items-center gap-1.5"><Coffee className="h-3.5 w-3.5" aria-hidden />{s.label ?? "Nghỉ"}</span>
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={s.id} ref={isNow ? nowRowRef : undefined} aria-current={isNow ? "time" : undefined}>
                        <th scope="row" className={`tabular sticky left-0 z-10 border-t border-slate-100 px-4 py-3 text-left align-top ${isNow ? "bg-surface-2 shadow-[inset_3px_0_0_var(--color-primary)]" : "bg-surface"}`}>
                          <span className={`block text-sm font-semibold leading-snug ${isNow ? "text-primary" : "text-slate-900"}`}>{time}</span>
                          <span className="mt-0.5 block text-xs font-normal text-slate-500">{isNow ? "Bây giờ" : `${s.minutes}′`}</span>
                        </th>
                        {shown.map((c) => {
                          const here = byCell.get(`${s.id}:${c.court}`) ?? [];
                          const first = here.find((m) => !isDone(m)) ?? here[0];
                          const st = first ? statusOf(first, proj.get(first.id), c.court) : null;
                          const picked = sheet?.court === c.court && sheet.slotId === s.id;
                          return (
                            <td key={c.court} className={`border-t border-l border-slate-100 p-0 align-top ${isNow ? "bg-surface-2/40" : "bg-surface"}`}>
                              <button type="button" onClick={() => openSheet(c.court, s.id)}
                                aria-label={`Sân ${cn(c.court)} lúc ${time}: ${first && st ? `${first.category.code} ${pair(first)} (${pairNames(first)}), ${st.label}${here.length > 1 ? `, thêm ${here.length - 1} trận` : ""}` : "trống"}`}
                                className={`flex min-h-18 w-full min-w-0 cursor-pointer flex-col justify-start rounded-none! px-4 py-3 text-left transition-colors hover:bg-surface-2/70 ${picked ? "ring-2 ring-inset ring-primary" : ""}`}>
                                {first && st && (
                                  <CompactCell m={first} tone={st.tone} statusLabel={st.label} extra={here.length - 1} />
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
          </Card>
          <ul aria-label="Chú thích" className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
            {([["wait", "Chờ"], ["late", "Trễ +N′ (dự kiến)"], ["called", "Đã gọi"], ["live", "Đang đánh"], ["done", "Xong"]] as const).map(([k, label]) => (
              <li key={k} className="flex items-center gap-1"><span aria-hidden className={`h-2 w-2 rounded-full ${TONE[k].dot}`} />{label}</li>
            ))}
            <li className="text-slate-400">· S3 = đang ở sân khác ô lịch</li>
          </ul>
        </>
      )}

      {lock.dialog}
      <Modal open={Boolean(sheet && sc)} onClose={closeSheet} maxWidth="max-w-lg"
        title={sheet ? `Sân ${cn(sheet.court)}${sheetSlot ? ` · ${timeOf(sheetSlot.startsAt)}` : ""}` : ""}>
        {sheet && sc && (
          <div className="space-y-4">
            <ObsLink slug={t.slug} court={sc.court} />
            <section aria-label={`Tình trạng sân ${cn(sc.court)}`} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${!sc.current ? "bg-emerald-50 text-emerald-700" : sc.current.status === "live" ? "bg-red-600 text-white" : "bg-amber-400 text-black"}`}>
                  {!sc.current ? "Trống" : sc.current.status === "live" ? "Đang đánh" : "Đã gọi"}{sc.current?.courtSince && <> · {since(sc.current.courtSince, now)}</>}
                </span>
                <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-bold text-slate-500">
                  <UserCheck className="h-4 w-4 shrink-0" aria-hidden /><span className="shrink-0">TT sân<span className="sr-only"> {cn(sc.court)}</span></span>
                  <select value={sc.referee?.id ?? ""} disabled={savingCourt === sc.court} aria-busy={savingCourt === sc.court}
                    onChange={(e) => void setCourtReferee(sc.court, e.target.value)}
                    className={`${textInputClass} min-h-11 cursor-pointer py-1.5 text-xs sm:text-xs`}>
                    <option value="">— Chưa có trọng tài sân —</option>
                    <RefereeOptions staff={staff.data ?? []} notes={refereeNotes(b?.courts ?? [], sc.court, b?.playing, t.court_labels)} />
                  </select>
                </label>
              </div>
              {sc.referee && b?.playing?.some((p) => p.userId === sc.referee?.id) && (
                <p role="status" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <strong>{sc.referee.name}</strong> (TT sân) đang thi đấu ở sân {cn(b.playing.find((p) => p.userId === sc.referee?.id)?.court)} — gọi trận vào sân này thì chọn trọng tài khác hoặc <em>Chưa có trọng tài</em>.
                </p>
              )}
              {sc.current ? (
                <div className="mt-3">
                  <p className="text-xs text-slate-500">{matchTitle(sc.current)}</p>
                  <p className="font-bold text-slate-900">{sc.current.a?.name} <span className="font-normal text-slate-400">vs</span> {sc.current.b?.name}</p>
                  {sc.current.games.length > 0 && <p className="tabular mt-1 text-lg font-bold text-red-700">{scoreLine(sc.current)}</p>}
                  {sc.current.noShow && sc.current.status !== "live" && (
                    <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
                      <span className="min-w-0 flex-[1_1_12rem]">Trọng tài báo <strong>{noShowWho(sc.current)}</strong> chưa vào sân (gọi {since(sc.current.courtSince, now)} trước).
                        {(noShowMinutes(sc.current, now) ?? 0) >= NO_SHOW_WARN_MINUTES && <> <strong>Đã vắng {noShowMinutes(sc.current, now)}′ — quá {NO_SHOW_WARN_MINUTES}′, BTC cân nhắc xử W.O. ở Bàn điểm.</strong></>}</span>
                      <Button variant="outline" className="px-3" disabled={busy} onClick={() => { const m = sc.current!; closeSheet(); void doCall(m, sc.court); }}>
                        <Megaphone className="h-4 w-4" aria-hidden />Gọi lại
                      </Button>
                    </div>
                  )}
                  <MatchRefSelect m={sc.current} courtRef={sc.referee} staff={staff.data ?? []} saving={savingMatch === sc.current.id} onAssign={assignMatchReferee}
                    notes={refereeNotes(b?.courts ?? [], sc.court, b?.playing, t.court_labels)} />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/ref/${sc.current.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-on-primary hover:bg-primary-hover">
                      <PenLine className="h-4 w-4" aria-hidden />Bàn điểm
                    </Link>
                    <Button variant="outline" className="px-3" disabled={busy} onClick={() => onMove(sc.current!)}>
                      <ArrowRightLeft className="h-4 w-4" aria-hidden />Chuyển sân
                    </Button>
                    {(sc.current.status !== "live" || !hasPoints(sc.current)) && (
                      <Button variant="ghost" className="px-3" disabled={busy} onClick={() => onUncall(sc.current!, sc.court)}>
                        <Undo2 className="h-4 w-4" aria-hidden />{sc.current.status === "live" ? "Huỷ gọi" : "Rút về"}
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-500">Sân trống — chọn trận bên dưới để gọi vào sân {cn(sc.court)}.</p>
              )}
            </section>

            {sheetSlot && cellMatches.length > 0 && (
              <section aria-label="Trận xếp ở ô này">
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Lịch ô {timeOf(sheetSlot.startsAt)} · sân {cn(sc.court)}</h4>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {cellMatches.map((m) => <SheetRow key={m.id} m={fresh(m)} q={queueById.get(m.id)} withRef {...rowProps} />)}
                </ul>
              </section>
            )}

            <section aria-label={`Gọi trận vào sân ${cn(sc.court)}`}>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Trận chờ · {pool.length}</h4>
              <label className="relative block">
                <span className="sr-only">Tìm trận chờ</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Mã đội (MS-A1), tên VĐV, bảng…"
                  className={`${textInputClass} pl-9 sm:pl-9`} />
              </label>
              {sc.current && <p className="mt-2 text-xs text-amber-800">Sân đang có trận — xong hoặc rút về mới gọi được trận mới vào sân {cn(sc.court)}.</p>}
              {found.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">{pool.length ? "Không có trận khớp từ khoá." : "Không còn trận nào chờ."}</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {found.slice(0, LIMIT).map((q) => <SheetRow key={q.match.id} m={q.match} q={q} suggested={q.match.id === sc.suggestionId} {...rowProps} />)}
                </ul>
              )}
              {found.length > LIMIT && <p className="mt-2 text-center text-xs text-slate-500">Còn {found.length - LIMIT} trận — gõ để lọc thêm.</p>}
            </section>

            {history.length > 0 && (
              <section aria-label={`Lịch sử sân ${cn(sc.court)}`}>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Đã đấu ở sân {cn(sc.court)} · {history.length}</h4>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {history.slice(0, LIMIT).map((m) => <SheetRow key={m.id} m={m} q={undefined} {...rowProps} />)}
                </ul>
              </section>
            )}
          </div>
        )}
      </Modal>

      <MoveMatchModal key={moving?.id ?? "none"} match={moving} courts={t.courts} busyCourts={busyCourts} onClose={() => setMoving(null)}
        onDone={() => { void board.refresh(); void matchesPoll.refresh(); }} />

      {correcting && <CorrectResultModal key={correcting.id} match={correcting} onClose={() => setCorrecting(null)}
        onDone={() => { void board.refresh(); void matchesPoll.refresh(); }} />}

      <Modal open={Boolean(moveRef)} onClose={() => setMoveRef(null)} title="Trọng tài đang phụ trách sân khác">
        {moveRef && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              <strong>{moveRef.name}</strong> đang phụ trách sân {cn(moveRef.from)}. Mỗi trọng tài chỉ phụ trách một sân — chuyển sang sân {cn(moveRef.court)}?
              Trận đang đánh ở sân {cn(moveRef.from)} vẫn do người đó chấm tới hết trận.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setMoveRef(null)}>Huỷ</Button>
              <Button variant="primary" disabled={savingCourt !== null} onClick={() => { const m = moveRef; setMoveRef(null); void setCourtReferee(m.court, m.refereeUserId, true); }}>
                Chuyển sang sân {cn(moveRef.court)}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(early)} onClose={() => setEarly(null)} title="Giải chưa khai mạc">
        {early && (
          <>
            <p className="text-sm text-slate-600">
              Giải khai mạc lúc <strong className="tabular">{fmtTime(t.starts_at)}</strong>. Vẫn gọi <strong>{early.m.a?.name} – {early.m.b?.name}</strong> vào sân {cn(early.court)} ngay bây giờ?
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

      <Modal open={Boolean(uncalling)} onClose={() => setUncalling(null)}
        title={uncalling?.m.status === "live" ? "Huỷ gọi trận đang đánh?" : "Rút trận đã có điểm?"}>
        {uncalling && (
          <>
            <p className="text-sm text-slate-600">
              {uncalling.m.status === "live" ? (
                <>Trận <strong>{uncalling.m.a?.name} – {uncalling.m.b?.name}</strong> đã bắt đầu nhưng tỉ số còn 0-0. Huỷ gọi thì trận trở về hàng chờ, sân {cn(uncalling.court)} trống; trọng tài phải bắt đầu lại (chọn giao cầu lại) khi gọi lần sau.</>
              ) : (
                <>Trận <strong>{uncalling.m.a?.name} – {uncalling.m.b?.name}</strong> đã có điểm ({scoreLine(uncalling.m)}). Rút về hàng chờ thì sân {cn(uncalling.court)} trống, điểm vẫn giữ.</>
              )}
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

/**
 * Link khung tỉ số OBS của sân (trang công khai `/t/<slug>/obs/<sân>`, tự theo trận đang ở sân):
 * chép để dán vào OBS › Sources › Browser, hoặc mở thử ở tab mới.
 */
function ObsLink({ slug, court }: { slug: string; court: number }) {
  const cn = useCourtName();
  const path = `/t/${encodeURIComponent(slug)}/obs/${court}`;
  const [copied, setCopied] = useState(false);
  // Hộp thoại sân chỉ hiện sau khi bấm (chỉ render ở trình duyệt) nên đọc origin trực tiếp được.
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  useEffect(() => {
    if (!copied) return;
    const i = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(i);
  }, [copied]);
  const url = `${origin}${path}`;
  const copy = () => { void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => {}); };
  return (
    <section aria-label={`Khung tỉ số livestream sân ${cn(court)}`} className="rounded-xl border border-slate-200 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-600"><Video className="h-4 w-4 text-primary" aria-hidden />Khung tỉ số livestream (OBS)</p>
      <div className="flex flex-wrap gap-2">
        <label className="min-w-0 flex-1 basis-48">
          <span className="sr-only">Link khung OBS sân {cn(court)}</span>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${textInputClass} min-h-11 text-xs tabular-nums sm:text-xs`} />
        </label>
        <Button variant="outline" className="px-3" onClick={copy} aria-label={`Chép link khung OBS sân ${cn(court)}`}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}<span aria-live="polite">{copied ? "Đã chép" : "Sao chép"}</span>
        </Button>
        <a href={path} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-on-primary hover:bg-primary-hover">Mở khung</a>
      </div>
      <p className="mt-2 text-xs text-slate-500">OBS › Sources › Browser › dán link · 1920×1080 · nền trong suốt. Khung tự chuyển sang trận mới khi sân {cn(court)} gọi trận khác.</p>
    </section>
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

/** Nội dung gọn trong 1 ô lưới (trên sân hoặc khung giờ): mã ở trên, tên cặp đấu ở dưới, huy hiệu trạng thái giống trang Trận đấu. */
function CompactCell({ m, tone, statusLabel, extra = 0 }: { m: Match; tone: Tone; statusLabel: string; extra?: number }) {
  return (
    <>
      <span className="tabular block w-full truncate text-xs text-slate-500">
        {m.category.code} · {pair(m)}
        {extra > 0 && <span className="ml-1.5 text-slate-400">+{extra} trận</span>}
      </span>
      <span title={pairNames(m)} className={`mt-0.5 block w-full truncate text-sm ${tone === "done" ? "text-slate-400" : "text-slate-900"}`}>
        {shortTeamName(m.a)} <span className="text-slate-400">vs</span> {shortTeamName(m.b)}
      </span>
      <span className="mt-1.5 inline-flex items-center gap-1.5">
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[tone].badge}`}>
          {tone === "live" && <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />}
          {statusLabel}
        </span>
      </span>
    </>
  );
}

/** Ô hàng "Trên sân": trận đang ở sân hoặc "Trống" + gợi ý trận kế tiếp. */
/** Bên trọng tài báo chưa vào sân. */
const noShowWho = (m: Match) => (m.noShow?.side === "both" ? "Cả hai bên" : m.noShow ? shortTeamName(m[m.noShow.side]) : "");

function NowCell({ c, sug, now, onOpen }: { c: CourtRow; sug: Match | undefined; now: number; onOpen: () => void }) {
  const cn = useCourtName();
  const m = c.current;
  const last = m?.games[m.games.length - 1];
  const tone: Tone | null = !m ? null : m.status === "live" ? "live" : "called";
  const statusLabel = m ? `${m.status === "live" ? `${last ? `${last[0]}-${last[1]}` : "Đang đánh"}` : "Đã gọi"} · ${since(m.courtSince, now)}` : "";
  return (
    <button type="button" onClick={onOpen}
      aria-label={`Sân ${cn(c.court)} hiện tại: ${m ? `${m.category.code} ${pair(m)} (${pairNames(m)}), ${m.status === "live" ? "đang đánh" : "đã gọi"}${m.noShow && m.status !== "live" ? `, trọng tài báo ${noShowWho(m)} chưa vào sân` : ""}` : `trống${sug ? `, gợi ý ${pair(sug)} (${pairNames(sug)})` : ""}`}`}
      className="flex min-h-18 w-full min-w-0 cursor-pointer flex-col justify-start rounded-none! px-4 py-3 text-left transition-colors hover:bg-surface-2/70">
      {m && tone ? (
        <>
          <CompactCell m={m} tone={tone} statusLabel={statusLabel} />
          {m.noShow && m.status !== "live" && (
            <span className={`mt-1 inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold text-white ${(noShowMinutes(m, now) ?? 0) >= NO_SHOW_WARN_MINUTES ? "ring-2 ring-warn" : ""}`}>
              {noShowWho(m)} chưa vào sân · +{since(m.courtSince, now)}{(noShowMinutes(m, now) ?? 0) >= NO_SHOW_WARN_MINUTES && ` · vắng ${noShowMinutes(m, now)}′, xử W.O.?`}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="tabular flex w-full min-w-0 items-center gap-1.5 truncate text-xs text-slate-500">
            {sug ? (
              <>
                <Sparkles className="h-3 w-3 shrink-0 text-primary" aria-hidden />
                <span className="truncate">Gợi ý · {sug.category.code} · {pair(sug)}</span>
              </>
            ) : "Sân sẵn sàng"}
          </span>
          <span title={sug ? pairNames(sug) : undefined} className="mt-0.5 block w-full truncate text-sm text-slate-900">
            {sug ? <>{shortTeamName(sug.a)} <span className="text-slate-400">vs</span> {shortTeamName(sug.b)}</> : <span className="text-slate-400">—</span>}
          </span>
          <span className="mt-1.5 inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
            Trống
          </span>
        </>
      )}
    </button>
  );
}

/**
 * Người sẽ chấm khi gọi trận `m` vào sân có trọng tài sân `courtRef` — đúng thứ tự máy chủ chốt lúc gọi:
 * "Chưa có trọng tài" → không ai (chỉ BTC); gán riêng → người đó; không thì trọng tài sân.
 */
function refereeLine(m: Match, courtRef: { id: string; name: string } | null): { text: string; missing: boolean } {
  if (m.noReferee) return { text: "Chưa có trọng tài (chỉ BTC chấm)", missing: true };
  if (m.referee) return { text: `TT trận: ${m.referee.name}`, missing: false };
  if (courtRef) return { text: `TT: theo sân (${courtRef.name})`, missing: false };
  return { text: "Chưa chọn trọng tài — gọi vào sân này thì chỉ BTC chấm", missing: true };
}

/** Ô chọn trọng tài trận (trống = theo trọng tài sân). */
function MatchRefSelect({ m, courtRef, staff, saving, onAssign, notes }: {
  m: Match; courtRef: { id: string; name: string } | null | undefined; staff: Staff[]; saving: boolean;
  onAssign: (m: Match, refereeUserId: string) => Promise<void>;
  notes?: ReadonlyMap<string, RefNote>;
}) {
  return (
    <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-slate-600">
      <span className="shrink-0 text-slate-500">TT trận{courtRef ? (followsCourtRef(m, courtRef.id) ? " (theo sân)" : " (gán riêng)") : ""}:</span>
      <select value={matchRefValue(m, courtRef?.id ?? null)} disabled={saving} aria-busy={saving}
        aria-label={`Trọng tài trận ${m.a?.name ?? "?"} gặp ${m.b?.name ?? "?"}`}
        onChange={(e) => void onAssign(m, e.target.value)}
        className={`${textInputClass} min-h-11 cursor-pointer py-1.5 text-xs sm:text-xs`}>
        <MatchRefBaseOptions courtLabel={courtRef ? `TT sân (${courtRef.name})` : null} />
        <RefereeOptions staff={staff} notes={notes} disableBusy />
      </select>
    </label>
  );
}

/** Một trận trong bảng thao tác: trạng thái, lý do chưa gọi được, Gọi vào sân / dời / trọng tài trận; trận đã xong → biên bản / sửa kết quả. */
function SheetRow({ m, q, suggested = false, withRef = false, court, courtBusy, busy, staff, savingMatch, proj, courtRef, onCall, onMove, onCorrect, onAssignRef, onOpenCourt }: {
  m: Match; q: QueueItem | undefined; suggested?: boolean;
  /** Hiện ô chọn trọng tài trận (trận của ô); hàng trận chờ bỏ đi cho gọn. */
  withRef?: boolean; court: number; courtBusy: boolean; busy: boolean; staff: Staff[];
  savingMatch: string | null; proj: Map<string, Projection>; courtRef: { id: string; name: string } | null;
  onCall: (m: Match, court: number) => void; onMove: (m: Match) => void; onCorrect: (m: Match) => void;
  onAssignRef: (m: Match, refereeUserId: string) => Promise<void>; onOpenCourt: (court: number) => void;
}) {
  const cn = useCourtName();
  const st = statusOf(m, proj.get(m.id), court);
  const waiting = isWaiting(m);
  const blocked = Boolean(q?.busyWith.length);
  const planned = m.plannedCourt ?? m.court;
  const actions = waiting && q && (
    <div className="flex shrink-0 items-center gap-1.5">
      <Button variant="primary" className="min-h-11 px-3 text-xs sm:px-3" disabled={busy || courtBusy || blocked} onClick={() => onCall(m, court)}
        aria-label={`Gọi ${m.a?.name ?? "?"} gặp ${m.b?.name ?? "?"} vào sân ${cn(court)}`}>
        <Megaphone className="h-4 w-4" aria-hidden />Gọi
      </Button>
      <Button variant="ghost" className="min-h-11 px-2.5 sm:px-2.5" disabled={busy} onClick={() => onMove(m)} aria-label={`Dời trận ${m.a?.name} gặp ${m.b?.name}`}>
        <Clock className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
  return (
    <li className="px-3 py-2.5 text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
            {m.scheduledAt && <span className="tabular font-semibold text-slate-700">{timeOf(m.scheduledAt)}{planned ? ` · ${courtShort(cn(planned))}` : ""}</span>}
            <span>{matchTitle(m)}</span>
            {suggested && <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 font-bold text-primary"><Sparkles className="h-3 w-3" aria-hidden />Gợi ý</span>}
            <span className={`ml-auto inline-flex items-center gap-1 font-semibold ${TONE[st.tone].text}`}><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${TONE[st.tone].dot}`} />{st.label}</span>
          </div>
          <p className="mt-0.5 text-slate-900">
            {teamCode(m.a) && <span className="tabular mr-1.5 text-xs font-medium text-slate-500">{teamCode(m.a)}</span>}{m.a?.name ?? "Chưa rõ"} <span className="text-slate-400">vs</span>{" "}
            {teamCode(m.b) && <span className="tabular mr-1.5 text-xs font-medium text-slate-500">{teamCode(m.b)}</span>}{m.b?.name ?? "Chưa rõ"}
          </p>
          {(q?.busyWith.length || q?.restingMinutes) ? (
            <p className="mt-1 flex flex-wrap gap-1">
              {q.busyWith.map((x) => (
                <span key={x.name} className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">{x.name} đang ở sân {cn(x.court)}</span>
              ))}
              {q.restingMinutes > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"><Coffee className="h-3 w-3" aria-hidden />Nghỉ thêm ~{q.restingMinutes}′</span>
              )}
            </p>
          ) : null}
          {isDone(m) && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {m.games.length > 0 && <span className="tabular font-bold text-slate-600">{scoreLine(m)}</span>}
              <Link href={`/bien-ban/${m.id}`} className="inline-flex min-h-11 items-center gap-1 font-semibold text-slate-600 underline decoration-slate-400/60 underline-offset-2 hover:text-primary">
                <FileText className="h-3.5 w-3.5" aria-hidden />Biên bản
              </Link>
              {m.a && m.b && (
                <button type="button" onClick={() => onCorrect(m)} className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-semibold text-primary">
                  <Pencil className="h-3.5 w-3.5" aria-hidden />Sửa kết quả
                </button>
              )}
            </div>
          )}
          {waiting && !q && <p className="mt-1 text-xs text-slate-500">Chưa đủ 2 đội — chưa gọi được.</p>}
          {waiting && q && !withRef && (() => {
            // Hàng trận chờ không có ô chọn (cho gọn) nhưng vẫn phải thấy ai sẽ chấm: trọng tài gán riêng được giữ khi gọi.
            const r = refereeLine(m, courtRef);
            return (
              <p className={`mt-1 flex items-center gap-1 text-xs ${r.missing ? "text-amber-800" : "text-slate-600"}`}>
                <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />{r.text}
              </p>
            );
          })()}
          {isOnCourt(m) && m.court !== null && m.court !== court && (
            <Button variant="ghost" className="mt-1 min-h-11 px-2 text-xs" onClick={() => onOpenCourt(m.court!)}>Mở sân {matchCourt(m)}</Button>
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
