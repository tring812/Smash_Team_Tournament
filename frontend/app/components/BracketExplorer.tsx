"use client";

import Link from "next/link";
import { Check, FileText, GitBranch, MapPin, Medal, Pencil, PenLine, Table2, Trophy } from "lucide-react";
import { fmtTime } from "../lib/api";
import type { Bracket, Match, Side } from "../lib/types";
import { scoreLine, matchCourt } from "../lib/match";
import { StatusBadge } from "./MatchViews";
import { DqBadge, EmptyState } from "./ui";

export type BracketView = "tree" | "table";

/* Kích thước cây (px). Thẻ trận cao cố định để tính vị trí & đường nối chính xác, đủ chỗ xuống dòng cho cả 2 VĐV đôi và thanh thao tác. */
const W = 308;
const H = 148;
const GAP_Y = 20;
const COL_GAP = 56;
const HEAD = 40;

/** Số thứ tự trận (bỏ trận miễn đấu) + nhãn chỗ trống "Thắng trận X" cho trận chưa biết đội. */
function numbering(b: Bracket) {
  const no = new Map<string, number>();
  let n = 0;
  for (const r of b.rounds) for (const m of r.matches) if (m.status !== "bye") no.set(m.id, ++n);
  const feeder = (ri: number, pos: number, slot: "a" | "b"): string => {
    const prev = b.rounds[ri - 1]?.matches[pos * 2 + (slot === "a" ? 0 : 1)];
    if (!prev) return "Chờ đội thắng";
    const k = no.get(prev.id);
    return k ? `Thắng trận ${k}` : "Chờ đội thắng";
  };
  return { no, feeder };
}

const sideName = (s: Side | null, fallback: string) => s?.name ?? fallback;

/** Chọn chế độ xem: cây ↔ bảng (nút bật/tắt dạng viên thuốc giống web CLB). */
export function BracketViewToggle({ view, onChange }: { view: BracketView; onChange: (v: BracketView) => void }) {
  const opt = (v: BracketView, label: string, Icon: typeof GitBranch) => (
    <button type="button" aria-pressed={view === v} onClick={() => onChange(v)}
      className="atlas-choice flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-bold transition-colors">
      <Icon className="w-4 h-4" aria-hidden />{label}
    </button>
  );
  return (
    <div role="group" aria-label="Kiểu hiển thị cây thi đấu" className="atlas-toggle flex gap-1 p-1">
      {opt("tree", "Dạng cây", GitBranch)}
      {opt("table", "Dạng bảng", Table2)}
    </div>
  );
}

export interface BracketActionProps {
  canScore?: boolean;
  canCorrect?: boolean;
  onCorrect?: (m: Match) => void;
}

function MatchActions({ m, canScore, canCorrect, onCorrect, compact = false }: BracketActionProps & { m: Match; compact?: boolean }) {
  const hasSheet = ["live", "finished", "walkover"].includes(m.status);
  const canEditScore = Boolean(canScore && m.a && m.b && ["scheduled", "pending", "live"].includes(m.status));
  const canEditResult = Boolean(canCorrect && onCorrect && m.a && m.b && ["finished", "walkover"].includes(m.status));
  if (!hasSheet && !canEditScore && !canEditResult) return null;
  const cls = compact
    ? "inline-flex items-center gap-1 whitespace-nowrap font-semibold text-slate-600 hover:text-primary"
    : "inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:border-slate-400";
  return (
    <span className="inline-flex shrink-0 flex-wrap items-center gap-2">
      {hasSheet && (
        <Link href={`/bien-ban/${m.id}`} className={`${cls} tap-area underline decoration-slate-400/60 underline-offset-2`}
          aria-label={`Biên bản trận ${m.a?.name ?? "?"} gặp ${m.b?.name ?? "?"}`}>
          <FileText className="h-3 w-3" aria-hidden />Biên bản
        </Link>
      )}
      {canEditScore && (
        <Link href={`/ref/${m.id}`} className={`${cls} text-primary`}>
          <PenLine className="h-3 w-3" aria-hidden />Nhập điểm
        </Link>
      )}
      {canEditResult && (
        <button type="button" onClick={() => onCorrect?.(m)} className={`${cls} cursor-pointer text-primary`}>
          <Pencil className="h-3 w-3" aria-hidden />Sửa kết quả
        </button>
      )}
    </span>
  );
}

