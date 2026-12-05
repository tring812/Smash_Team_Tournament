"use client";

import { useState } from "react";
import { ScrollText } from "lucide-react";
import { api, fmtTime } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { makeMatcher } from "../../../../lib/playerSearch";
import type { TournamentEvent } from "../../../../lib/types";
import { Card, CardSkeleton, EmptyState, PageHeader, SearchBox } from "../../../../components/ui";
import { ACTION_LABEL, describeEvent, useAdmin } from "../AdminContext";

const TONE: Partial<Record<TournamentEvent["action"], string>> = {
  disqualify: "bg-red-600 text-white", reinstate: "bg-emerald-50 text-emerald-700", redraw: "bg-amber-50 text-amber-800",
};

export default function LogPage() {
  const { t, version } = useAdmin();
  const events = usePoll((s) => api<TournamentEvent[]>(`/tournaments/${t.id}/events`, { signal: s }), [t.id, version], 60_000);
  const [query, setQuery] = useState("");
  const matcher = makeMatcher(query);
  const all = events.data ?? [];
  const shown = matcher ? all.filter((ev) => matcher.test(`${ACTION_LABEL[ev.action]} ${ev.category_code ?? ""} ${describeEvent(ev, t.court_labels)} ${ev.actor}`)) : all;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Quản lý giải" title="Nhật ký thao tác" desc="Mọi lần bốc thăm, truất quyền, sửa đội, xếp lịch và sửa kết quả. Không thể sửa hay xoá nhật ký." />
      {all.length > 0 && (
        <SearchBox value={query} onChange={setQuery} label="Tìm trong nhật ký" placeholder="Thao tác, nội dung, tên VĐV, người làm…"
          shown={shown.length} total={all.length} />
      )}
      <Card>
        {!events.data ? <div className="p-5"><CardSkeleton /></div> : events.data.length === 0 ? (
          <EmptyState icon={<ScrollText className="w-10 h-10" />} title="Chưa có thao tác nào" />
        ) : shown.length === 0 ? <p className="p-5 text-center text-sm text-slate-500">Không có thao tác khớp từ khoá.</p> : (
          <ol className="divide-y divide-slate-100">
            {shown.map((ev) => (
              <li key={ev.id} className="flex flex-col gap-1.5 px-4 py-3.5 text-sm sm:flex-row sm:flex-wrap sm:items-start sm:gap-x-4 sm:px-5 sm:py-4">
                <div className="flex flex-wrap items-center gap-2 sm:contents">
                  <span className="tabular text-xs sm:text-sm sm:w-28 shrink-0 text-slate-500">{fmtTime(ev.created_at)}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[ev.action] ?? "bg-surface-2 text-fg"}`}>{ACTION_LABEL[ev.action]}</span>
                  {ev.category_code && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold">{ev.category_code}</span>}
                </div>
                <span className="min-w-0 flex-1 text-slate-700">{describeEvent(ev, t.court_labels)}</span>
                <span className="text-xs sm:text-sm text-slate-400">— {ev.actor}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
