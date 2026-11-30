"use client";

import { useMemo, useState } from "react";
import { Check, LayoutGrid, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { api } from "../../../../lib/api";
import { makeMatcher } from "../../../../lib/playerSearch";
import type { Category, Entry } from "../../../../lib/types";
import { Button, Modal, textInputClass } from "../../../../components/ui";
import { useAdmin } from "../AdminContext";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Tên bảng tiếp theo chưa dùng: A, B, … Z, rồi 27, 28… */
function nextName(used: string[]) {
  for (const ch of LETTERS) if (!used.includes(ch)) return ch;
  for (let n = 27; ; n++) if (!used.includes(String(n))) return String(n);
}
const byName = (a: string, b: string) => a.localeCompare(b, "vi", { numeric: true });
/** Chuẩn hoá tên bảng như máy chủ: bỏ tiền tố "Bảng", viết hoa; hợp lệ = 1–4 chữ/số. */
const cleanName = (v: string) => v.replace(/^\s*bảng\s*/i, "").trim().toUpperCase();
const validName = (v: string) => /^[\p{L}0-9]{1,4}$/u.test(v);

type Draft = {
  names: string[];
  /** entryId → tên bảng */
  assign: Record<string, string>;
  /** Thứ tự BTC xếp đội vào bảng → vị trí trong bảng → mã đội (MS-A1, MS-A2…). */
  order: string[];
};

/**
 * Chia bảng TAY: khi BTC đã bốc thăm ở nơi khác (lễ bốc thăm, phần mềm khác) → xếp từng đội vào bảng rồi lưu.
 * Dùng `POST /categories/:id/draw { groups }` (như chia bảng theo file): mọi đội đang thi đấu phải có bảng,
 * mỗi bảng ≥ 2 đội; bảng trống bị bỏ, số bảng của nội dung đổi theo. Đã bốc thăm → lưu = bốc lại (lịch vòng bảng tạo lại).
 * Đội nhận mã theo nội dung "<mã>-<bảng><thứ tự xếp>" (vd MS-A1) để tìm cặp đấu khi xếp sân tay.
 */
export function ManualGroups({ cat, entries }: { cat: Category; entries: Entry[] }) {
  const { busy, act } = useAdmin();
  const active = useMemo(() => entries.filter((e) => !e.disqualified_at), [entries]);
  const initial = (): Draft => {
    const names = [...new Set(active.map((e) => e.group_name).filter((x): x is string => Boolean(x)))].sort(byName);
    while (names.length < cat.group_count) names.push(nextName(names));
    const placed = active.filter((e) => e.group_name)
      .sort((a, b) => (a.group_position ?? 999) - (b.group_position ?? 999));
    return {
      names,
      assign: Object.fromEntries(placed.map((e) => [e.id, e.group_name!])) as Record<string, string>,
      order: placed.map((e) => e.id),
    };
  };
  const [state, setState] = useState(initial);
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState("");
  /** Bảng đang đổi tên: { from, value } */
  const [renaming, setRenaming] = useState<{ from: string; value: string } | null>(null);
  const { names, assign, order } = state;

  const move = (id: string, group: string) => {
    const nextAssign = { ...assign };
    let nextOrder = order.filter((x) => x !== id);
    if (group) { nextAssign[id] = group; nextOrder = [...nextOrder, id]; } else delete nextAssign[id];
    setState({ names, assign: nextAssign, order: nextOrder });
  };
  const byId = useMemo(() => new Map(active.map((e) => [e.id, e])), [active]);
  const members = (g: string) => order.filter((id) => assign[id] === g).map((id) => byId.get(id)).filter((e): e is Entry => Boolean(e));
  const codeOf = (g: string, i: number) => `${cat.code}-${g}${i + 1}`;
  const unassigned = active.filter((e) => !assign[e.id] || !names.includes(assign[e.id]!));
  const drawn = cat.stage === "groups";

  // Tìm theo tên VĐV / CLB / mã đội (không dấu vẫn khớp: "hoan" → "Hoàn").
  const matcher = makeMatcher(query);
  const hit = (e: Entry, code?: string) => !matcher || matcher.test(`${e.name} ${e.club} ${code ?? ""}`);
  const shownUnassigned = unassigned.filter((e) => hit(e));

  /** Lý do chưa lưu được (giống kiểm tra của máy chủ) — hiện cạnh nút Lưu. */
  const problems: string[] = [];
  if (unassigned.length) problems.push(`còn ${unassigned.length} đội chưa xếp bảng`);
  const small = names.filter((g) => members(g).length === 1);
  if (small.length) problems.push(`bảng ${small.join(", ")} mới có 1 đội (cần ≥ 2)`);
  const used = names.filter((g) => members(g).length > 0);
  if (!used.length) problems.push("chưa xếp đội nào");

  const renameTo = renaming ? cleanName(renaming.value) : "";
  const renameError = !renaming ? null
    : !validName(renameTo) ? "1–4 chữ/số, vd A, B, 1"
    : renameTo !== renaming.from && names.includes(renameTo) ? `Đã có bảng ${renameTo}` : null;
  const applyRename = () => {
    if (!renaming || renameError) return;
    const { from } = renaming;
    setState({
      names: names.map((n) => (n === from ? renameTo : n)),
      assign: Object.fromEntries(Object.entries(assign).map(([id, g]) => [id, g === from ? renameTo : g])),
      order,
    });
    setRenaming(null);
  };

  const save = async () => {
    const groups = used.map((g) => ({ name: g, entryIds: members(g).map((e) => e.id) }));
    const ok = await act(() => api(`/categories/${cat.id}/draw`, { method: "POST", body: { groups } }),
      `Đã chia ${groups.length} bảng theo danh sách tay & tạo lịch vòng tròn`);
    if (ok) setConfirm(false);
  };

  if (active.length < 2) return null;
  const pick = "min-h-11 w-full rounded-xl border border-slate-200 bg-surface px-3 text-sm text-slate-800 disabled:opacity-50";
  return (
    <section aria-labelledby="manual-groups-h" className="mt-6 rounded-2xl border border-slate-100 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="manual-groups-h" className="mr-auto flex items-center gap-2 font-bold text-slate-900">
          <LayoutGrid className="h-5 w-5 text-primary" aria-hidden />Chia bảng tay
          <span className="text-sm font-normal text-slate-500">{active.length - unassigned.length}/{active.length} đội đã xếp</span>
        </h3>
        <Button variant="outline" className="px-3" disabled={busy} onClick={() => setState({ names: [...names, nextName(names)], assign, order })}>
          <Plus className="h-4 w-4" aria-hidden />Thêm bảng
        </Button>
        <Button variant="ghost" className="px-3" disabled={busy || !Object.keys(assign).length} onClick={() => setState({ names, assign: {}, order: [] })}>
          Xoá hết
        </Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Đã bốc thăm ở nơi khác (lễ bốc thăm, phần mềm khác)? Xếp từng đội vào bảng rồi bấm Lưu — không bốc thăm ngẫu nhiên.
        Mỗi đội nhận mã theo thứ tự xếp, vd <strong>{cat.code}-A1</strong>, dùng để tìm cặp đấu khi xếp sân. Bấm <Pencil className="inline h-3 w-3" aria-label="bút" /> để đổi tên bảng.
        {drawn && " Lưu sẽ thay cách chia hiện tại và tạo lại lịch vòng bảng (chỉ được khi chưa trận vòng bảng nào có điểm)."}
      </p>

      <label className="relative mt-3 block">
        <span className="sr-only">Tìm cặp / VĐV / CLB / mã đội</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Tìm cặp, VĐV, CLB hoặc mã (vd ${cat.code}-A1)…`}
          className={`${textInputClass} pl-9 sm:pl-9`} />
      </label>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {names.map((g) => {
          const list = members(g);
          const clubs = new Map<string, number>();
          list.forEach((e) => { if (e.club) clubs.set(e.club, (clubs.get(e.club) ?? 0) + 1); });
          const editing = renaming?.from === g;
          return (
            <li key={g} className="rounded-xl border border-slate-200 bg-surface p-3">
              {editing ? (
                <form className="flex items-start gap-1.5" onSubmit={(ev) => { ev.preventDefault(); applyRename(); }}>
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Tên mới cho bảng {g}</span>
                    <input autoFocus value={renaming.value} maxLength={10} onChange={(ev) => setRenaming({ from: g, value: ev.target.value })}
                      onKeyDown={(ev) => { if (ev.key === "Escape") setRenaming(null); }}
                      aria-invalid={Boolean(renameError)} className={`${textInputClass} min-h-11 py-1.5`} />
                    {renameError && <span className="mt-1 block text-xs text-red-700">{renameError}</span>}
                  </label>
                  <button type="submit" aria-label="Lưu tên bảng" disabled={Boolean(renameError)}
                    className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-emerald-700 hover:bg-emerald-50 disabled:opacity-40">
                    <Check className="h-4 w-4" aria-hidden />
                  </button>
                  <button type="button" aria-label="Huỷ đổi tên" onClick={() => setRenaming(null)}
                    className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-slate-500 hover:bg-slate-100">
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="mr-1 inline-grid h-7 min-w-7 place-items-center rounded-lg bg-black px-1 text-xs font-bold text-white">{g}</span>
                  <span className="mr-auto text-sm font-semibold text-slate-700">Bảng {g} · {list.length} đội</span>
                  <button type="button" aria-label={`Đổi tên bảng ${g}`} disabled={busy}
                    className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-slate-500 hover:bg-slate-100"
                    onClick={() => setRenaming({ from: g, value: g })}>
                    <Pencil className="h-4 w-4" aria-hidden />
                  </button>
                  {!list.length && names.length > 1 && (
                    <button type="button" aria-label={`Bỏ bảng ${g}`} className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-slate-500 hover:bg-slate-100"
                      onClick={() => setState({ names: names.filter((x) => x !== g), assign, order })}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </div>
              )}
              <ul className="mt-2 space-y-1.5">
                {list.map((e, i) => {
                  const code = codeOf(g, i);
                  const match = Boolean(matcher) && hit(e, code);
                  return (
                    <li key={e.id} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm ${match ? "border-primary bg-primary/5" : "border-slate-100"} ${matcher && !match ? "opacity-50" : ""}`}>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="tabular shrink-0 rounded bg-slate-100 px-1.5 text-xs font-bold text-slate-700">{code}</span>
                          <span className="truncate font-semibold text-slate-900" title={e.name}>{e.name}</span>
                        </span>
                        <span className="block text-xs text-slate-500">
                          {e.club || "Không CLB"}
                          {e.club && (clubs.get(e.club) ?? 0) > 1 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 font-bold text-amber-800">cùng CLB</span>}
                        </span>
                      </span>
                      <button type="button" aria-label={`Bỏ ${e.name} khỏi bảng ${g}`} disabled={busy}
                        className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-slate-500 hover:bg-slate-100"
                        onClick={() => move(e.id, "")}>
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {unassigned.length > 0 && (
                <label className="mt-2 block">
                  <span className="sr-only">Thêm đội vào bảng {g}</span>
                  <select className={pick} value="" disabled={busy || !shownUnassigned.length} onChange={(ev) => ev.target.value && move(ev.target.value, g)}>
                    <option value="">{shownUnassigned.length ? `+ Thêm đội vào bảng ${g}${matcher ? ` (${shownUnassigned.length} khớp)` : ""}` : "Không có đội khớp từ khoá"}</option>
                    {shownUnassigned.map((e) => <option key={e.id} value={e.id}>{e.name}{e.club ? ` · ${e.club}` : ""}</option>)}
                  </select>
                </label>
              )}
            </li>
          );
        })}
      </ul>

      {unassigned.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-slate-700">
            Chưa xếp bảng · {unassigned.length}{matcher && ` · ${shownUnassigned.length} khớp "${query.trim()}"`}
          </p>
          <ul className="mt-2 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
            {shownUnassigned.map((e) => (
              <li key={e.id} className="flex items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-surface px-2.5 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-slate-900" title={e.name}>{e.name}</span>
                  <span className="block truncate text-xs text-slate-500">{e.club || "Không CLB"}</span>
                </span>
                <label className="w-28 shrink-0">
                  <span className="sr-only">Chọn bảng cho {e.name}</span>
                  <select className={pick} value="" disabled={busy} onChange={(ev) => move(e.id, ev.target.value)}>
                    <option value="">→ Bảng</option>
                    {names.map((g) => <option key={g} value={g}>Bảng {g}</option>)}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        {problems.length > 0 && <p className="mr-auto text-xs text-amber-800">Chưa lưu được: {problems.join("; ")}.</p>}
        <Button variant="primary" disabled={busy || problems.length > 0} onClick={() => (drawn ? setConfirm(true) : void save())}>
          <LayoutGrid className="h-4 w-4" aria-hidden />Lưu {used.length} bảng & tạo lịch
        </Button>
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Thay cách chia bảng ${cat.code}?`}>
        <p className="text-sm text-slate-600">Cách chia hiện tại và lịch vòng bảng sẽ bị xoá, lịch vòng tròn được tạo lại theo {used.length} bảng mới.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>Huỷ</Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>Lưu bảng mới</Button>
        </div>
      </Modal>
    </section>
  );
}