export function BracketExplorer({ bracket, view, canScore, canCorrect, onCorrect }: { bracket: Bracket; view: BracketView } & BracketActionProps) {
  if (!bracket.rounds.length) {
    return <div className="atlas-empty"><EmptyState icon={<GitBranch className="w-10 h-10" />} title="Chưa có cây thi đấu" desc="Cây loại trực tiếp sẽ xuất hiện khi Ban tổ chức tạo nhánh sau vòng bảng." /></div>;
  }
  const actions: BracketActionProps = { canScore, canCorrect, onCorrect };
  const final = bracket.rounds[bracket.rounds.length - 1]?.matches[0];
  const champion = final?.winner ? final[final.winner] : null;
  return (
    <div className="space-y-4">
      {/* Cột "Vô địch" của cây nằm cuối vùng cuộn ngang, dễ bị khuất → báo nhà vô địch ngay phía trên. */}
      {champion && (
        <section aria-label="Nhà vô địch" className="atlas-band flex items-center gap-3 rounded-2xl p-4">
          <Trophy className="h-8 w-8 shrink-0 text-red-500" aria-hidden />
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider">Nhà vô địch</p>
            <p className="break-words text-lg font-bold leading-snug">{champion.name}</p>
            {champion.club && <p className="truncate text-xs text-slate-400">{champion.club}</p>}
          </div>
        </section>
      )}
      {view === "tree" ? <Tree bracket={bracket} {...actions} /> : <TableView bracket={bracket} {...actions} />}
      {bracket.thirdPlace && <ThirdPlace match={bracket.thirdPlace} {...actions} />}
    </div>
  );
}

