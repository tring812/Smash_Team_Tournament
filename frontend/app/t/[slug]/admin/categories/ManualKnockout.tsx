"use client";

import { useMemo, useState } from "react";
import { GitBranch, ListOrdered } from "lucide-react";
import { api } from "../../../../lib/api";
import type { Category, Entry, GroupStanding } from "../../../../lib/types";
import { Button, Modal } from "../../../../components/ui";
import { useAdmin } from "../AdminContext";

type Team = { id: string; name: string; club: string; group: string; rank: number | null; qualified: boolean };
type Pair = [string, string]; // "" = miễn đấu

const SIZES = [1, 2, 4, 8, 16, 32];
/** Tên vòng đầu theo số trận: 1 = chung kết, 2 = bán kết, 4 = tứ kết… */
const firstRoundLabel = (pairs: number) => (pairs === 1 ? "Chung kết" : pairs === 2 ? "Bán kết" : pairs === 4 ? "Tứ kết" : `Vòng 1/${pairs}`);
const fit = (n: number) => SIZES.find((s) => s * 2 >= n) ?? 32;

/**
 * Tạo nhánh loại trực tiếp THỦ CÔNG: BTC nhập cặp nào gặp cặp nào ở vòng đầu (bốc thăm / sắp xếp ở nơi khác).
 * Ô "Miễn đấu" = đội còn lại đi thẳng vòng sau. Trận 1 + 2 gặp nhau ở vòng sau, trận 3 + 4… Nội dung có tranh hạng
 * Ba–Tư → máy chủ tự tạo trận tranh 3–4 cho hai đội thua bán kết. Dùng `POST /categories/:id/knockout { pairs }`.
 */
