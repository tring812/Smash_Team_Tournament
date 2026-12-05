"use client";

import { useMemo, useState } from "react";
import { GitBranch, ListOrdered, X } from "lucide-react";
import { api } from "../../../../lib/api";
import type { Category, Entry, GroupStanding, Match } from "../../../../lib/types";
import { Button, Modal } from "../../../../components/ui";
import { useAdmin } from "../AdminContext";

type Team = { id: string; name: string; club: string; group: string; rank: number | null; qualified: boolean };
type Pair = [string, string]; // "" = miễn đấu
type Slot = { i: number; side: 0 | 1 };

const SIZES = [1, 2, 4, 8, 16, 32];
/** Tên vòng theo số trận: 1 = chung kết, 2 = bán kết, 4 = tứ kết… */
const roundLabel = (m: number) => (m === 1 ? "Chung kết" : m === 2 ? "Bán kết" : m === 4 ? "Tứ kết" : `Vòng 1/${m}`);
/** Mã ngắn của trận j trong vòng có m trận: CK, BK1, TK3, V1/8-2… */
const matchCode = (m: number, j: number) => (m === 1 ? "CK" : m === 2 ? `BK${j + 1}` : m === 4 ? `TK${j + 1}` : `V1/${m}-${j + 1}`);
const fit = (n: number) => SIZES.find((s) => s * 2 >= n) ?? 32;
const seedOf = (x: Team) => (x.group && x.rank ? `${x.group}${x.rank}` : "");

