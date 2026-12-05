"use client";

import { useEffect, useMemo, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { CalendarDays, CalendarPlus, Coffee, Hourglass, ListChecks, Pencil, Plus, Search, Trash2, TriangleAlert, Undo2, X } from "lucide-react";
import { api, isoToVnLocal, vnLocalToIso } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { useLive } from "../../../../lib/useLive";
import { useMatchPatches } from "../../../../lib/useMatchPatches";
import { makeMatcher, shortTeamName as brief } from "../../../../lib/playerSearch";
import { LATE_MINUTES, isOnCourt, projectSchedule, type Projection } from "../../../../lib/projection";
import type { Match, ScheduleSlot, Side, Tournament } from "../../../../lib/types";
import { courtName, isDone, matchCourt } from "../../../../lib/match";
import { Button, Card, EmptyState, Field, Modal, Select, textInputClass } from "../../../../components/ui";
import { useAdmin } from "../AdminContext";
import { CourtFocusBar, focusCourts, useCourtFocus } from "../CourtFocus";

const MIN = 60_000;
const dayOf = (iso: string) => isoToVnLocal(iso).slice(0, 10);
const timeOf = (iso: string) => isoToVnLocal(iso).slice(11, 16);
const hhmm = (ms: number) => timeOf(new Date(ms).toISOString());
const fmtDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const endOf = (s: ScheduleSlot) => new Date(s.startsAt).getTime() + s.minutes * MIN;
const short = (s: Side | null) => s?.code ?? s?.name ?? "Chưa rõ";
const where = (m: Match) => (m.stage === "group" ? `Bảng ${m.groupName} · ${m.roundLabel}` : m.roundLabel);
const cellCourt = (m: Match) => m.plannedCourt ?? m.court;
const isWaiting = (m: Match) => (m.status === "pending" || m.status === "scheduled") && !m.calledAt;
const peopleOf = (m: Match) => [m.a, m.b].flatMap((s) => s?.players?.map((p) => p.name) ?? (s ? [s.name] : []));
const searchText = (m: Match) => `${m.category.code} ${m.a?.code ?? ""} ${m.b?.code ?? ""} ${m.a?.name ?? ""} ${m.b?.name ?? ""} ${where(m)}`;

type SlotForm = { time: string; minutes: string; kind: "play" | "break"; label: string };
type AddForm = { count: string; minutes: string; kind: "play" | "break"; label: string; startAt: string };

/**
 * Lưới lịch sân giống bảng Excel: hàng = khung giờ, cột = sân. BTC tự đặt từng trận vào ô (kéo thả hoặc chọn rồi bấm ô).
 * Sửa giờ / độ dài một khung → các khung sau trong ngày dời theo (máy chủ làm trong một giao dịch).
 * Mỗi ô hiện giờ dự kiến theo diễn biến thực tế (lib/projection) khi lệch kế hoạch.
 */
export function ScheduleGrid() {
  const { t, version, busy, act } = useAdmin();
  // Trực tiếp qua SSE (máy BTC khác xếp lịch, gọi trận, có kết quả); poll chỉ dự phòng.
  const { tick, matchEvent, live } = useLive(t.id);
  const slotsPoll = usePoll((s) => api<ScheduleSlot[]>(`/tournaments/${t.id}/slots`, { signal: s }), [t.id, version, tick], 60_000);
  const matchesPoll = usePoll((s) => api<Match[]>(`/tournaments/${t.id}/matches`, { signal: s }), [t.id, version, tick], live ? 60_000 : 20_000);
  const patch = useMatchPatches(matchEvent);
  const slots = useMemo(() => slotsPoll.data ?? [], [slotsPoll.data]);
  const matches = useMemo(() => (matchesPoll.data ?? []).filter((m) => m.status !== "cancelled" && m.status !== "bye").map(patch), [matchesPoll.data, patch]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(i); }, []);
  const proj = useMemo(() => projectSchedule(matches, now, t.slot_minutes), [matches, now, t.slot_minutes]);

  const days = useMemo(() => [...new Set(slots.map((s) => dayOf(s.startsAt)))].sort(), [slots]);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : days[0] ?? null;
  const daySlots = useMemo(() => slots.filter((s) => dayOf(s.startsAt) === day), [slots, day]);

  const [catId, setCatId] = useState("");
  const [query, setQuery] = useState("");
  const matcher = makeMatcher(query);
  const inFilter = (m: Match) => (!catId || m.category.id === catId) && (!matcher || matcher.test(searchText(m)));

  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useCourtFocus();
  /** Chọn nhiều trận (gỡ khỏi lịch / rút về hàng chờ cả lô). */
  const [multi, setMulti] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkAsk, setBulkAsk] = useState<null | "unplace" | "uncall">(null);
  const [picker, setPicker] = useState<{ slot: ScheduleSlot; court: number } | null>(null);
  const cn = (n: number | null | undefined) => courtName(t.court_labels, n);
  // Đổi số hiệu sân (bấm tiêu đề cột): sân 1 của giải có thể là "Sân 5" ở nhà thi đấu.
  const [labelEdit, setLabelEdit] = useState<{ court: number; value: string } | null>(null);
  const saveLabel = async (e: FormEvent) => {
    e.preventDefault();
    if (!labelEdit) return;
    const courtLabels = Array.from({ length: t.courts }, (_, i) => t.court_labels?.[i] ?? "");
    courtLabels[labelEdit.court - 1] = labelEdit.value.trim();
    const ok = await act(() => api<Tournament>(`/tournaments/${t.id}`, { method: "PATCH", body: { courtLabels } }),
      `Đã đổi số hiệu sân ${labelEdit.court} thành "${labelEdit.value.trim() || labelEdit.court}"`);
    if (ok) setLabelEdit(null);
  };
  const [edit, setEdit] = useState<{ slot: ScheduleSlot; form: SlotForm } | null>(null);
  const [adding, setAdding] = useState<null | "slots" | "day">(null);
  const [addForm, setAddForm] = useState<AddForm>({ count: "4", minutes: String(t.slot_minutes), kind: "play", label: "", startAt: "" });

  const byCell = useMemo(() => {
    const m = new Map<string, Match[]>();
    for (const x of matches) {
      if (!x.slotId) continue;
      const k = `${x.slotId}:${cellCourt(x)}`;
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  }, [matches]);
  const unplaced = matches.filter((m) => !m.slotId && isWaiting(m));
  const placedCount = matches.filter((m) => m.slotId).length;
  const selectedMatch = matches.find((m) => m.id === selected) ?? null;

  /** VĐV đánh ở khung liền trước / liền sau (cùng ngày) → cảnh báo không được nghỉ. */
  const restWarn = useMemo(() => {
    // Khung nghỉ không có trận → hai khung thi đấu cách nhau bởi khung nghỉ không bị tính là liền nhau.
    const people = new Map(daySlots.map((s) => [s.id, new Set(matches.filter((m) => m.slotId === s.id).flatMap(peopleOf))]));
    const out = new Map<string, string[]>();
    daySlots.forEach((s, i) => {
      const near = [daySlots[i - 1], daySlots[i + 1]].filter((x): x is ScheduleSlot => Boolean(x));
      for (const m of matches.filter((x) => x.slotId === s.id)) {
        const tired = peopleOf(m).filter((p) => near.some((n) => people.get(n.id)?.has(p)));
        if (tired.length) out.set(m.id, tired);
      }
    });
    return out;
  }, [daySlots, matches]);

  /** Khung đầu tiên (trong ngày đang xem) có trận chờ trễ → gợi ý "Dời lịch theo thực tế". */
  const worstDelay = (s: ScheduleSlot) => Math.max(0, ...matches.filter((m) => m.slotId === s.id && isWaiting(m)).map((m) => proj.get(m.id)?.delay ?? 0));
  const lateSlot = daySlots.find((s) => s.kind === "play" && worstDelay(s) >= LATE_MINUTES);
  const lateFrom = lateSlot ? { slot: lateSlot, minutes: Math.ceil(worstDelay(lateSlot) / 5) * 5 } : null;

  const place = (m: Match, slot: ScheduleSlot | null, court?: number) => act(
    () => api<Match>(`/matches/${m.id}/placement`, { method: "PUT", body: slot ? { slotId: slot.id, court } : { slotId: null } }),
    slot ? `Đã xếp ${short(m.a)} – ${short(m.b)} vào sân ${cn(court)} lúc ${timeOf(slot.startsAt)}` : `Đã gỡ ${short(m.a)} – ${short(m.b)} khỏi lưới`,
  ).then((ok) => { if (ok) { setSelected(null); setPicker(null); } return ok; });

  /** Trận đã gọi mà chưa đánh — rút về hàng chờ được. */
  // Đã gọi mà chưa có điểm — kể cả trận đã bấm Bắt đầu còn 0-0 (rút về thì trọng tài chọn giao cầu lại).
  const isCalledWaiting = (m: Match) => Boolean(m.calledAt) && (m.status !== "live" || !m.games.some((g) => g[0] + g[1] > 0));
  const togglePick = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickedMatches = matches.filter((m) => picked.has(m.id));
  const bulkTargets = (action: "unplace" | "uncall") => pickedMatches.filter(action === "unplace" ? isWaiting : isCalledWaiting);
  const runBulk = (action: "unplace" | "uncall") => {
    const list = bulkTargets(action);
    return act(
      () => api(`/tournaments/${t.id}/matches/bulk`, { method: "POST", body: { action, matchIds: list.map((m) => m.id) } }),
      action === "unplace" ? `Đã gỡ ${list.length} trận khỏi lịch` : `Đã rút ${list.length} trận về hàng chờ`,
    ).then((ok) => { setBulkAsk(null); if (ok) setPicked(new Set()); return ok; });
  };

  const onDrop = (e: DragEvent, slot: ScheduleSlot, court: number) => {
    e.preventDefault();
    const m = matches.find((x) => x.id === e.dataTransfer.getData("text/plain"));
    if (m && isWaiting(m)) void place(m, slot, court);
  };

  async function saveSlot(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const { slot, form } = edit;
    const body: Record<string, unknown> = { minutes: Number(form.minutes), kind: form.kind, label: form.label.trim() || null };
    if (form.time !== timeOf(slot.startsAt)) body.startAt = vnLocalToIso(`${dayOf(slot.startsAt)}T${form.time}`);
    const ok = await act(() => api<ScheduleSlot[]>(`/slots/${slot.id}`, { method: "PATCH", body }), "Đã lưu khung giờ — các khung sau trong ngày dời theo");
    if (ok) setEdit(null);
  }
  async function insertAfter(slot: ScheduleSlot) {
    const ok = await act(() => api<ScheduleSlot[]>(`/tournaments/${t.id}/slots`, {
      method: "POST", body: { afterSlotId: slot.id, count: 1, minutes: slot.minutes, kind: "play" },
    }), `Đã chèn 1 khung sau ${timeOf(slot.startsAt)} — các khung sau lùi xuống`);
    if (ok) setEdit(null);
  }
  async function removeSlot(slot: ScheduleSlot) {
    const ok = await act(() => api<ScheduleSlot[]>(`/slots/${slot.id}`, { method: "DELETE" }), `Đã xoá khung ${timeOf(slot.startsAt)} — các khung sau kéo lên`);
    if (ok) setEdit(null);
  }
  async function addSlots(e: FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = { count: Number(addForm.count), minutes: Number(addForm.minutes), kind: addForm.kind };
    if (addForm.kind === "break" && addForm.label.trim()) body.label = addForm.label.trim();
    if (adding === "day" || !slots.length) body.startAt = vnLocalToIso(addForm.startAt || isoToVnLocal(t.starts_at));
    else if (daySlots.length) body.afterSlotId = daySlots[daySlots.length - 1]!.id;
    const ok = await act(() => api<ScheduleSlot[]>(`/tournaments/${t.id}/slots`, { method: "POST", body }), (r) => `Lưới có ${r.length} khung giờ`);
    if (ok) {
      if (body.startAt) setPickedDay(dayOf(String(body.startAt)));
      setAdding(null);
    }
  }
  const shiftLate = (s: ScheduleSlot, minutes: number) => act(
    () => api<ScheduleSlot[]>(`/slots/${s.id}`, { method: "PATCH", body: { startAt: new Date(new Date(s.startsAt).getTime() + minutes * MIN).toISOString() } }),
    `Đã dời các khung từ ${timeOf(s.startsAt)} thêm ${minutes} phút`,
  );

  const chip = (m: Match) => {
    const p = proj.get(m.id);
    const waiting = isWaiting(m);
    const dim = !inFilter(m);
    const tired = restWarn.get(m.id);
    return (
      <div key={m.id} draggable={waiting}
        onDragStart={(e) => { e.dataTransfer.setData("text/plain", m.id); e.dataTransfer.effectAllowed = "move"; }}
        className={`rounded-lg border px-2 py-1.5 text-left text-xs ${m.id === selected || picked.has(m.id) ? "border-primary ring-2 ring-primary/40" : "border-slate-200"}
          ${isDone(m) ? "bg-slate-50 opacity-60" : m.status === "live" ? "bg-red-50" : m.calledAt ? "bg-amber-50" : "bg-surface"}
          ${dim ? "opacity-35" : ""} ${waiting ? "cursor-grab" : ""}`}>
        <button type="button" disabled={multi ? !(waiting || isCalledWaiting(m)) : !waiting}
          onClick={() => (multi ? togglePick(m.id) : setSelected(m.id === selected ? null : m.id))}
          aria-pressed={multi ? picked.has(m.id) : m.id === selected} aria-label={`${waiting || multi ? "Chọn" : "Trận"} ${short(m.a)} – ${short(m.b)}`}
          className="block min-h-11 w-full cursor-pointer text-left disabled:cursor-default">
          <span className="flex items-center gap-1.5">
            <span className="font-mono text-[13px] font-bold text-slate-900">{short(m.a)} – {short(m.b)}</span>
            {tired && <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-label={`${tired.join(", ")} đánh 2 khung liền nhau`} />}
          </span>
          <span className="block truncate text-slate-500" title={`${m.a?.name ?? "Chưa rõ"} vs ${m.b?.name ?? "Chưa rõ"}`}>
            {m.a?.code || m.b?.code ? `${brief(m.a)} vs ${brief(m.b)}` : `${m.category.code} · ${where(m)}`}
          </span>
        </button>
        <StatusPill m={m} p={p} />
      </div>
    );
  };

  if (!slotsPoll.data && !slotsPoll.error) return <Card><p className="p-6 text-sm text-slate-500">Đang tải lưới lịch sân…</p></Card>;

  const addModal = (
    <Modal open={adding !== null} onClose={() => setAdding(null)} title={adding === "day" || !slots.length ? "Thêm ngày thi đấu" : `Thêm khung vào ngày ${day ? fmtDay(day) : ""}`}>
      <form onSubmit={addSlots} className="grid gap-4 sm:grid-cols-2">
        {(adding === "day" || !slots.length) && (
          <Field label="Bắt đầu lúc" type="datetime-local" required className="sm:col-span-2" value={addForm.startAt || isoToVnLocal(t.starts_at)}
            onChange={(e) => setAddForm({ ...addForm, startAt: e.target.value })} />
        )}
        <Select label="Loại khung" value={addForm.kind} onChange={(e) => setAddForm({ ...addForm, kind: e.target.value as "play" | "break", count: e.target.value === "break" ? "1" : addForm.count })}>
          <option value="play">Thi đấu</option>
          <option value="break">Nghỉ (khai mạc, nghỉ trưa…)</option>
        </Select>
        {addForm.kind === "break"
          ? <Field label="Nhãn" maxLength={60} placeholder="Nghỉ trưa" value={addForm.label} onChange={(e) => setAddForm({ ...addForm, label: e.target.value })} />
          : <Field label="Số khung" type="number" inputMode="numeric" min={1} max={60} required value={addForm.count} onChange={(e) => setAddForm({ ...addForm, count: e.target.value })} />}
        <Field label="Phút mỗi khung" type="number" inputMode="numeric" min={5} max={240} required value={addForm.minutes}
          onChange={(e) => setAddForm({ ...addForm, minutes: e.target.value })} hint="15′ vòng bảng, 20–40′ cho bán kết / chung kết" />
        <div className="flex items-end sm:col-span-2">
          <Button type="submit" variant="primary" disabled={busy}><Plus className="h-4 w-4" aria-hidden />Thêm</Button>
        </div>
      </form>
    </Modal>
  );

  if (!slots.length) {
    return (
      <Card>
        <EmptyState icon={<CalendarDays className="h-6 w-6" aria-hidden />} title="Chưa có khung giờ nào"
          desc={`Tạo các khung giờ từ giờ khai mạc (vd 16 khung × 15 phút), rồi xếp từng trận vào ô. Có ${matches.length} trận chờ xếp.`}
          action={<Button variant="primary" onClick={() => setAdding("slots")}><CalendarPlus className="h-4 w-4" aria-hidden />Tạo khung giờ</Button>} />
        {addModal}
      </Card>
    );
  }

  const allCourts = Array.from({ length: t.courts }, (_, i) => i + 1);
  const courts = focusCourts(allCourts, (c) => c, focus);
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Ngày thi đấu">
            {days.map((d, i) => (
              <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => setPickedDay(d)}
                className={`atlas-choice min-h-11 cursor-pointer rounded-full px-4 text-sm font-bold ${d === day ? "" : "border border-slate-200 bg-surface text-slate-700 hover:border-slate-400"}`}>
                Ngày {i + 1} · {fmtDay(d)}
              </button>
            ))}
            <Button variant="ghost" onClick={() => { setAddForm({ ...addForm, kind: "play", startAt: "" }); setAdding("day"); }}><Plus className="h-4 w-4" aria-hidden />Thêm ngày</Button>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant={multi ? "primary" : "ghost"} aria-pressed={multi} onClick={() => { setMulti(!multi); setPicked(new Set()); setSelected(null); }}>
              <ListChecks className="h-4 w-4" aria-hidden />{multi ? "Xong chọn nhiều" : "Chọn nhiều"}
            </Button>
            <Button variant="black" onClick={() => setAdding("slots")}><CalendarPlus className="h-4 w-4" aria-hidden />Thêm khung</Button>
          </div>
          <p className="basis-full text-xs text-slate-500">Chọn ngày, kéo trận từ cột Chưa xếp vào ô giờ × sân; bấm giờ ở cột trái để sửa / chèn / xoá khung.</p>
        </div>
        <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-end sm:p-5">
          <Select label="Nội dung" value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">Tất cả nội dung</option>
            {t.categories.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </Select>
          <label className="flex flex-col gap-2 text-sm">
            <span className="font-bold text-slate-600">Tìm trận</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Mã đội (MS-A1), tên VĐV, bảng…" className={`${textInputClass} pl-9 sm:pl-9`} />
            </span>
          </label>
          <p className="text-sm text-slate-500 sm:pb-3"><strong className="text-slate-800">{placedCount}</strong>/{matches.length} trận đã xếp</p>
        </div>
      </Card>

      {lateFrom && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Hourglass className="h-5 w-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-[1_1_12rem]">Lịch sân đang trễ khoảng <strong>{lateFrom.minutes} phút</strong> từ khung {timeOf(lateFrom.slot.startsAt)}. Màn chiếu đã tự hiện giờ dự kiến; dời lịch nếu muốn báo giờ mới cho VĐV.</span>
          <Button variant="black" disabled={busy} onClick={() => void shiftLate(lateFrom.slot, lateFrom.minutes)}>Dời các khung từ {timeOf(lateFrom.slot.startsAt)} thêm {lateFrom.minutes}′</Button>
        </div>
      )}

      {selectedMatch && (
        <div className="sticky top-[calc(var(--atlas-nav-height)+0.5rem)] z-20 flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-surface px-4 py-3 text-sm shadow-lg">
          <span className="min-w-0 flex-[1_1_12rem]">Đang chọn <strong className="font-mono">{short(selectedMatch.a)} – {short(selectedMatch.b)}</strong> ({selectedMatch.category.code} · {where(selectedMatch)}). Bấm một ô để đặt vào; ô đã có trận chờ thì hai trận đổi chỗ.</span>
          {selectedMatch.slotId && <Button variant="ghost" disabled={busy} onClick={() => void place(selectedMatch, null)}><Undo2 className="h-4 w-4" aria-hidden />Gỡ khỏi lưới</Button>}
          <Button variant="ghost" onClick={() => setSelected(null)}><X className="h-4 w-4" aria-hidden />Bỏ chọn</Button>
        </div>
      )}

      <Card>
        <div className="p-4">
          <h2 className="text-sm font-bold text-slate-800">Chưa xếp · {unplaced.filter(inFilter).length}{matcher || catId ? ` / ${unplaced.length}` : ""}</h2>
          <p className="mb-3 text-xs text-slate-500">Kéo vào ô, hoặc bấm chọn rồi bấm ô.</p>
          <UnplacedList matches={unplaced.filter(inFilter)} selected={selected} onPick={(m) => setSelected(m.id === selected ? null : m.id)} draggable compact />
        </div>
      </Card>

      <CourtFocusBar courts={allCourts} labels={t.court_labels} focus={focus} onFocus={setFocus} />
      <Card>
          <div className="max-h-[75dvh] overflow-auto overscroll-x-contain">
            <table className="w-full border-separate border-spacing-0 text-sm" style={{ minWidth: `${6 + courts.length * 11}rem` }}>
              <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="sticky left-0 z-20 w-24 sm:w-32 border-b border-r border-slate-200 bg-slate-50 px-2.5 sm:px-3 py-2 text-left">Khung giờ</th>
                  {courts.map((c) => (
                    <th key={c} scope="col" className="border-b border-r border-slate-200 px-1.5 py-0.5 text-left last:border-r-0">
                      <button type="button" onClick={() => setLabelEdit({ court: c, value: t.court_labels?.[c - 1] ?? "" })}
                        aria-label={`Sân ${cn(c)} — đổi số hiệu sân`} title="Đổi số hiệu sân"
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 uppercase hover:bg-slate-100 hover:text-slate-700">
                        Sân {cn(c)}<Pencil className="h-3 w-3 opacity-60" aria-hidden />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {daySlots.map((s) => (
                  <tr key={s.id}>
                    <th scope="row" className={`sticky left-0 z-10 border-b border-r border-slate-200 px-3 py-2 text-left align-top ${s.kind === "break" ? "bg-slate-100" : "bg-slate-50"}`}>
                      <button type="button" onClick={() => setEdit({ slot: s, form: { time: timeOf(s.startsAt), minutes: String(s.minutes), kind: s.kind, label: s.label ?? "" } })}
                        aria-label={`Sửa khung ${timeOf(s.startsAt)}`} className="group flex w-full cursor-pointer flex-col items-start rounded-md text-left">
                        <span className="flex items-center gap-1.5 font-mono text-base font-bold text-slate-900">{timeOf(s.startsAt)}
                          <Pencil className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-700" aria-hidden /></span>
                        <span className="font-mono text-xs font-normal text-slate-500">→ {hhmm(endOf(s))} · {s.minutes}′</span>
                      </button>
                    </th>
                    {s.kind === "break" ? (
                      <td colSpan={courts.length} className="border-b border-slate-200 bg-[repeating-linear-gradient(135deg,#f1f5f9_0_8px,#ffffff_8px_16px)] px-3 py-2 text-center font-semibold text-slate-500">
                        <span className="inline-flex items-center gap-2"><Coffee className="h-4 w-4" aria-hidden />{s.label ?? "Nghỉ"}</span>
                      </td>
                    ) : courts.map((c) => {
                      const here = byCell.get(`${s.id}:${c}`) ?? [];
                      const target = selectedMatch && !here.some((m) => m.id === selectedMatch.id) && here.every(isWaiting);
                      return (
                        <td key={c} className="min-w-44 border-b border-r border-slate-200 p-1.5 align-top last:border-r-0"
                          onDragOver={(e) => { if (here.every(isWaiting)) e.preventDefault(); }} onDrop={(e) => onDrop(e, s, c)}>
                          <div className="flex flex-col gap-1.5">
                            {here.map(chip)}
                            {target ? (
                              <button type="button" disabled={busy} onClick={() => void place(selectedMatch, s, c)}
                                className="min-h-11 cursor-pointer rounded-lg border-2 border-dashed border-primary/50 text-xs font-bold text-primary hover:bg-primary/5">
                                {here.length ? "Đổi chỗ vào đây" : "Đặt vào đây"}
                              </button>
                            ) : !here.length && (
                              <button type="button" onClick={() => setPicker({ slot: s, court: c })} aria-label={`Xếp trận vào sân ${cn(c)} lúc ${timeOf(s.startsAt)}`}
                                className="min-h-11 cursor-pointer rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 hover:border-slate-400 hover:text-slate-600">
                                + Xếp trận
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      </Card>

      {multi && (
        <div role="toolbar" aria-label="Thao tác với trận đã chọn"
          className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+4.5rem)] z-30 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/40 bg-surface px-4 py-3 text-sm shadow-lg md:bottom-4">
          <span className="min-w-0 flex-[1_1_12rem] font-semibold">Đã chọn {picked.size} trận{picked.size ? "" : " — bấm vào trận chờ / đã gọi trên lưới"}</span>
          <Button variant="outline" disabled={busy || !bulkTargets("unplace").length} onClick={() => setBulkAsk("unplace")}>
            <Undo2 className="h-4 w-4" aria-hidden />Gỡ khỏi lịch ({bulkTargets("unplace").length})
          </Button>
          <Button variant="outline" disabled={busy || !bulkTargets("uncall").length} onClick={() => setBulkAsk("uncall")}>
            Rút về hàng chờ ({bulkTargets("uncall").length})
          </Button>
          <Button variant="ghost" disabled={!picked.size} onClick={() => setPicked(new Set())}><X className="h-4 w-4" aria-hidden />Bỏ chọn</Button>
        </div>
      )}

      <Modal open={bulkAsk !== null} onClose={() => setBulkAsk(null)} title={bulkAsk === "unplace" ? "Gỡ các trận khỏi lịch?" : "Rút các trận về hàng chờ?"}>
        {bulkAsk && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">{bulkAsk === "unplace"
              ? "Các trận về cột Chưa xếp; trận, kết quả và trọng tài giữ nguyên."
              : "Các trận rời sân, về hàng chờ ở ô lịch cũ (chỉ trận đã gọi mà chưa có điểm; trận đã bắt đầu còn 0-0 thì trọng tài chọn giao cầu lại khi gọi lần sau)."} Một trận không làm được thì không trận nào bị đổi.</p>
            <ul className="max-h-60 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {bulkTargets(bulkAsk).map((m) => <li key={m.id} className="font-mono text-xs">{short(m.a)} – {short(m.b)} · {m.category.code} · {where(m)}</li>)}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setBulkAsk(null)}>Huỷ</Button>
              <Button variant="primary" disabled={busy} onClick={() => void runBulk(bulkAsk)}>
                {bulkAsk === "unplace" ? `Gỡ ${bulkTargets(bulkAsk).length} trận` : `Rút ${bulkTargets(bulkAsk).length} trận`}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={labelEdit !== null} onClose={() => setLabelEdit(null)} title={labelEdit ? `Số hiệu sân ${labelEdit.court}` : ""}>
        {labelEdit && (
          <form onSubmit={saveLabel} className="space-y-3">
            <Field label="Số hiệu sân" maxLength={10} autoFocus placeholder={String(labelEdit.court)} value={labelEdit.value}
              hint="Tên sân ở nhà thi đấu, vd 5 hoặc VIP. Để trống = dùng số thứ tự. Hiện ở lịch, điều phối sân, màn hình chiếu, OBS, Bàn điểm."
              onChange={(e) => setLabelEdit({ ...labelEdit, value: e.target.value })} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setLabelEdit(null)}>Huỷ</Button>
              <Button type="submit" variant="primary" disabled={busy}>Lưu</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={picker !== null} onClose={() => setPicker(null)} title={picker ? `Sân ${cn(picker.court)} · ${timeOf(picker.slot.startsAt)}` : ""}>
        {picker && (
          <div className="space-y-3">
            <label className="relative block">
              <span className="sr-only">Tìm trận</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Mã đội (MS-A1), tên VĐV, bảng…" className={`${textInputClass} pl-9 sm:pl-9`} />
            </label>
            <UnplacedList matches={unplaced.filter(inFilter)} selected={null} onPick={(m) => void place(m, picker.slot, picker.court)} />
          </div>
        )}
      </Modal>

      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit ? `Khung ${timeOf(edit.slot.startsAt)} · ${fmtDay(dayOf(edit.slot.startsAt))}` : ""}>
        {edit && (
          <form onSubmit={saveSlot} className="grid gap-4 sm:grid-cols-2">
            <Field label="Giờ bắt đầu" type="time" step={300} required value={edit.form.time} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, time: e.target.value } })} />
            <Field label="Số phút" type="number" inputMode="numeric" min={5} max={240} required value={edit.form.minutes}
              onChange={(e) => setEdit({ ...edit, form: { ...edit.form, minutes: e.target.value } })} />
            <Select label="Loại khung" value={edit.form.kind} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, kind: e.target.value as "play" | "break" } })}>
              <option value="play">Thi đấu</option>
              <option value="break">Nghỉ</option>
            </Select>
            <Field label="Nhãn (tuỳ chọn)" maxLength={60} placeholder="Bán kết, Nghỉ trưa…" value={edit.form.label}
              onChange={(e) => setEdit({ ...edit, form: { ...edit.form, label: e.target.value } })} />
            <ShiftHint slot={edit.slot} form={edit.form} later={daySlots.filter((x) => new Date(x.startsAt) > new Date(edit.slot.startsAt)).length} />
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" variant="primary" disabled={busy}>Lưu</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void insertAfter(edit.slot)}><Plus className="h-4 w-4" aria-hidden />Chèn khung sau</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void removeSlot(edit.slot)} className="text-red-700"><Trash2 className="h-4 w-4" aria-hidden />Xoá khung</Button>
            </div>
          </form>
        )}
      </Modal>
      {addModal}
    </div>
  );
}