function ThirdPlace({ match, canScore, canCorrect, onCorrect }: { match: Match } & BracketActionProps) {
  const winner = match.winner ? match[match.winner] : null;
  const loser = match.winner ? match[match.winner === "a" ? "b" : "a"] : null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-surface p-4" aria-label="Tranh hạng Ba–Tư">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold text-slate-900"><Medal className="h-5 w-5 text-primary" aria-hidden />Tranh hạng Ba–Tư</h3>
        <StatusBadge status={match.status} called={Boolean(match.calledAt)} />
      </header>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {(["a", "b"] as const).map((side, i) => (
          <div key={side} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className={match[side] ? "font-semibold text-slate-900" : "italic text-slate-500"}>
              {match[side]?.name ?? `Chờ đội thua bán kết ${i + 1}`}{match[side]?.disqualified && <DqBadge />}
            </span>
            {winner && match.winner === side && <span className="font-bold text-primary">Hạng Ba</span>}
            {loser && !loser.disqualified && match.winner !== side && <span className="font-bold text-slate-600">Hạng Tư</span>}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {match.court && <span>Sân {matchCourt(match)}</span>}
          {match.scheduledAt && <span>{fmtTime(match.scheduledAt)}</span>}
          {match.games.length > 0 && <span className="tabular font-bold">{scoreLine(match)}</span>}
          {match.status === "cancelled" && <span>Không trao hạng Ba–Tư.</span>}
        </div>
        <MatchActions m={match} canScore={canScore} canCorrect={canCorrect} onCorrect={onCorrect} />
      </div>
    </section>
  );
}

/* ───────────────────────────── Dạng cây ───────────────────────────── */

function Tree({ bracket, canScore, canCorrect, onCorrect }: { bracket: Bracket } & BracketActionProps) {
  const { no, feeder } = numbering(bracket);
  const rounds = bracket.rounds;
  const n1 = rounds[0]?.matches.length ?? 0;
  const slot = H + GAP_Y;
  const height = n1 * slot;
  const colX = (ri: number) => ri * (W + COL_GAP);
  const top = (ri: number, i: number) => (i + 0.5) * 2 ** ri * slot - H / 2;
  const final = rounds[rounds.length - 1]?.matches[0];
  const champion = final?.winner ? final[final.winner] : null;
  const width = colX(rounds.length) + W;

  // Đường nối: từ mép phải trận → giữa cột → mép trái trận vòng sau. Nhánh của đội thắng: đỏ + nét dày.
  const paths: { d: string; won: boolean }[] = [];
  rounds.forEach((r, ri) => r.matches.forEach((m, i) => {
    const x1 = colX(ri) + W;
    const y1 = top(ri, i) + H / 2;
    const x2 = ri + 1 < rounds.length ? colX(ri + 1) : colX(rounds.length);
    const y2 = ri + 1 < rounds.length ? top(ri + 1, Math.floor(i / 2)) + H / 2 : y1;
    const xm = x1 + COL_GAP / 2;
    paths.push({ d: `M${x1} ${y1} H${xm} V${y2} H${x2}`, won: Boolean(m.winner) });
  }));

  return (
    <div className="atlas-bleed overflow-x-auto pb-4" tabIndex={0} role="region" aria-label="Cây thi đấu loại trực tiếp, cuộn ngang để xem hết các vòng">
      <div className="relative" style={{ width, height: height + HEAD }}>
        {rounds.map((r, ri) => (
          <h3 key={r.round} className="headline absolute text-lg" style={{ left: colX(ri), top: 0, width: W }}>
            <span className="atlas-alert">/</span> {r.label}
          </h3>
        ))}
        <h3 className="headline absolute text-lg" style={{ left: colX(rounds.length), top: 0, width: W }}>
          <span className="atlas-alert">/</span> Vô địch
        </h3>

        <svg className="pointer-events-none absolute left-0" style={{ top: HEAD }} width={width} height={height} aria-hidden>
          {paths.filter((p) => !p.won).map((p, k) => <path key={`n${k}`} d={p.d} fill="none" stroke="var(--color-slate-400)" strokeWidth={2} />)}
          {paths.filter((p) => p.won).map((p, k) => <path key={`w${k}`} d={p.d} fill="none" stroke="var(--color-primary)" strokeWidth={3} />)}
        </svg>

        <ol>
          {rounds.map((r, ri) => r.matches.map((m, i) => (
            <li key={m.id} className="absolute" style={{ left: colX(ri), top: HEAD + top(ri, i), width: W, height: H }}>
              <TreeCard m={m} no={no.get(m.id)} roundLabel={r.label}
                tbdA={feeder(ri, i, "a")} tbdB={feeder(ri, i, "b")}
                canScore={canScore} canCorrect={canCorrect} onCorrect={onCorrect} />
            </li>
          )))}
          <li className="absolute" style={{ left: colX(rounds.length), top: HEAD + top(rounds.length - 1, 0), width: W, height: H }}>
            <div className={`flex h-full items-center gap-3 rounded-2xl p-4 ${champion ? "atlas-band" : "border-2 border-dashed border-slate-200 bg-surface text-slate-400"}`}>
              <Trophy className={`w-8 h-8 shrink-0 ${champion ? "text-red-500" : ""}`} aria-hidden />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider">{champion ? "Nhà vô địch" : "Chưa xác định"}</p>
                {champion && <p className="font-bold leading-snug break-words">{champion.name}</p>}
                {champion?.club && <p className="truncate text-xs text-slate-400">{champion.club}</p>}
              </div>
            </div>
          </li>
        </ol>
      </div>
    </div>
  );
}

function TreeCard({ m, no, roundLabel, tbdA, tbdB, canScore, canCorrect, onCorrect }: {
  m: Match; no?: number; roundLabel: string; tbdA: string; tbdB: string;
} & BracketActionProps) {
  const bye = m.status === "bye";
  const live = m.status === "live";
  const row = (side: "a" | "b", tbd: string) => {
    const s = m[side];
    const won = m.winner === side;
    return (
      <div className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${won ? "bg-red-50 font-bold text-slate-900" : "text-slate-700"}`}>
        <span className="flex min-w-0 items-center gap-1.5">
          {won ? <Check className="w-3.5 h-3.5 shrink-0 text-primary" aria-label="Thắng" /> : <span className="w-3.5 shrink-0" aria-hidden />}
          <span className={`leading-tight break-words ${s ? "" : "italic text-slate-400"}`}>{sideName(s, bye ? "—" : tbd)}</span>
          {s?.disqualified && <DqBadge />}
        </span>
        <span className="tabular flex shrink-0 gap-1.5 text-sm">
          {m.games.map((g, k) => <span key={k} className="w-5 text-right">{g[side === "a" ? 0 : 1]}</span>)}
        </span>
      </div>
    );
  };
  const label = bye
    ? `${roundLabel}: ${m.a?.name ?? m.b?.name ?? ""} miễn đấu`
    : `${roundLabel}, trận ${no}: ${sideName(m.a, tbdA)} gặp ${sideName(m.b, tbdB)}. ${m.court ? `Sân ${matchCourt(m)}. ` : ""}${m.scheduledAt ? `${fmtTime(m.scheduledAt)}. ` : ""}${m.games.length ? `Tỉ số ${scoreLine(m)}.` : ""}`;
  return (
    <article aria-label={label}
      className={`flex h-full flex-col justify-between rounded-2xl border bg-surface p-2 shadow-sm ${live ? "border-red-400 ring-2 ring-red-100" : "border-slate-200"} ${bye ? "opacity-60" : ""}`}>
      <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {!bye && <span className="font-bold text-slate-900">Trận {no}</span>}
          {m.court ? <span className="inline-flex items-center gap-0.5 rounded-full bg-surface-2 px-1.5 py-px font-bold text-fg"><MapPin className="w-3 h-3" aria-hidden />Sân {matchCourt(m)}</span> : null}
          {m.scheduledAt ? <span className="tabular truncate">{fmtTime(m.scheduledAt)}</span> : (!bye && !m.court && <span className="truncate text-slate-400">Chưa xếp sân · giờ</span>)}
        </span>
        <StatusBadge status={m.status} called={Boolean(m.calledAt)} />
      </div>
      <div className="space-y-1 text-[13px]">{row("a", tbdA)}{row("b", tbdB)}</div>
      {!bye && (
        <div className="flex min-h-4 items-center justify-between gap-2 px-1 text-[11px]">
          <span className="tabular truncate font-semibold text-slate-500">
            {m.status === "walkover" ? "Thắng W.O." : m.games.length > 0 ? scoreLine(m) : ""}
          </span>
          <MatchActions m={m} canScore={canScore} canCorrect={canCorrect} onCorrect={onCorrect} compact />
        </div>
      )}
    </article>
  );
}

/* ───────────────────────────── Dạng bảng ───────────────────────────── */

function TableView({ bracket, canScore, canCorrect, onCorrect }: { bracket: Bracket } & BracketActionProps) {
  const { no, feeder } = numbering(bracket);
  const rows = bracket.rounds.flatMap((r, ri) => r.matches.map((m, i) => ({ r, m, ri, i }))).filter((x) => x.m.status !== "bye");
  const team = (m: Match, side: "a" | "b", tbd: string) => {
    const s = m[side];
    const won = m.winner === side;
    return (
      <span className={`inline-flex items-center gap-1.5 ${won ? "font-bold text-slate-900" : s ? "text-slate-700" : "italic text-slate-400"}`}>
        {won && <Check className="w-4 h-4 text-primary" aria-label="Thắng" />}
        {sideName(s, tbd)}{s?.disqualified && <DqBadge />}
      </span>
    );
  };

  return (
    <>
      {/* Màn hình rộng: bảng */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-100 bg-surface shadow-sm md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">Các trận loại trực tiếp: sân, giờ, tỉ số</caption>
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3">Trận</th>
              <th scope="col" className="py-3 pr-3">Vòng</th>
              <th scope="col" className="py-3 pr-3">Đội 1</th>
              <th scope="col" className="py-3 pr-3 text-center">Tỉ số</th>
              <th scope="col" className="py-3 pr-3">Đội 2</th>
              <th scope="col" className="py-3 pr-3">Sân</th>
              <th scope="col" className="py-3 pr-3">Giờ</th>
              <th scope="col" className="py-3 pr-3">Trạng thái</th>
              <th scope="col" className="py-3 pr-4"><span className="sr-only">Thao tác</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, m, ri, i }) => (
              <tr key={m.id} className={`border-t border-slate-100 ${m.status === "live" ? "bg-red-50/60" : ""}`}>
                <th scope="row" className="px-4 py-3 text-left font-bold text-slate-900">{no.get(m.id)}</th>
                <td className="py-3 pr-3 text-slate-600">{r.label}</td>
                <td className="py-3 pr-3">{team(m, "a", feeder(ri, i, "a"))}</td>
                <td className="tabular py-3 pr-3 text-center font-semibold">{scoreLine(m) || "—"}</td>
                <td className="py-3 pr-3">{team(m, "b", feeder(ri, i, "b"))}</td>
                <td className="py-3 pr-3">{m.court ? <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-bold text-fg">Sân {matchCourt(m)}</span> : <span className="text-slate-400">—</span>}</td>
                <td className="tabular py-3 pr-3 text-slate-600">{m.scheduledAt ? fmtTime(m.scheduledAt) : "—"}</td>
                <td className="py-3 pr-3"><StatusBadge status={m.status} called={Boolean(m.calledAt)} /></td>
                <td className="py-3 pr-4 text-right"><MatchActions m={m} canScore={canScore} canCorrect={canCorrect} onCorrect={onCorrect} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Màn hình hẹp: thẻ (không cuộn ngang) */}
      <ol className="space-y-3 md:hidden">
        {rows.map(({ r, m, ri, i }) => (
          <li key={m.id} className={`rounded-2xl border bg-surface p-4 shadow-sm ${m.status === "live" ? "border-red-300 ring-2 ring-red-100" : "border-slate-100"}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span><strong className="text-slate-900">Trận {no.get(m.id)}</strong> · {r.label}</span>
              <StatusBadge status={m.status} called={Boolean(m.calledAt)} />
            </div>
            <div className="space-y-1 text-sm">
              <div>{team(m, "a", feeder(ri, i, "a"))}</div>
              <div>{team(m, "b", feeder(ri, i, "b"))}</div>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
              <div><dt className="text-slate-500">Sân</dt><dd className="font-bold text-slate-900">{m.court ?? "—"}</dd></div>
              <div><dt className="text-slate-500">Giờ</dt><dd className="tabular font-bold text-slate-900">{m.scheduledAt ? fmtTime(m.scheduledAt) : "—"}</dd></div>
              <div><dt className="text-slate-500">Tỉ số</dt><dd className="tabular font-bold text-slate-900">{scoreLine(m) || "—"}</dd></div>
            </dl>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <MatchActions m={m} canScore={canScore} canCorrect={canCorrect} onCorrect={onCorrect} />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