/** Nhãn hạt giống "A1" = Bảng A hạng 1; màu hổ phách = đội không thuộc nhóm đi tiếp. */
function Seed({ x }: { x: Team }) {
  const s = seedOf(x);
  if (!s) return null;
  return (
    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${x.qualified ? "bg-slate-100 text-slate-600" : "bg-amber-100 text-amber-800"}`}
      title={x.qualified ? `Bảng ${x.group} hạng ${x.rank}` : `Bảng ${x.group} hạng ${x.rank} — không thuộc nhóm đi tiếp`}>
      {s}
    </span>
  );
}

/**
 * Ô trống kế tiếp sau vị trí phẳng `after` (vòng lại từ đầu); null khi đã đầy.
 * `order` = thứ tự điền (vị trí phẳng i*2+side); mặc định mọi ô theo thứ tự. Nhánh có trận phụ chỉ điền các ô cần đội.
 */
function nextEmpty(ps: Pair[], after: number, order?: number[]): Slot | null {
  const seq = order ?? Array.from({ length: ps.length * 2 }, (_, k) => k);
  const at = seq.indexOf(after);
  for (let k = 1; k <= seq.length; k++) {
    const idx = seq[(at + k) % seq.length] ?? 0;
    if (!ps[idx >> 1]?.[idx % 2]) return { i: idx >> 1, side: (idx % 2) as 0 | 1 };
  }
  return null;
}

/**
 * Nhánh có TRẬN PHỤ: n đội cho vòng đầu `s` trận mà s < n < 2s (vd 5 đội, muốn đánh bán kết) → n − s trận phụ,
 * 2s − n đội vào thẳng vòng sau (ô dưới để trống = miễn đấu). Thứ tự điền: ô trên của mọi trận, rồi ô dưới của các trận phụ (cuối).
 */
const playInCount = (n: number, s: number) => (s > 1 && n > s && n < s * 2 ? n - s : 0);
const playInOrder = (s: number, k: number) => [
  ...Array.from({ length: s }, (_, i) => i * 2),
  ...Array.from({ length: k }, (_, i) => (s - k + i) * 2 + 1),
];

/**
 * Tạo nhánh loại trực tiếp THỦ CÔNG: BTC xếp cặp vòng đầu (bốc thăm / sắp xếp ở nơi khác) trên sơ đồ nhánh cây.
 * Danh sách chọn chỉ gồm các đội đi tiếp theo quy định (`advance_per_group` đội đầu mỗi bảng); có thể bật xem cả đội
 * khác khi BTC chủ ý. Ô để trống = miễn đấu, đội còn lại đi thẳng vòng sau. Nội dung có tranh hạng Ba–Tư → máy chủ tự
 * tạo trận tranh 3–4 cho hai đội thua bán kết. Dùng `POST /categories/:id/knockout { pairs }`.
 * `current` = các trận của nhánh đã có (nội dung loại trực tiếp): mở ra với cặp vòng đầu hiện tại để sửa, lưu = thay nhánh.
 */
export function ManualKnockout({ cat, entries, current, disabled, disabledReason = "Các bảng chưa đánh xong" }: {
  cat: Category; entries?: Entry[]; current?: Match[]; disabled?: boolean; disabledReason?: string;
}) {
  // Nội dung loại trực tiếp (không chia bảng): mọi đội còn thi đấu phải vào nhánh, lấy từ danh sách `entries`.
  const direct = cat.format === "knockout";
  const { busy, act, setError } = useAdmin();
  const [open, setOpen] = useState(false);
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [active, setActive] = useState<Slot | null>(null);
  const [showAll, setShowAll] = useState(false);
  /** Cặp vòng đầu của nhánh đang có (theo thứ tự vị trí); rỗng khi chưa tạo nhánh. */
  const existing = (current ?? []).filter((m) => m.stage === "knockout" && m.round === 1 && !m.isThirdPlace)
    .sort((x, y) => x.position - y.position).map((m): Pair => [m.a?.id ?? "", m.b?.id ?? ""]);
  const editing = existing.length > 0;

  function init(list: Team[]) {
    setTeams(list);
    // Sửa nhánh có sẵn: giữ cặp của đội còn trong danh sách (đội bị truất quyền sau khi bốc → ô trống).
    const ids = new Set(list.map((x) => x.id));
    setPairs(editing ? existing.map(([a, b]): Pair => [ids.has(a) ? a : "", ids.has(b) ? b : ""])
      : Array.from({ length: fit(list.filter((x) => x.qualified).length) }, (): Pair => ["", ""]));
    setActive(editing ? null : { i: 0, side: 0 });
    setShowAll(false);
  }

  async function start() {
    setOpen(true);
    setTeams(null);
    if (direct) {
      init((entries ?? []).filter((e) => !e.disqualified_at)
        .map((e): Team => ({ id: e.id, name: e.name, club: e.club, group: "", rank: null, qualified: true })));
      return;
    }
    try {
      const groups = await api<GroupStanding[]>(`/categories/${cat.id}/standings`);
      init(groups.flatMap((g) => g.standings.filter((r) => !r.disqualified).map((r) => ({
        id: r.entryId, name: r.name, club: r.club, group: g.name, rank: r.rank,
        // Đi tiếp = trong N đội đầu bảng theo quy định nội dung (nút chỉ mở khi mọi bảng đã đánh xong).
        qualified: r.rank !== null && r.rank <= cat.advance_per_group,
      }))));
    } catch (err) {
      setOpen(false);
      setError((err as Error).message);
    }
  }

  const byId = useMemo(() => new Map((teams ?? []).map((x) => [x.id, x])), [teams]);
  const used = pairs.flat().filter(Boolean);
  /** Đội trong danh sách chọn: đội đi tiếp (+ đội khác khi bật), luôn kèm đội đã xếp. */
  const pool = (teams ?? []).filter((x) => x.qualified || showAll || used.includes(x.id));
  const hidden = (teams ?? []).filter((x) => !x.qualified).length;
  /** Số đội cần xếp: đội đi tiếp (nội dung loại trực tiếp: mọi đội). */
  const need = (teams ?? []).filter((x) => x.qualified).length;
  const plannedPlayIns = playInCount(need, pairs.length);
  const fillOrder = plannedPlayIns ? playInOrder(pairs.length, plannedPlayIns) : undefined;
  // Vòng đầu là trận phụ: theo số đội cần xếp, hoặc nhánh đã xếp xong mà có ô miễn đấu (vd mở nhánh đang có để sửa).
  const playIn = pairs.length > 1 && (plannedPlayIns > 0
    || (pairs.every((p) => p[0] || p[1]) && pairs.some((p) => !p[0] !== !p[1])));
  const label = (m: number) => (playIn && m === pairs.length ? "Trận phụ" : roundLabel(m));
  const code = (m: number, j: number) => (playIn && m === pairs.length ? `TP${j + 1}` : matchCode(m, j));
  const where = new Map<string, string>();
  pairs.forEach((p, i) => p.forEach((id) => { if (id) where.set(id, code(pairs.length, i)); }));

  const resize = (n: number) => {
    setPairs(Array.from({ length: n }, (_, i): Pair => pairs[i] ?? ["", ""]));
    if (active && active.i >= n) setActive(null);
  };
  const setSlot = (i: number, side: 0 | 1, v: string) => setPairs(pairs.map((p, k): Pair => (k !== i ? p : side === 0 ? [v, p[1]] : [p[0], v])));

  /** Đặt đội vào ô đang chọn (hoặc ô trống đầu tiên); đội đã xếp chỗ khác thì chuyển sang. Sau đó nhảy tới ô trống kế. */
  const place = (id: string) => {
    const target = active ?? nextEmpty(pairs, -1, fillOrder);
    if (!target) return;
    const next = pairs.map((p, k): Pair => {
      const q: Pair = [p[0] === id ? "" : p[0], p[1] === id ? "" : p[1]];
      if (k === target.i) q[target.side] = id;
      return q;
    });
    setPairs(next);
    setActive(nextEmpty(next, target.i * 2 + target.side, fillOrder));
  };

  /** Lý do chưa tạo được (máy chủ kiểm tra lại). */
  const problems: string[] = [];
  const empty = pairs.map((p, i) => (!p[0] && !p[1] ? code(pairs.length, i) : "")).filter(Boolean);
  if (empty.length) problems.push(`trận ${empty.join(", ")} chưa có đội`);
  if (used.length < 2) problems.push("cần ít nhất 2 đội");
  if (cat.third_place && (pairs.length < 2 || (pairs.length === 2 && pairs.some((p) => !p[0] || !p[1])))) {
    problems.push("tranh hạng Ba–Tư cần 2 trận bán kết đủ đội");
  }
  const missing = (teams ?? []).filter((x) => x.qualified && !used.includes(x.id));
  if (direct && missing.length) problems.push(`còn ${missing.length} đội chưa xếp`);

  const save = async () => {
    const body = { pairs: pairs.map(([a, b]) => [a || null, b || null]) };
    const ok = await act(() => api(`/categories/${cat.id}/knockout`, { method: "POST", body }),
      `${editing ? "Đã xếp lại nhánh" : "Đã tạo nhánh thủ công"} ${cat.code}${cat.third_place ? " (có trận tranh hạng Ba–Tư)" : ""}`);
    if (ok) setOpen(false);
  };

  /** Các vòng của nhánh: số trận mỗi vòng, từ vòng đầu tới chung kết. */
  const rounds: number[] = [];
  for (let m = pairs.length; m >= 1; m /= 2) rounds.push(m);

  /** Nhãn ô ở vòng sau: đội đi thẳng (miễn đấu) hoặc "Thắng TK1". */
  const fromChild = (r: number, child: number) => {
    if (r - 1 === 0) {
      const [a, b] = pairs[child] ?? ["", ""];
      if (!a && !b) return <span className="text-slate-400">—</span>;
      if (!a || !b) return <span className="font-semibold text-slate-700">{byId.get(a || b)?.name} <span className="font-normal text-slate-400">(miễn đấu)</span></span>;
    }
    return <span className="text-slate-500">Thắng {code(rounds[r - 1] ?? 1, child)}</span>;
  };

  const slotView = (i: number, side: 0 | 1) => {
    const p = pairs[i] ?? ["", ""];
    const id = p[side];
    const t = id ? byId.get(id) : undefined;
    const on = active?.i === i && active.side === side;
    const other = p[side === 0 ? 1 : 0];
    const mc = code(pairs.length, i);
    return (
      <div className={`flex min-h-11 items-center rounded-lg border transition-colors ${on ? "border-primary bg-primary/5 ring-2 ring-primary/30" : t ? "border-slate-200 bg-surface" : "border-dashed border-slate-300 bg-surface-2"}`}>
        <button type="button" aria-pressed={on} onClick={() => setActive(on ? null : { i, side })}
          aria-label={`${mc}, ô ${side === 0 ? "trên" : "dưới"}: ${t ? t.name : other ? "miễn đấu" : "trống"}`}
          className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 px-2.5 text-left">
          {t ? <><Seed x={t} /><span className="truncate text-sm font-semibold text-slate-800" title={t.name}>{t.name}</span></>
            : <span className="text-xs italic text-slate-400">{on ? "Chọn đội trong danh sách…" : other ? "Miễn đấu" : "Trống — chạm để chọn"}</span>}
        </button>
        {t && (
          <button type="button" onClick={() => setSlot(i, side, "")} aria-label={`Bỏ ${t.name} khỏi ${mc}`}
            className="mr-1 grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>
    );
  };

  const groupsOfPool = direct ? [{ name: "", list: pool }]
    : [...new Set(pool.map((x) => x.group))].map((name) => ({ name, list: pool.filter((x) => x.group === name) }));
  const target = active ?? nextEmpty(pairs, -1, fillOrder);

  return (
    <>
      <Button variant="outline" disabled={busy || disabled} title={disabled ? disabledReason : undefined} onClick={() => void start()}>
        <ListOrdered className="h-4 w-4" aria-hidden />{editing ? "Sửa cặp đấu" : "Nhánh thủ công"}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`${editing ? "Sửa cặp đấu" : "Tạo nhánh thủ công"} — ${cat.code}`} maxWidth="max-w-6xl">
        {!teams ? <p role="status" className="text-sm text-slate-500">Đang tải danh sách đội…</p> : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <p className="max-w-2xl text-slate-600">
                Chạm một ô trên nhánh rồi chọn đội (hoặc chọn đội liên tiếp để xếp lần lượt){direct ? " — nội dung không chia bảng nên phải xếp đủ mọi đội" : ""}.
                Ô để trống là <strong>miễn đấu</strong>: đội còn lại đi thẳng vòng sau.
                {cat.third_place && <> Có <strong>tranh hạng Ba–Tư</strong>: tự tạo trận 3–4 giữa hai đội thua bán kết.</>}
                {plannedPlayIns > 0 && <> <strong>Trận phụ</strong>: đội ở ô trên của {pairs.length - plannedPlayIns} trận đầu được miễn đấu, vào thẳng {roundLabel(pairs.length / 2).toLowerCase()}; {plannedPlayIns} trận cuối là trận phụ.</>}
                {editing && <> Đang mở các cặp của nhánh hiện tại — lưu sẽ <strong>thay nhánh cũ</strong>, lịch đã xếp của nhánh bị xoá.</>}
              </p>
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                Vòng đầu
                <select className="min-h-11 rounded-xl border border-slate-200 bg-surface px-3 text-sm text-slate-800" value={pairs.length}
                  onChange={(e) => resize(Number(e.target.value))}>
                  {/* Mỗi trận vòng đầu cần ít nhất 1 đội → tối đa `pool.length` trận (16 đội trở lên mới có Vòng 1/16). */}
                  {SIZES.filter((s) => s <= Math.max(pool.length, 2, pairs.length)).map((s) => {
                    // s < số đội < 2s → vòng sau (vd bán kết) + trận phụ cho số đội dư.
                    const k = playInCount(need, s);
                    return (
                      <option key={s} value={s}>
                        {k ? `${roundLabel(s / 2)} + trận phụ — ${k} trận phụ, ${s * 2 - need} đội vào thẳng` : `${roundLabel(s)} — ${s} trận (${s * 2} suất)`}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
              {/* Danh sách đội đi tiếp */}
              <aside className="space-y-2 rounded-xl border border-slate-200 bg-surface-2 p-3 lg:sticky lg:top-0 lg:self-start">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-bold text-slate-800">{direct ? "Đội thi đấu" : `Đội đi tiếp · ${cat.advance_per_group} đội/bảng`}</p>
                  <span className="text-xs font-bold tabular-nums text-slate-500">{used.length}/{pool.length}</span>
                </div>
                <p className="text-xs text-slate-500" aria-live="polite">
                  {target ? <>Đang xếp vào <strong className="text-slate-700">{code(pairs.length, target.i)} · ô {target.side === 0 ? "trên" : "dưới"}</strong></> : "Nhánh đã đầy — chạm một ô để đổi đội."}
                </p>
                <div className="max-h-56 space-y-2.5 overflow-y-auto overscroll-contain pr-1 lg:max-h-[60vh]">
                  {groupsOfPool.map((g) => (
                    <div key={g.name || "all"}>
                      {g.name && <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Bảng {g.name}</p>}
                      <ul className="space-y-1">
                        {g.list.map((x) => {
                          const at = where.get(x.id);
                          return (
                            <li key={x.id}>
                              <button type="button" disabled={!target} onClick={() => place(x.id)}
                                className={`flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-left transition-colors disabled:cursor-not-allowed ${at ? "border-transparent bg-transparent text-slate-400 hover:bg-slate-100" : "border-slate-200 bg-surface text-slate-800 hover:border-primary"}`}>
                                <Seed x={x} />
                                <span className="min-w-0 flex-1">
                                  <span className={`block truncate font-semibold ${at ? "line-through decoration-slate-300" : ""}`} title={x.name}>{x.name}</span>
                                  {direct && x.club && <span className="block truncate text-xs text-slate-400">{x.club}</span>}
                                </span>
                                {at && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-500">{at}</span>}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
                {!direct && hidden > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 border-t border-slate-200 pt-2 text-xs text-slate-600">
                    <input type="checkbox" className="h-4 w-4" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                    Hiện cả {hidden} đội không đi tiếp
                  </label>
                )}
              </aside>

              {/* Sơ đồ nhánh cây */}
              <div className="overflow-x-auto overscroll-x-contain pb-2">
                <div className="flex w-max">
                  {rounds.map((m, r) => (
                    <div key={m} className={`flex flex-col ${r === 0 ? "w-72 sm:w-80" : "w-52"}`}>
                      <p className={`mb-2 h-5 text-xs font-bold uppercase tracking-wide text-slate-400 ${r > 0 ? "pl-6" : ""}`}>{label(m)}</p>
                      <div className="flex flex-1 flex-col">
                        {Array.from({ length: m }, (_, j) => (
                          <div key={j} className={`relative flex flex-1 items-center ${r === 0 ? "min-h-[8.5rem] py-1.5" : "pl-6"}`}>
                            {r > 0 && (
                              <>
                                <span aria-hidden className="absolute bottom-1/4 left-0 top-1/4 w-3 rounded-r-md border-y border-r border-slate-300" />
                                <span aria-hidden className="absolute left-3 top-1/2 w-3 border-t border-slate-300" />
                              </>
                            )}
                            {r === 0 ? (
                              <div className="w-full space-y-1.5 rounded-xl border border-slate-200 bg-surface p-2 shadow-sm">
                                <p className="px-0.5 text-[11px] font-bold text-slate-500">{code(m, j)}</p>
                                {slotView(j, 0)}
                                {slotView(j, 1)}
                              </div>
                            ) : (
                              <div className="w-full overflow-hidden rounded-lg border border-slate-200 bg-surface text-xs">
                                <p className="border-b border-slate-100 bg-surface-2 px-2 py-1 font-bold text-slate-500">{code(m, j)}</p>
                                {([0, 1] as const).map((s) => (
                                  <p key={s} className={`truncate px-2 py-1.5 ${s === 1 ? "border-t border-slate-100" : ""}`}>{fromChild(r, j * 2 + s)}</p>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      {m === 1 && cat.third_place && pairs.length >= 2 && (
                        <p className="mt-2 pl-6 text-xs text-slate-500">+ Tranh 3–4: hai đội thua bán kết</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {missing.length > 0 && !direct && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800">
                Còn {missing.length} đội đi tiếp chưa xếp: {missing.map((x) => `${seedOf(x)} ${x.name}`).join(", ")} — vẫn tạo được nếu đó là chủ ý.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3">
              {problems.length > 0 && <p className="mr-auto text-xs text-amber-800">Chưa tạo được: {problems.join("; ")}.</p>}
              <Button variant="ghost" onClick={() => setOpen(false)}>Huỷ</Button>
              <Button variant="primary" disabled={busy || problems.length > 0} onClick={() => void save()}>
                <GitBranch className="h-4 w-4" aria-hidden />{editing ? "Lưu nhánh" : "Tạo nhánh"} {used.length} đội
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
