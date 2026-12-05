"use client";

import { useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { api } from "../../../../lib/api";
import type { Category, Match, ScoringRules } from "../../../../lib/types";
import { Button, Card, Notice } from "../../../../components/ui";
import { useAdmin } from "../AdminContext";

/** Khoá phạm vi: "group" | "ko:*" | "ko:third" | "ko:1" (chung kết) | "ko:2" (bán kết)… */
type Scope = string;
type Mode = "default" | "25" | "21" | "15" | "15_cap" | "11" | "custom";
interface Row { scope: Scope; label: string; hint: string }
interface Draft { mode: Mode; points: number; cap: number; games: number }

const PRESET: Record<Exclude<Mode, "default" | "custom">, [number, number]> = {
  25: [25, 31], 21: [21, 30], 15: [15, 21], "15_cap": [15, 15], 11: [11, 15],
};
/** Vòng sớm nhất có thể đặt luật riêng: 6 = Vòng 1/32 (64 đội), khớp MAX_FROM_END ở máy chủ. */
const MAX_FROM_END = 6;
const fromEndLabel = (n: number) => (n === 1 ? "Chung kết" : n === 2 ? "Bán kết" : n === 3 ? "Tứ kết" : `Vòng 1/${2 ** (n - 1)}`);
/** Vòng đầu có ô miễn đấu (vd 5 đội vào bán kết) là "Trận phụ" — cùng cách gọi với máy chủ. */
const firstRoundLabel = (n: number, playIn: boolean) => (playIn && n > 1 ? `Trận phụ (${fromEndLabel(n).toLowerCase()})` : fromEndLabel(n));
const fromEndOf = (m: Match, rounds: number) => (m.isThirdPlace ? "third" : String(rounds - m.round + 1));
export const rulesText = (r: ScoringRules) => `${r.pointsToWin} điểm${r.maxPoints > r.pointsToWin ? `, trần ${r.maxPoints}` : " (tối đa)"} · ${r.gamesToWin === 1 ? "1 game" : `thắng ${r.gamesToWin}/${r.gamesToWin * 2 - 1} game`}`;

function draftOf(r: ScoringRules | undefined, fallback: ScoringRules): Draft {
  if (!r) return { mode: "default", points: fallback.pointsToWin, cap: fallback.maxPoints, games: fallback.gamesToWin };
  const preset = (Object.entries(PRESET).find(([, [p, c]]) => p === r.pointsToWin && c === r.maxPoints)?.[0] ?? "custom") as Mode;
  return { mode: preset, points: r.pointsToWin, cap: r.maxPoints, games: r.gamesToWin };
}

/**
 * LUẬT ĐIỂM THEO VÒNG — vd vòng bảng 25 điểm chạm 31, loại trực tiếp 15 điểm 2/3, hoặc bật tuỳ chỉnh riêng từng vòng.
 * Chỉ hiển thị một trong hai chế độ cho Loại trực tiếp (áp dụng chung HOẶC tuỳ chỉnh từng vòng) để tránh chồng chéo.
 */
export function RoundRulesCard({ cat, matches }: { cat: Category; matches: Match[] }) {
  const { busy, act } = useAdmin();
  const def: ScoringRules = { pointsToWin: cat.points_to_win, maxPoints: cat.max_points, gamesToWin: cat.games_to_win };
  const ko = useMemo(() => matches.filter((m) => m.stage === "knockout"), [matches]);
  const koRounds = useMemo(() => ko.reduce((mx, m) => Math.max(mx, m.round), 0), [ko]);

  const saved = (scope: Scope): ScoringRules | undefined => {
    const rr = cat.round_rules ?? {};
    if (scope === "group") return rr.group;
    return rr.knockout?.[scope.slice(3)];
  };

  // Tự bật chế độ từng vòng nếu nội dung đã lưu sẵn luật riêng cho ít nhất một vòng cụ thể (khác "*").
  const hasSavedPerRound = useMemo(
    () => Object.keys(cat.round_rules?.knockout ?? {}).some((k) => k !== "*"),
    [cat.round_rules],
  );
  const [perRound, setPerRound] = useState<boolean>(hasSavedPerRound);

  // Chưa có nhánh: chỉ hiện các vòng sẽ đánh theo số đội vào nhánh (8 bảng × 2 = 16 đội → từ Vòng 1/8; 16 bảng × 2 = 32 đội → từ Vòng 1/16).
  const groupCount = useMemo(() => {
    const names = new Set(matches.filter((m) => m.stage === "group" && m.groupName).map((m) => m.groupName));
    return names.size || cat.group_count;
  }, [matches, cat.group_count]);
  const plannedTeams = cat.format === "knockout"
    ? cat.entry_count
    : Math.max(groupCount * cat.advance_per_group, cat.third_place && groupCount > 1 ? 4 : 0);
  const plannedRounds = plannedTeams >= 2 ? Math.min(MAX_FROM_END, Math.ceil(Math.log2(plannedTeams))) : 0;
  /** Vòng đầu của nhánh có ô miễn đấu → trận phụ (nhánh đã tạo: theo trận; chưa tạo: số đội không phải luỹ thừa 2). */
  const playIn = koRounds ? ko.some((m) => m.round === 1 && m.status === "bye") : plannedTeams > 2 && (plannedTeams & (plannedTeams - 1)) !== 0;

  // Danh sách các vòng loại trực tiếp cụ thể (khi bật Tuỳ chỉnh từng vòng).
  const koRoundRows: Row[] = useMemo(() => {
    const deepest = koRounds || (plannedRounds || 3);
    const ends = Array.from({ length: deepest }, (_, i) => deepest - i);
    const list: Row[] = [];
    for (const n of ends) {
      list.push({
        scope: `ko:${n}`, label: n === deepest ? firstRoundLabel(n, playIn) : fromEndLabel(n),
        hint: koRounds ? `${ko.filter((m) => !m.isThirdPlace && m.status !== "bye" && fromEndOf(m, koRounds) === String(n)).length} trận`
          : n <= plannedRounds ? `Dự kiến ${playIn && n === plannedRounds ? plannedTeams - 2 ** (n - 1) : 2 ** (n - 1)} trận · áp dụng khi tạo nhánh` : "Áp dụng khi tạo nhánh",
      });
      if (n === 2 && cat.third_place) {
        list.push({
          scope: "ko:third", label: "Tranh hạng Ba–Tư",
          hint: koRounds ? `${ko.filter((m) => m.isThirdPlace).length} trận` : "Mặc định theo Bán kết nếu bỏ trống",
        });
      }
    }
    return list;
  }, [koRounds, ko, cat.third_place, plannedRounds, plannedTeams, playIn]);

  const rows: Row[] = useMemo(() => {
    const list: Row[] = [];
    if (cat.format !== "knockout") {
      list.push({ scope: "group", label: "Vòng bảng", hint: "Mọi trận vòng bảng" });
    }
    if (perRound) {
      list.push(...koRoundRows);
    } else {
      list.push({ scope: "ko:*", label: "Loại trực tiếp", hint: "Áp dụng cho mọi vòng loại trực tiếp" });
    }
    return list;
  }, [cat.format, perRound, koRoundRows]);

  const initialDraft = (): Record<Scope, Draft> => {
    const allScopes: Scope[] = ["group", "ko:*", ...koRoundRows.map((r) => r.scope)];
    const fallbackKo = saved("ko:*");
    return Object.fromEntries(allScopes.map((s) => {
      const own = saved(s);
      // Nếu dữ liệu cũ vừa có "*" vừa có vòng riêng, điền sẵn "*" vào các vòng còn lại khi mở ở chế độ từng vòng để không mất cấu hình cũ.
      const effectiveInit = own ?? (hasSavedPerRound && s.startsWith("ko:") && s !== "ko:*" && s !== "ko:third" ? fallbackKo : undefined);
      return [s, draftOf(effectiveInit, def)];
    }));
  };
  const [draft, setDraft] = useState<Record<Scope, Draft>>(initialDraft);
  const [err, setErr] = useState<string | null>(null);

  // Phạm vi bị khoá dựa trên luật ĐÃ LƯU — không bị nhảy theo lựa chọn chưa lưu trên form.
  const started = (m: Match) => !["bye", "cancelled"].includes(m.status) && (["live", "finished", "walkover"].includes(m.status) || m.games.length > 0);
  const locked = (scope: Scope) => {
    const rrKo = cat.round_rules?.knockout ?? {};
    if (scope === "group") return matches.some((m) => m.stage === "group" && started(m));
    if (scope === "ko:third") return ko.some((m) => m.isThirdPlace && started(m));
    if (scope === "ko:2") {
      return ko.some((m) => started(m) && (m.isThirdPlace ? !rrKo.third : fromEndOf(m, koRounds) === "2"));
    }
    if (scope === "ko:*") {
      return ko.some((m) => started(m)
        && !rrKo[fromEndOf(m, koRounds)]
        && (!m.isThirdPlace || !rrKo["2"]));
    }
    return ko.some((m) => started(m) && !m.isThirdPlace && `ko:${fromEndOf(m, koRounds)}` === scope);
  };
  const hasStartedKo = ko.some(started);
  const toggleDisabled = busy || (perRound && hasStartedKo && hasSavedPerRound);

  const rulesOf = (d: Draft): ScoringRules | null => {
    if (d.mode === "default") return null;
    const [p, c] = d.mode === "custom" ? [d.points, d.cap] : PRESET[d.mode];
    return { pointsToWin: p, maxPoints: c, gamesToWin: d.games };
  };
  const effective = (scope: Scope): ScoringRules => {
    const d = draft[scope] ?? draftOf(saved(scope), def);
    const own = rulesOf(d);
    if (own) return own;
    if (scope === "ko:third") return effective("ko:2");
    return def;
  };

  function togglePerRound(next: boolean) {
    setErr(null);
    if (next) {
      const koAll = draft["ko:*"];
      if (koAll && koAll.mode !== "default") {
        // Chép luật chung sang các vòng (trừ Tranh hạng Ba–Tư để vẫn kế thừa Bán kết) giúp không mất thiết lập đang chọn.
        setDraft((prev) => {
          const updated = { ...prev };
          for (const r of koRoundRows) {
            const cur = prev[r.scope];
            if (r.scope !== "ko:third" && (!cur || cur.mode === "default")) {
              updated[r.scope] = { ...koAll };
            }
          }
          return updated;
        });
      }
    }
    setPerRound(next);
  }

  async function save() {
    setErr(null);
    type Out = ScoringRules & { stage: "group" | "knockout"; fromEnd?: number | "third" | null };
    const rules: Out[] = [];
    for (const r of rows) {
      const x = rulesOf(draft[r.scope] ?? draftOf(saved(r.scope), def));
      if (!x) continue;
      if (!Number.isInteger(x.pointsToWin) || x.pointsToWin < 5 || x.pointsToWin > 50) {
        setErr(`${r.label}: điểm thắng game phải từ 5 đến 50`);
        return;
      }
      if (!Number.isInteger(x.maxPoints) || x.maxPoints < x.pointsToWin || x.maxPoints > 60) {
        setErr(`${r.label}: trần điểm phải từ ${x.pointsToWin} đến 60`);
        return;
      }
      if (r.scope === "group") rules.push({ stage: "group", ...x });
      else if (r.scope === "ko:third") rules.push({ stage: "knockout", fromEnd: "third", ...x });
      else rules.push({ stage: "knockout", fromEnd: r.scope === "ko:*" ? null : Number(r.scope.slice(3)), ...x });
    }
    try {
      await api(`/categories/${cat.id}/round-rules`, { method: "PUT", body: { rules } });
      await act(async () => undefined, `Đã lưu luật điểm theo vòng cho ${cat.code}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const sel = "atlas-field min-h-11 w-full min-w-0 cursor-pointer rounded-xl border px-3 text-sm outline-none focus:ring-2 focus:ring-primary/35 disabled:cursor-not-allowed disabled:opacity-60";
  return (
    <Card title={`Luật điểm theo vòng — ${cat.code}`}>
      <p className="-mt-2 mb-4 text-sm text-slate-500">
        Mặc định của nội dung: <strong className="text-slate-700">{rulesText(def)}</strong>. Đặt riêng cho vòng muốn đánh nhanh hơn (vd vòng bảng 25 điểm chạm 31) hoặc khác thể thức.
      </p>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
        <div>
          <p className="font-semibold text-slate-800">Vòng loại trực tiếp</p>
          <p className="text-xs text-slate-500">
            {perRound
              ? "Đang tuỳ chỉnh riêng cho từng vòng."
              : "Đang áp dụng một luật chung cho mọi vòng loại trực tiếp."}
            {!koRounds && plannedRounds > 0 && <> Dự kiến {plannedTeams} đội vào nhánh → bắt đầu từ <strong className="text-slate-700">{firstRoundLabel(plannedRounds, playIn)}</strong>.</>}
          </p>
        </div>
        <label className={`flex items-center gap-2 text-xs font-semibold sm:text-sm ${toggleDisabled ? "cursor-not-allowed text-slate-400" : "cursor-pointer text-slate-700"}`}
          title={perRound && hasStartedKo && hasSavedPerRound ? "Đã có trận loại trực tiếp bắt đầu với luật riêng" : undefined}>
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={perRound} disabled={toggleDisabled}
            onChange={(e) => togglePerRound(e.target.checked)} />
          Tuỳ chỉnh từng vòng
        </label>
      </div>
      {err && <div className="mb-4"><Notice kind="error">{err}</Notice></div>}
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const d = draft[r.scope] ?? draftOf(saved(r.scope), def);
          const lock = locked(r.scope);
          const set = (p: Partial<Draft>) => setDraft((prev) => ({ ...prev, [r.scope]: { ...d, ...p } }));
          return (
            <li key={r.scope} className={`grid gap-3 py-3 lg:grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)_12rem] lg:items-center ${perRound && r.scope.startsWith("ko:") ? "sm:pl-4" : ""}`}>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold text-slate-900">{r.label}{lock && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Đã khoá — có trận đã bắt đầu" />}</p>
                <p className="text-xs text-slate-500">{lock ? "Đã có trận bắt đầu — khoá" : r.hint}</p>
              </div>
              <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="sr-only" htmlFor={`rr-${r.scope}`}>Luật điểm {r.label}</label>
                <select id={`rr-${r.scope}`} className={sel} value={d.mode} disabled={lock || busy} onChange={(e) => set({ mode: e.target.value as Mode })}>
                  <option value="default">{r.scope === "ko:third" ? "Theo luật Bán kết" : "Theo mặc định nội dung"}</option>
                  <option value="25">25 điểm, trần 31</option>
                  <option value="21">21 điểm, trần 30 (BWF)</option>
                  <option value="15">15 điểm, trần 21</option>
                  <option value="15_cap">15 điểm (tối đa 15)</option>
                  <option value="11">11 điểm, trần 15</option>
                  <option value="custom">Tuỳ chỉnh…</option>
                </select>
                {d.mode !== "default" && (
                  <>
                    <label className="sr-only" htmlFor={`rg-${r.scope}`}>Số game {r.label}</label>
                    <select id={`rg-${r.scope}`} className={`${sel} sm:w-40`} value={d.games} disabled={lock || busy} onChange={(e) => set({ games: Number(e.target.value) })}>
                      <option value={1}>1 game</option><option value={2}>Thắng 2/3 game</option><option value={3}>Thắng 3/5 game</option>
                    </select>
                  </>
                )}
                {d.mode === "custom" && (
                  <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-bold text-slate-600">
                      <span>Điểm thắng</span>
                      <input type="number" inputMode="numeric" min={5} max={50} value={Number.isFinite(d.points) ? d.points : ""} disabled={lock || busy}
                        onChange={(e) => set({ points: e.target.value === "" ? Number.NaN : Number(e.target.value) })} className={`${sel} cursor-text`} />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-bold text-slate-600">
                      <span>Trần điểm</span>
                      <input type="number" inputMode="numeric" min={5} max={60} value={Number.isFinite(d.cap) ? d.cap : ""} disabled={lock || busy}
                        onChange={(e) => set({ cap: e.target.value === "" ? Number.NaN : Number(e.target.value) })} className={`${sel} cursor-text`} />
                    </label>
                  </div>
                )}
              </div>
              <p className="text-xs font-semibold text-slate-600 lg:text-right" aria-live="polite">→ {rulesText(effective(r.scope))}</p>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex justify-end"><Button variant="primary" loading={busy} onClick={() => void save()}>Lưu luật theo vòng</Button></div>
    </Card>
  );
}
