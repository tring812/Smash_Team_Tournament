"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, CalendarClock, CircleHelp, ClipboardList, ListOrdered, MapPin, Plus, Smartphone, Trophy } from "lucide-react";
import { api } from "./lib/api";
import type { TournamentSummary } from "./lib/types";
import { homeTournamentView, sortTournaments, type TournamentFilter } from "./lib/tournamentOrder";
import { CardSkeleton, EmptyState, Notice } from "./components/ui";
import { DeletedTournaments } from "./components/DeletedTournaments";

const STATUS = {
  draft: "Nháp",
  published: "Sắp diễn ra",
  ongoing: "Đang diễn ra",
  completed: "Đã kết thúc",
} satisfies Record<TournamentSummary["status"], string>;
const dateFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "full" });
const FILTERS: TournamentFilter[] = ["all", "ongoing", "published", "completed", "draft"];

const SHORTCUTS = [
  { href: "#tournaments", icon: Trophy, label: "Danh sách giải" },
  { href: "#features", icon: CalendarClock, label: "Lịch theo sân" },
  { href: "#results-guide", icon: ListOrdered, label: "Kết quả" },
  { href: "#faq", icon: CircleHelp, label: "Hỏi đáp" },
];

const FEATURES = [
  { icon: CalendarClock, title: "Xem lịch theo sân", desc: "Kiểm tra giờ thi đấu, sân và đối thủ của từng trận." },
  { icon: ListOrdered, title: "Tra bảng và nhánh đấu", desc: "Xem thứ hạng vòng bảng và theo dõi các cặp đấu ở vòng loại trực tiếp." },
  { icon: Smartphone, title: "Theo dõi tỉ số", desc: "Xem điểm cập nhật từng pha trên điện thoại khi trọng tài ghi điểm." },
];

const FAQ = [
  { title: "Xem giờ và sân thi đấu ở đâu?", answer: "Chọn giải trong Danh sách giải, rồi mở tab Lịch thi đấu. Bạn có thể xem theo giờ, theo sân hoặc dạng bảng." },
  { title: "Làm sao để tìm lịch của một VĐV?", answer: "Mở giải, nhập tên vào ô tìm VĐV và chọn đúng người. Hồ sơ VĐV hiển thị các trận và bảng đấu liên quan." },
  { title: "Có cần đăng nhập để xem giải không?", answer: "Không. Khán giả có thể xem lịch, bảng đấu, nhánh loại trực tiếp và tỉ số của các giải đã công bố." },
];

function AtlasLink({ href, children, light = false }: { href: string; children: ReactNode; light?: boolean }) {
  const content = <><span><ArrowUpRight className="size-4" aria-hidden /></span><span>{children}</span></>;
  const className = `atlas-action${light ? " atlas-action-light" : ""}`;
  return href.startsWith("#")
    ? <a href={href} className={className}>{content}</a>
    : <Link href={href} className={className}>{content}</Link>;
}

function TournamentBadge({ status }: { status: TournamentSummary["status"] }) {
  return <span className="atlas-badge" data-status={status}>{STATUS[status]}</span>;
}

function TournamentDetails({ tournament }: { tournament: TournamentSummary }) {
  return (
    <div className="atlas-meta space-y-1.5 text-sm">
      <p className="flex items-start gap-2">
        <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden />
        <time dateTime={tournament.starts_at}>{dateFmt.format(new Date(tournament.starts_at))}</time>
      </p>
      {tournament.venue && <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{tournament.venue}</span></p>}
    </div>
  );
}