/** Nhãn trạng thái / giờ dự kiến của một trận trên lưới. */
function StatusPill({ m, p }: { m: Match; p: Projection | undefined }) {
  let body: ReactNode = null;
  if (m.status === "live") body = <span className="text-red-700">Đang đánh{p?.overrun ? ` · quá giờ +${p.overrun}′` : ""}{m.court !== cellCourt(m) ? ` · sân ${matchCourt(m)}` : ""}</span>;
  else if (isOnCourt(m)) body = <span className="text-amber-800">Đã gọi · sân {matchCourt(m)}</span>;
  else if (isDone(m)) body = <span className="text-emerald-700">Đã xong</span>;
  else if (p && p.delay >= LATE_MINUTES) body = <span className="text-amber-800">~{hhmm(p.start)} · trễ {p.delay}′</span>;
  return body ? <span className="mt-1 block text-[11px] font-semibold">{body}</span> : null;
}

/** "Các khung sau dời +N′" — để BTC thấy trước tác động dây chuyền. */
function ShiftHint({ slot, form, later }: { slot: ScheduleSlot; form: SlotForm; later: number }) {
  const toMin = (v: string) => { const [h = NaN, m = NaN] = v.split(":").map(Number); return h * 60 + m; };
  const raw = toMin(form.time) - toMin(timeOf(slot.startsAt));
  const dStart = Number.isFinite(raw) ? raw : 0;
  const dLater = dStart + (Number(form.minutes) || slot.minutes) - slot.minutes;
  if (!later || !dLater) return <p className="text-sm text-slate-500 sm:col-span-2">Các khung sau không đổi.</p>;
  return (
    <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 sm:col-span-2">
      {later} khung sau trong ngày sẽ dời <strong>{dLater > 0 ? "+" : ""}{dLater} phút</strong>, các trận chưa đánh trong đó dời theo.
    </p>
  );
}