export function ManualKnockout({ cat, entries, disabled }: { cat: Category; entries?: Entry[]; disabled?: boolean }) {
  // Nội dung loại trực tiếp (không chia bảng): mọi đội còn thi đấu phải vào nhánh, lấy từ danh sách `entries`.
  const direct = cat.format === "knockout";
  const { busy, act, setError } = useAdmin();
  const [open, setOpen] = useState(false);
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);

  async function start() {
    setOpen(true);
    setTeams(null);
    if (direct) {
      const list = (entries ?? []).filter((e) => !e.disqualified_at)
        .map((e): Team => ({ id: e.id, name: e.name, club: e.club, group: "", rank: null, qualified: true }));
      setTeams(list);
      setPairs(Array.from({ length: fit(list.length) }, (): Pair => ["", ""]));
      return;
    }
    try {
      const groups = await api<GroupStanding[]>(`/categories/${cat.id}/standings`);
      const list = groups.flatMap((g) => g.standings.filter((r) => !r.disqualified).map((r) => ({
        id: r.entryId, name: r.name, club: r.club, group: g.name, rank: r.rank,
        // ★ chỉ khi bảng đã đánh xong — trước đó thứ hạng chỉ theo thăm phụ, dễ gây hiểu lầm.
        qualified: g.complete && r.rank !== null && r.rank <= cat.advance_per_group,
      })));
      setTeams(list);
      setPairs(Array.from({ length: fit(list.filter((x) => x.qualified).length) }, (): Pair => ["", ""]));
    } catch (err) {
      setOpen(false);
      setError((err as Error).message);
    }
  }

  const byId = useMemo(() => new Map((teams ?? []).map((x) => [x.id, x])), [teams]);
  const used = pairs.flat().filter(Boolean);
  const label = (x: Team) => (direct ? `${x.name}${x.club ? ` · ${x.club}` : ""}` : `${x.name} · Bảng ${x.group}${x.rank ? ` hạng ${x.rank}` : ""}`);
  const resize = (n: number) => setPairs(Array.from({ length: n }, (_, i): Pair => pairs[i] ?? ["", ""]));
  const setSlot = (i: number, side: 0 | 1, v: string) => setPairs(pairs.map((p, k): Pair => (k !== i ? p : side === 0 ? [v, p[1]] : [p[0], v])));

  /** Lý do chưa tạo được (máy chủ kiểm tra lại). */
  const problems: string[] = [];
  const empty = pairs.map((p, i) => (!p[0] && !p[1] ? i + 1 : 0)).filter(Boolean);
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
      `Đã tạo nhánh thủ công ${cat.code}${cat.third_place ? " (có trận tranh hạng Ba–Tư)" : ""}`);
    if (ok) setOpen(false);
  };

  const pick = "min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-surface px-3 text-sm text-slate-800";
  return (
    <>
      <Button variant="outline" disabled={busy || disabled} title={disabled ? "Các bảng chưa đánh xong" : undefined} onClick={() => void start()}>
        <ListOrdered className="h-4 w-4" aria-hidden />Nhánh thủ công
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Tạo nhánh thủ công — ${cat.code}`} maxWidth="max-w-2xl">
        {!teams ? <p role="status" className="text-sm text-slate-500">Đang tải danh sách đội…</p> : (
          <div className="space-y-4 text-sm">
            <p className="text-slate-600">
              Nhập cặp đấu vòng đầu đã bốc thăm ở nơi khác{direct ? " — nội dung không chia bảng nên phải xếp đủ mọi đội" : ""}. Thắng trận 1 gặp thắng trận 2, trận 3 gặp trận 4… Chọn
              <strong> Miễn đấu</strong> để đội còn lại đi thẳng vòng sau.
              {cat.third_place && <> Nội dung có <strong>tranh hạng Ba–Tư</strong>: tự tạo trận tranh 3–4 giữa hai đội thua bán kết.</>}
            </p>
            <label className="flex flex-wrap items-center gap-2 font-semibold text-slate-700">
              Vòng đầu
              <select className={`${pick} w-auto`} value={pairs.length} onChange={(e) => resize(Number(e.target.value))}>
                {SIZES.filter((s) => s * 2 <= Math.max(teams.length, 2) * 2).map((s) => (
                  <option key={s} value={s}>{firstRoundLabel(s)} — {s} trận ({s * 2} suất)</option>
                ))}
              </select>
            </label>
            <ol className="space-y-2">
              {pairs.map((p, i) => (
                <li key={i} className="rounded-xl border border-slate-100 p-2.5">
                  <p className="mb-1.5 text-xs font-bold text-slate-500">Trận {i + 1}{i % 2 === 0 && pairs.length > 1 ? ` · gặp thắng trận ${i + 2} ở vòng sau` : ""}</p>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
                    {([0, 1] as const).map((side) => (
                      <label key={side} className={side === 1 ? "sm:order-3" : ""}>
                        <span className="sr-only">Trận {i + 1}, đội {side === 0 ? "A" : "B"}</span>
                        <select className={pick} value={p[side]} onChange={(e) => setSlot(i, side, e.target.value)}>
                          <option value="">— Miễn đấu —</option>
                          {teams.filter((x) => x.id === p[side] || !used.includes(x.id)).map((x) => (
                            <option key={x.id} value={x.id}>{x.qualified && !direct ? "★ " : ""}{label(x)}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <span className="text-center text-xs font-bold text-slate-400 sm:order-2" aria-hidden>VS</span>
                  </div>
                  {p.some(Boolean) && p.some((v) => !v) && <p className="mt-1 text-xs text-slate-500">→ {byId.get(p[0] || p[1])?.name} đi thẳng vòng sau</p>}
                </li>
              ))}
            </ol>
            {missing.length > 0 && !direct && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800">
                ★ = đội đi tiếp theo bảng xếp hạng. Chưa xếp: {missing.map((x) => x.name).join(", ")} — vẫn tạo được nếu đó là chủ ý.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3">
              {problems.length > 0 && <p className="mr-auto text-xs text-amber-800">Chưa tạo được: {problems.join("; ")}.</p>}
              <Button variant="ghost" onClick={() => setOpen(false)}>Huỷ</Button>
              <Button variant="primary" disabled={busy || problems.length > 0} onClick={() => void save()}>
                <GitBranch className="h-4 w-4" aria-hidden />Tạo nhánh {used.length} đội
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
