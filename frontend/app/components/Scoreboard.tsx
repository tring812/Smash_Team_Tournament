"use client";

import { useEffect, useRef, useState } from "react";
import type { Game, Match, Side } from "../lib/types";
import { courtName } from "../lib/match";

/** Bên đang giao cầu: người giao của sự kiện biên bản cuối (máy chủ tính); chưa có biên bản → không biết. */
export function servingSide(m: Match): "a" | "b" | null {
  const rs = m.rallies ?? [];
  for (const r of [...rs].reverse()) {
    if (r.server) return r.server[0] as "a" | "b";
    if (r.type === "point" && r.side) return r.side;
  }
  return null;
}

/** Một bên còn 1 điểm là thắng game hiện tại (tính cả luật cách 2 điểm và điểm trần). */
function gamePointFor(g: Game, i: 0 | 1, pointsToWin: number, maxPoints: number) {
  const me = g[i] + 1;
  const other = g[i === 0 ? 1 : 0];
  return me >= maxPoints || (me >= pointsToWin && me - other >= 2);
}

/** Nhãn "GAME POINT" / "MATCH POINT" khi một bên chỉ còn 1 điểm. */
function pointLabel(m: Match): string | null {
  if (m.status !== "live" || !m.games.length) return null;
  const cur = m.games[m.games.length - 1];
  if (!cur) return null;
  const done = m.games.slice(0, -1);
  const won = [done.filter((g) => g[0] > g[1]).length, done.filter((g) => g[1] > g[0]).length] as const;
  for (const i of [0, 1] as const) {
    if (gamePointFor(cur, i, m.rules.pointsToWin, m.rules.maxPoints)) {
      return won[i] + 1 >= m.rules.gamesToWin ? "MATCH POINT" : "GAME POINT";
    }
  }
  return null;
}

/** "ĐÔI NAM · TỨ KẾT" — tên nội dung + vòng (bảng / vòng loại trực tiếp). */
function tagOf(m: Match) {
  const round = m.stage === "group" ? `BẢNG ${m.groupName ?? ""} · ${m.roundLabel}` : m.roundLabel;
  return `${m.category.name} · ${round}`.toUpperCase();
}

/** Ô điểm nháy khi điểm của bên đó vừa tăng. */
function useFlash(value: number) {
  const prev = useRef(value);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (value > prev.current) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 500);
      prev.current = value;
      return () => clearTimeout(t);
    }
    prev.current = value;
  }, [value]);
  return flash;
}

function Shuttle() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" role="img" aria-label="Đang giao cầu" className="shrink-0">
      <path d="M12 22a4 4 0 0 0 4-4H8a4 4 0 0 0 4 4z" fill="currentColor" />
      <path d="M8 18L5 3l4 2 3-3 3 3 4-2-3 15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

function Row({ side, i, games, serving }: { side: Side | null; i: 0 | 1; games: Game[]; serving: boolean }) {
  const pts = games[games.length - 1]?.[i] ?? 0;
  const flash = useFlash(pts);
  const box = flash ? "bg-[#ffd1d6] text-[#0b0f1a]" : serving ? "bg-[#e11d2e] text-white" : "bg-white text-[#0b0f1a]";
  // Đánh đôi: mỗi VĐV chỉ lấy 2 chữ cuối (đệm + tên) để "A / B" vừa một dòng, vd "Phương Thảo / Thiên Phúc".
  const players = side?.players ?? [];
  const name = players.length > 1
    ? players.map((p) => p.name.trim().split(/\s+/).slice(-2).join(" ")).join(" / ")
    : side?.name ?? "Chưa rõ";
  return (
    <div className="flex h-16 items-stretch border-t border-[#1e2738]">
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 pl-4 pr-3">
        {/* leading-tight: leading-none + truncate cắt dấu chồng của chữ hoa (Ấ, Ồ → Â, Ô) */}
        <div className="truncate text-2xl leading-tight font-extrabold italic uppercase text-white">{name}</div>
        {side?.club && <div className="truncate text-sm font-bold uppercase tracking-[0.08em] text-[#8b9bb4]">{side.club}</div>}
      </div>
      {games.slice(0, -1).map((g, k) => (
        <div key={k} className={`flex w-[34px] items-center justify-center text-xl font-bold tabular-nums ${g[i] > g[i === 0 ? 1 : 0] ? "text-white" : "text-[#56657e]"}`}>{g[i]}</div>
      ))}
      <div className={`ml-1.5 flex w-[104px] items-center justify-center gap-1 pl-2.5 text-[42px] font-extrabold italic tabular-nums transition-colors duration-300 [clip-path:polygon(14px_0,100%_0,100%_100%,0_100%)] ${box}`}>
        {serving && <Shuttle />}
        <span>{pts}</span>
      </div>
    </div>
  );
}

/**
 * KHUNG TỈ SỐ LIVESTREAM (OBS): tên VĐV + CLB/đơn vị (ẩn nếu trống), điểm các game đã xong, điểm game hiện tại.
 * Ô điểm đỏ kèm quả cầu = bên đang giao, ô trắng = bên nhận; ô nháy hồng khi vừa ghi điểm. Rộng cố định 600px.
 * Đánh đôi: mỗi VĐV lấy đệm + tên (2 chữ cuối), chung một dòng.
 */
export function Scoreboard({ match: m, court }: { match: Match; court: number }) {
  const serve = m.status === "live" ? servingSide(m) : null;
  const games: Game[] = m.games.length ? m.games : [[0, 0]];
  const badge = pointLabel(m);
  return (
    <div className="w-[600px] font-display drop-shadow-[0_6px_16px_rgba(0,0,0,0.35)]">
      <div className="flex h-[30px] items-stretch gap-1">
        <div className="flex items-center pr-[22px] pl-3.5 text-lg font-extrabold italic tracking-[0.04em] text-white bg-[#e11d2e] [clip-path:polygon(0_0,100%_0,calc(100%-12px)_100%,0_100%)]">
          <span className="max-w-[360px] truncate">{tagOf(m)}</span>
        </div>
        <div className="flex items-center gap-2 bg-[#0b0f1a] px-5 text-[15px] font-bold tracking-[0.1em] text-[#cbd5e1] [clip-path:polygon(12px_0,100%_0,calc(100%-12px)_100%,0_100%)]">
          {/* Trận mới gọi, chưa bấm Bắt đầu (VĐV đang khởi động) → chưa "LIVE". */}
          <span aria-hidden className={`h-2 w-2 rounded-full ${m.status === "live" ? "bg-[#e11d2e]" : "bg-[#f5b301]"}`} />
          {m.status === "live" ? "LIVE" : "MỜI RA SÂN"} · SÂN {courtName(m.courtLabels, court)}
        </div>
        {badge && (
          <div className="ml-auto flex items-center bg-white px-4 text-base font-extrabold italic tracking-[0.06em] text-[#e11d2e] [clip-path:polygon(12px_0,100%_0,100%_100%,0_100%)]">{badge}</div>
        )}
      </div>
      <div className="mt-1 border-b-[3px] border-[#e11d2e] bg-[#0b0f1a]">
        <Row side={m.a} i={0} games={games} serving={serve === "a"} />
        <Row side={m.b} i={1} games={games} serving={serve === "b"} />
      </div>
    </div>
  );
}