/** Danh sách trận chưa xếp (bấm để chọn / đặt; kéo được vào ô). */
function UnplacedList({ matches, selected, onPick, draggable = false, compact = false }: {
  matches: Match[]; selected: string | null; onPick: (m: Match) => void; draggable?: boolean;
  /** Dải thẻ nhiều cột phía trên lưới (thay cho cột dọc). */
  compact?: boolean;
}) {
  if (!matches.length) return <p className="text-sm text-slate-500">Không còn trận nào.</p>;
  return (
    <ul className={compact ? "grid max-h-56 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-1.5 overflow-auto" : "max-h-[60dvh] space-y-1.5 overflow-auto"}>
      {matches.slice(0, 300).map((m) => (
        <li key={m.id} draggable={draggable} onDragStart={(e) => { e.dataTransfer.setData("text/plain", m.id); e.dataTransfer.effectAllowed = "move"; }}>
          <button type="button" onClick={() => onPick(m)} aria-pressed={draggable ? m.id === selected : undefined}
            className={`block w-full cursor-pointer rounded-lg border px-3 py-2 text-left text-sm hover:border-slate-400 ${m.id === selected ? "border-primary ring-2 ring-primary/40" : "border-slate-200"}`}>
            <span className="font-mono font-bold">{short(m.a)} – {short(m.b)}</span>
            <span className="ml-2 text-xs text-slate-500">{m.category.code} · {where(m)}</span>
            {(m.a?.code || m.b?.code) && <span className="block truncate text-xs text-slate-500" title={`${m.a?.name ?? "?"} vs ${m.b?.name ?? "?"}`}>{compact ? `${brief(m.a)} vs ${brief(m.b)}` : `${m.a?.name ?? "?"} vs ${m.b?.name ?? "?"}`}</span>}
            {m.scheduledAt && <span className="block text-xs text-amber-700">Giờ cũ ngoài lưới: {timeOf(m.scheduledAt)} {m.court ? `· sân ${matchCourt(m)}` : ""}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
