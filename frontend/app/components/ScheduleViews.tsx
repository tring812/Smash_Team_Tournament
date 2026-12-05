"use client";

import { LayoutGrid, MapPin } from "lucide-react";
import type { Match } from "../lib/types";
import type { Projection } from "../lib/projection";
import { MatchCard } from "./MatchViews";
import { EmptyState } from "./ui";
import { courtName } from "../lib/match";

/** Giờ dự kiến theo diễn biến thực tế (lib/projection), theo id trận. */
type Eta = Map<string, Projection> | undefined;

const vnDate = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long", day: "2-digit", month: "2-digit" });
const vnTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
/** Khoá ngày theo giờ Việt Nam, dùng để lọc theo ngày thi đấu. */
export const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(iso));
export const dayLabel = (iso: string) => vnDate.format(new Date(iso));

function groupBySlot(matches: Match[]) {
  const map = new Map<string, Match[]>();
  for (const m of matches) {
    if (!m.scheduledAt) continue;
    map.set(m.scheduledAt, [...(map.get(m.scheduledAt) ?? []), m]);
  }
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Trận đã đấu / huỷ / miễn đấu không còn là "chưa xếp lịch" (đánh không qua lưới lịch thì xem ở kết quả). */
const PLAYED = new Set(["finished", "walkover", "cancelled", "bye"]);

function Unscheduled({ matches }: { matches: Match[] }) {
  const list = matches.filter((m) => !m.scheduledAt && !PLAYED.has(m.status));
  if (!list.length) return null;
  return (
    <section className="mt-8">
      <h3 className="atlas-muted mb-3 text-sm font-bold uppercase tracking-wide">Chưa xếp lịch ({list.length})</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map((m) => <MatchCard key={m.id} m={m} />)}</div>
    </section>
  );
}

/** Theo sân: cột = sân, hàng = khung giờ — đọc như bảng phân sân dán tại nhà thi đấu. */
export function CourtView({ matches, courts, eta }: { matches: Match[]; courts: number; eta?: Eta }) {
  const slots = groupBySlot(matches);
  // Chỉ các sân có trận trong lịch đang xem: sân trống cả ngày chỉ tốn chỗ (nhất là trên điện thoại).
  const used = new Set(slots.flatMap(([, ms]) => ms.map((m) => m.court ?? 0)).filter((c) => c > 0));
  const cols = Array.from({ length: Math.max(courts, ...used) }, (_, i) => i + 1).filter((c) => used.has(c));
  if (!slots.length) return <div className="atlas-empty"><EmptyState icon={<LayoutGrid className="w-10 h-10" />} title="Chưa có trận nào được xếp sân" /></div>;
  return (
    <>
      <div className="atlas-bleed overflow-x-auto pb-2" tabIndex={0} role="region" aria-label="Lịch theo sân, cuộn ngang để xem các sân">
        <table className="w-full min-w-max border-separate border-spacing-2 text-sm">
          <caption className="sr-only">Lịch thi đấu theo sân và khung giờ</caption>
          <thead>
            <tr>
              <th scope="col" className="atlas-muted w-20 text-left text-xs font-bold uppercase">Giờ</th>
              {cols.map((c) => (
                <th key={c} scope="col" className="atlas-filter min-w-56 rounded-xl border px-3 py-2 text-left">
                  <span className="inline-flex items-center gap-1.5"><MapPin className="w-4 h-4 text-red-500" aria-hidden />Sân {courtName(matches[0]?.courtLabels, c)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map(([time, ms]) => (
              <tr key={time}>
                <th scope="row" className="tabular align-top pt-3 text-left font-bold">
                  {vnTime.format(new Date(time))}
                  <span className="atlas-muted block text-[11px] font-normal">{dayKey(time).slice(5).split("-").reverse().join("/")}</span>
                </th>
                {cols.map((c) => {
                  const m = ms.find((x) => x.court === c);
                  return (
                    <td key={c} className="align-top">
                      {m ? <MatchCard m={m} eta={eta?.get(m.id)} /> : <div className="h-full min-h-20 rounded-2xl border border-dashed border-(--atlas-control-line)" aria-label="Sân trống" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Unscheduled matches={matches} />
    </>
  );
}
