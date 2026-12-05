"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, MapPin, Megaphone, Radio, RefreshCw } from "lucide-react";
import { api, loginUrl } from "../lib/api";
import { usePoll } from "../lib/usePoll";
import { makeMatcher } from "../lib/playerSearch";
import type { Match, Viewer } from "../lib/types";
import { Button, EmptyState, Notice, PageHeader, SearchBox } from "../components/ui";
import { MatchCard } from "../components/MatchViews";
import { matchCourt } from "../lib/match";

type QueueFilter = "all" | "urgent" | `court:${number}`;

/** Hàng đợi trọng tài: chỉ hiện trận BTC đã phân công cho mình (gán riêng trận hoặc phụ trách sân). */
export default function RefereeQueuePage() {
  const q = usePoll((signal) => api<Match[]>("/referee/queue", { signal }), [], 10_000);
  // Người kiêm VĐV: trận mình thi đấu — được gọi ra sân thì nhắc ngay trên bàn trọng tài.
  const mine = usePoll((signal) => api<Match[]>("/referee/my-matches", { signal }), [], 10_000);
  // Tài khoản gắn hồ sơ VĐV (BTC tick "Kiêm trọng tài") — không phụ thuộc còn trận hay giải đã công bố.
  const meQ = usePoll((signal) => api<{ user: Viewer | null }>("/me", { signal }), [], 0);
  const eyebrow = meQ.data?.user?.isAthlete || mine.data?.length ? "Trọng tài / Vận động viên" : "Trọng tài";
  const header = <PageHeader variant="atlas" eyebrow={eyebrow} title="Bàn trọng tài" desc="Chỉ hiện các trận BTC đã phân công cho bạn. Bấm thẳng vào thẻ trận để chấm điểm." />;
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [query, setQuery] = useState("");

  const matches = useMemo(() => q.data ?? [], [q.data]);
  const isUrgent = (m: Match) => m.status === "live" || Boolean(m.calledAt);
  const courts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const m of matches) {
      if (m.court !== null) counts.set(m.court, (counts.get(m.court) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a - b);
  }, [matches]);

  const urgentCount = useMemo(() => matches.filter(isUrgent).length, [matches]);
  const visible = useMemo(() => {
    const matcher = makeMatcher(query);
    const byText = matcher
      ? matches.filter((m) => matcher.test(`${m.category.code} ${m.a?.code ?? ""} ${m.b?.code ?? ""} ${m.a?.name ?? ""} ${m.b?.name ?? ""} ${m.groupName ? `bảng ${m.groupName}` : ""} ${m.roundLabel} ${m.court ? `sân ${matchCourt(m)}` : ""}`))
      : matches;
    if (filter === "urgent") return byText.filter(isUrgent);
    if (filter.startsWith("court:")) {
      const c = Number(filter.slice(6));
      return byText.filter((m) => m.court === c);
    }
    return byText;
  }, [matches, filter, query]);

  const urgentRows = useMemo(() => (filter === "all" ? visible.filter(isUrgent) : []), [visible, filter]);
  const laterRows = useMemo(() => (filter === "all" ? visible.filter((m) => !isUrgent(m)) : visible), [visible, filter]);

  if (q.error) {
    return (
      <>
        {header}
        <div className="py-8 text-center space-y-4">
          <Notice kind="error">{q.error}</Notice>
          <Link href={loginUrl("/ref")} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-bold text-on-primary">
            Đăng nhập
          </Link>
        </div>
      </>
    );
  }

  const renderCard = (m: Match, highlight = false) => (
    <li key={m.id}>
      <Link href={`/ref/${m.id}`}
        className="group block rounded-xl outline-offset-4 active:scale-[0.99] transition-transform"
        aria-label={`Nhập điểm: ${m.a?.name} gặp ${m.b?.name}`}>
        <MatchCard m={m} hideSheet />
        <div className={`-mt-1 flex items-center justify-between rounded-b-xl border border-t-0 px-4 py-2.5 text-xs font-bold ${highlight ? "border-primary bg-primary text-on-primary" : "border-line-soft bg-surface-2 text-primary"}`}>
          <span className="flex items-center gap-1.5">
            {m.court && (
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${highlight ? "bg-black/20 text-on-primary" : "bg-black/40 text-white"}`}>
                <MapPin className="h-3 w-3" aria-hidden />Sân {matchCourt(m)}
              </span>
            )}
            <span>{m.status === "live" ? "Tiếp tục chấm điểm" : m.calledAt ? "Bắt đầu chấm ngay" : "Mở bàn điểm"}</span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </div>
      </Link>
    </li>
  );

  const myMatches = mine.data ?? [];
  const myCalled = myMatches.filter(isUrgent);
  const mySection = myMatches.length > 0 && (
    <section aria-labelledby="ref-mine-h" className="space-y-2.5">
      {myCalled.map((m) => (
        <p key={m.id} role="alert" className="flex items-start gap-2 rounded-xl border border-primary bg-primary px-4 py-3 text-sm font-bold text-on-primary">
          <Megaphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0">
            {m.status === "live" ? "Trận của bạn đang đánh" : "Bạn được gọi ra thi đấu"}{m.court ? ` ở sân ${matchCourt(m)}` : ""}. Bạn không chấm trận khác trong lúc thi đấu — báo BTC nếu đang cầm còi.
          </span>
        </p>
      ))}
      <h2 id="ref-mine-h" className="text-xs font-bold uppercase tracking-wider text-muted">Trận bạn thi đấu ({myMatches.length})</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {myMatches.slice(0, 4).map((m) => <li key={m.id}><MatchCard m={m} hideSheet /></li>)}
      </ul>
    </section>
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      {header}
      {mySection}
      {!q.data ? (
        <p className="text-sm text-muted">Đang tải danh sách trận…</p>
      ) : matches.length === 0 ? (
        <div className="atlas-empty space-y-4 pb-6 text-center">
          <EmptyState
            title="Chưa có trận nào được phân công cho bạn"
            desc="BTC sẽ chọn trọng tài cho từng trận đấu. Khi trận được phân công cho bạn, thẻ trận sẽ hiện ngay tại đây."
          />
          <Button variant="outline" onClick={() => void q.refresh()} className="min-h-11">
            <RefreshCw className="h-4 w-4" aria-hidden />Làm mới danh sách
          </Button>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Lọc nhanh theo sân hoặc trạng thái" className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}
              className={`min-h-11 shrink-0 cursor-pointer rounded-full px-3.5 text-xs font-bold transition-colors ${filter === "all" ? "bg-primary text-on-primary" : "border border-line bg-surface text-slate-500"}`}>
              Tất cả ({matches.length})
            </button>
            {urgentCount > 0 && (
              <button type="button" aria-pressed={filter === "urgent"} onClick={() => setFilter("urgent")}
                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors ${filter === "urgent" ? "bg-primary text-on-primary" : "border border-red-300/40 bg-red-50 text-red-700"}`}>
                <Radio className="h-3.5 w-3.5" aria-hidden />Cần chấm ngay ({urgentCount})
              </button>
            )}
            {courts.map(([c, count]) => {
              const key: QueueFilter = `court:${c}`;
              return (
                <button key={c} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className={`min-h-11 shrink-0 cursor-pointer rounded-full px-3.5 text-xs font-bold transition-colors ${filter === key ? "bg-primary text-on-primary" : "border border-line bg-surface text-slate-500"}`}>
                  Sân {matchCourt(matches.find((m) => m.court === c) ?? { court: c })} ({count})
                </button>
              );
            })}
          </div>

          <SearchBox value={query} onChange={setQuery} label="Tìm trận được phân công" placeholder="Mã đội (MS-A1), tên VĐV, nội dung, sân…"
            shown={visible.length} total={matches.length} />
          {visible.length === 0 && <p className="py-4 text-center text-sm text-muted">Không có trận khớp bộ lọc.</p>}

          {urgentRows.length > 0 && (
            <section aria-labelledby="ref-urgent-h" className="space-y-2.5">
              <h2 id="ref-urgent-h" className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-primary">
                <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden />Cần chấm ngay ({urgentRows.length})
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {urgentRows.map((m) => renderCard(m, true))}
              </ul>
            </section>
          )}

          {laterRows.length > 0 && (
            <section aria-labelledby="ref-later-h" className="space-y-2.5">
              {urgentRows.length > 0 && (
                <h2 id="ref-later-h" className="text-xs font-bold uppercase tracking-wider text-muted">
                  Các trận khác ({laterRows.length})
                </h2>
              )}
              <ul className="grid gap-3 sm:grid-cols-2">
                {laterRows.map((m) => renderCard(m, filter === "urgent" || isUrgent(m)))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