export default function HomePage() {
  const [items, setItems] = useState<TournamentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TournamentFilter>("all");

  const loadList = () => api<TournamentSummary[]>("/tournaments")
    .then((ts) => { setItems(sortTournaments(ts)); setError(null); })
    .catch((e: Error) => setError(e.message));
  useEffect(() => { void loadList(); }, []);

  const { featured, visible, showDraft } = homeTournamentView(items ?? [], filter);
  const filters = FILTERS.filter((key) => key !== "draft" || showDraft);
  const featuredHref = featured ? `/t/${featured.slug}` : "#tournaments";
  const isReferee = Boolean(items?.some((t) => t.is_referee));

  return (
    <>
      <section aria-labelledby="hero-title" className="atlas-hero atlas-glow">
        <div className="atlas-wrap">
          {isReferee && (
            <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-primary/50 bg-surface/95 p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="atlas-tag mb-1">[ Quyền Trọng tài ]</p>
                <p className="text-sm font-bold text-white sm:text-base">Bạn đang đăng nhập với vai trò Trọng tài</p>
                <p className="mt-0.5 text-xs text-slate-500">Mở danh sách trận được phân công hoặc trận vừa gọi vào sân để bắt đầu chấm điểm.</p>
              </div>
              <Link href="/ref" className="atlas-band-button w-full shrink-0 justify-center sm:w-auto" data-primary="true">
                <ClipboardList className="size-4 shrink-0" aria-hidden />
                Vào Bàn trọng tài
                <ArrowUpRight className="size-4 shrink-0" aria-hidden />
              </Link>
            </div>
          )}
          <div className="atlas-intro">
            <p className="atlas-tag">{featured ? "[ Giải nổi bật ]" : "[ Giải cầu lông ]"}</p>
            <h1 id="hero-title" className="atlas-tournament-name">{featured?.name ?? "Giải cầu lông Smash Team"}</h1>
            <AtlasLink href={featuredHref}>{featured ? "Vào giải đấu" : "Xem các giải đấu"}</AtlasLink>
          </div>
          <p className="atlas-wordmark" aria-hidden="true">Smash Team</p>
          <p className="atlas-ticker"><span>Lịch đấu</span><span aria-hidden>·</span><span>Bảng đấu</span><span aria-hidden>·</span><span>Loại trực tiếp</span><span aria-hidden>·</span><span>Tỉ số</span></p>
        </div>
      </section>

      <nav aria-label="Khám phá giải đấu" className="atlas-shortcuts">
        <ul className="atlas-wrap grid grid-cols-2 md:grid-cols-4">
          {SHORTCUTS.map(({ href, icon: Icon, label }) => (
            <li key={href}><a href={href}><Icon className="size-4 shrink-0" aria-hidden />{label}<ArrowUpRight className="atlas-shortcut-arrow size-3.5 shrink-0" aria-hidden /></a></li>
          ))}
        </ul>
      </nav>

      <section id="tournaments" aria-labelledby="list-h" className="atlas-section">
        <div className="atlas-wrap">
          <div className="atlas-section-head">
            <p className="atlas-tag">[ Danh sách giải ]</p>
            <div>
              <h2 id="list-h" className="atlas-heading">Các giải đấu</h2>
              <p className="atlas-meta mt-3">Chọn giải để xem lịch, bảng đấu và nhánh loại trực tiếp.</p>
            </div>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {items === null && !error && <div className="atlas-skeleton"><p role="status" className="sr-only">Đang tải danh sách giải</p><CardSkeleton rows={2} /></div>}
          {items?.length === 0 && <div className="atlas-empty"><EmptyState icon={<CalendarClock className="size-8" />} title="Chưa có giải nào được công bố" /></div>}
          {items && items.length > 0 && (
            <>
              <div role="group" aria-label="Lọc giải theo trạng thái" className="atlas-filters">
                {filters.map((key) => (
                  <button key={key} type="button" aria-pressed={filter === key} aria-controls="tournament-results" onClick={() => setFilter(key)}>
                    {key === "all" ? "Tất cả" : STATUS[key]}
                  </button>
                ))}
              </div>
              <p role="status" className="sr-only">{visible.length} giải đấu</p>
              <div id="tournament-results">
                {visible.length === 0 ? <div className="atlas-empty"><EmptyState title="Không có giải ở trạng thái này" desc="Chọn trạng thái khác để xem thêm giải." /></div> : (
                  <ul className="atlas-work-grid">
                    {visible.map((tournament) => (
                      <li key={tournament.id} className="min-w-0">
                        <Link href={`/t/${tournament.slug}`} className="atlas-work">
                          <div className="mb-8 flex items-start justify-between gap-3">
                            <TournamentBadge status={tournament.status} />
                            <ArrowUpRight className="atlas-work-arrow size-5 shrink-0" aria-hidden />
                          </div>
                          <div className="mt-auto">
                            <h3 className="mb-3 text-2xl font-medium tracking-tight wrap-anywhere sm:text-3xl">{tournament.name}</h3>
                            <TournamentDetails tournament={tournament} />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
          <div className="text-foreground not-empty:mt-8"><DeletedTournaments onRestored={() => void loadList()} /></div>
        </div>
      </section>

      <section id="features" aria-labelledby="features-title" className="atlas-section">
        <div className="atlas-wrap">
          <div className="atlas-section-head">
            <p className="atlas-tag">[ Hướng dẫn khán giả ]</p>
            <h2 id="features-title" className="atlas-heading">Từ vòng bảng<br />đến chung kết</h2>
          </div>
          <ol className="atlas-step-grid">
            {FEATURES.map(({ icon: Icon, title, desc }, index) => (
              <li key={title} className="atlas-step" id={index === 1 ? "results-guide" : undefined}>
                <div className="atlas-step-top"><Icon className="size-6" aria-hidden /><span aria-hidden>0{index + 1}</span></div>
                <div><h3 className="mb-2 text-xl font-semibold tracking-tight">{title}</h3><p className="text-sm leading-6">{desc}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="faq" aria-labelledby="faq-title" className="atlas-section">
        <div className="atlas-wrap atlas-faq">
          <div>
            <p className="atlas-tag mb-4">[ Hỏi đáp ]</p>
            <h2 id="faq-title" className="atlas-heading">Câu hỏi<br />thường gặp</h2>
          </div>
          <div>
            {FAQ.map(({ title, answer }) => (
              <details key={title} className="atlas-faq-item group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium [&::-webkit-details-marker]:hidden">
                  {title}<Plus className="atlas-work-arrow size-5 shrink-0 group-open:rotate-45" aria-hidden />
                </summary>
                <p className="atlas-meta pb-4 pr-8 text-sm leading-6">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="cta-title" className="atlas-cta atlas-glow">
        <div className="atlas-wrap">
          <h2 id="cta-title" className="atlas-heading mb-6 text-balance">Tìm trận tiếp theo</h2>
          <AtlasLink href="#tournaments" light>Xem các giải đấu</AtlasLink>
        </div>
      </section>
    </>
  );
}
