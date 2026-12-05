"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize, Megaphone } from "lucide-react";
import { api, fmtTime } from "../../../lib/api";
import { usePoll } from "../../../lib/usePoll";
import { useLive } from "../../../lib/useLive";
import { useMatchPatches } from "../../../lib/useMatchPatches";
import { LATE_MINUTES, projectSchedule } from "../../../lib/projection";
import type { Match, Sponsor, Tournament } from "../../../lib/types";
import { fillSponsors } from "../../../lib/sponsorLogo";
import { matchTitle } from "../../../components/MatchViews";
import { shortTeamName } from "../../../lib/playerSearch";
import { courtName, matchCourt } from "../../../lib/match";

const clockFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
const fmtClock = (ms: number) => clockFmt.format(new Date(ms));

/** Thanh nhà tài trợ chạy ngang liên tục: lặp danh sách cho đủ dài rồi nhân đôi, trượt -50% là khớp nối liền mạch. */
const SPONSOR_SECONDS_EACH = 3;

/** Logo nhà tài trợ giữa đầu trang. Logo nằm trên nền sáng vì đa số logo thiết kế cho nền trắng. */
function SponsorStrip({ sponsors }: { sponsors: Sponsor[] }) {
  if (!sponsors.length) return null;
  const set = fillSponsors(sponsors);
  const chip = (s: Sponsor, k: string, hidden: boolean) => (
    <li key={k} aria-hidden={hidden || undefined} className="flex h-14 w-32 shrink-0 items-center justify-center rounded-lg bg-fg p-1.5 lg:h-20 lg:w-40">
      {/* eslint-disable-next-line @next/next/no-img-element -- data URL nhỏ, không qua bộ tối ưu ảnh */}
      <img src={s.logo} alt={hidden ? "" : s.name} title={s.name} className="max-h-full max-w-full object-contain" />
    </li>
  );
  return (
    <section aria-label="Nhà tài trợ" className="sponsor-marquee-mask min-w-0 overflow-hidden max-md:basis-full md:flex-[1_1_0]">
      <ul className="sponsor-marquee flex w-max gap-2 lg:gap-3" style={{ animationDuration: `${set.length * SPONSOR_SECONDS_EACH}s` }}>
        {/* Bản đầu: mỗi nhà tài trợ đọc một lần; phần lặp và bản thứ hai chỉ để hình chạy liền, trình đọc màn hình bỏ qua. */}
        {set.map((s, i) => chip(s, `a${i}`, i >= sponsors.length))}
        {set.map((s, i) => chip(s, `b${i}`, true))}
      </ul>
    </section>
  );
}

/** Điện thoại: mỗi tab 4 sân. */
const COURTS_PER_TAB = 4;
const UPCOMING_TAB = "tv-tab-next";

/**
 * Điện thoại (< 768px): thanh tab dính đầu trang, mỗi tab là một đoạn của trang (Sân 1–4, Sân 5–8…, Trận tiếp theo).
 * Lướt dọc tự dừng ở đầu từng đoạn (scroll-snap, xem atlas.css) và tab đang xem sáng theo vị trí cuộn; bấm tab để nhảy tới.
 * Tab là vị trí cuộn của trang nên dữ liệu trực tiếp cập nhật không làm mất tab đang xem.
 */
function useScrollTabs(ids: string[]) {
  const barRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  // Bấm tab → cuộn mượt qua các tab giữa: khoá cập nhật theo cuộn một lúc để thanh tab không nhấp nháy.
  const lockUntil = useRef(0);
  const key = ids.join("|");
  useEffect(() => {
    const list = key ? key.split("|") : [];
    let raf = 0;
    const update = () => {
      raf = 0;
      const bar = barRef.current;
      if (!bar || bar.offsetParent === null || Date.now() < lockUntil.current) return; // desktop: thanh tab ẩn
      const edge = bar.getBoundingClientRect().bottom + 24;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let i = 0;
      list.forEach((id, k) => { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top <= edge) i = k; });
      setActive(atEnd ? list.length - 1 : i);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(raf); };
  }, [key]);
  // Tab đang xem luôn nằm trong khung thanh tab (khi giải nhiều sân, thanh tab cuộn ngang).
  useEffect(() => {
    const bar = barRef.current, btn = bar?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
    if (bar && btn && (btn.offsetLeft < bar.scrollLeft || btn.offsetLeft + btn.offsetWidth > bar.scrollLeft + bar.clientWidth)) {
      bar.scrollTo({ left: btn.offsetLeft - 16 });
    }
  }, [active]);
  const go = useCallback((i: number) => {
    setActive(i);
    lockUntil.current = Date.now() + 700;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(key.split("|")[i] ?? "")?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }, [key]);
  return { barRef, active, go };
}

/**
 * MÀN HÌNH CHIẾU TẠI NHÀ THI ĐẤU (TV / máy chiếu) — công khai, không cần đăng nhập.
 * Mỗi sân một ô chữ lớn: đang đánh (tỉ số game hiện tại + các game đã xong) hoặc "MỜI RA SÂN" nhấp nháy;
 * dải dưới: các trận sắp tới theo GIỜ DỰ KIẾN (trận trước quá giờ thì trận sau tự lùi, có nhãn "trễ" — lib/projection). Cập nhật tức thì qua SSE, polling 15s dự phòng. Nền tối cố định (dễ đọc từ xa,
 * không chói), độ tương phản chữ ≥ 7:1.
 */
export default function TvPage() {
  const { slug } = useParams<{ slug: string }>();
  const t = usePoll((s) => api<Tournament>(`/tournaments/${encodeURIComponent(slug)}`, { signal: s }), [slug], 300_000);
  // Điểm, gọi sân, dời trận, kết quả → chỉ tải riêng các trận đó (patch); bốc thăm / xếp lịch mới tải lại cả danh sách.
  const { tick, matchEvent, live } = useLive(t.data?.id);
  const cn = (n: number | null | undefined) => courtName(t.data?.court_labels, n);
  const patch = useMatchPatches(matchEvent);
  const matches = usePoll(
    (s) => (t.data ? api<Match[]>(`/tournaments/${t.data.id}/matches`, { signal: s }) : Promise.resolve([])),
    [t.data?.id, tick], live ? 30_000 : 15_000,
  );
  // Nhà tài trợ hiếm đổi: BTC thêm / xoá → sự kiện cấu trúc (tick) tải lại; poll thưa chỉ dự phòng.
  const sponsors = usePoll(
    (s) => (t.data ? api<Sponsor[]>(`/tournaments/${t.data.id}/sponsors`, { signal: s }) : Promise.resolve([])),
    [t.data?.id, tick], 300_000,
  );
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(i); }, []);

  const { courts, upcoming, proj } = useMemo(() => {
    const all = (matches.data ?? []).map(patch).filter((m) => m.status !== "bye" && m.status !== "cancelled");
    const proj = projectSchedule(all, now.getTime(), t.data?.slot_minutes ?? 30);
    const at = (m: Match) => proj.get(m.id)?.start ?? Infinity;
    const n = Math.max(t.data?.courts ?? 0, ...all.map((m) => m.court ?? 0));
    const onCourt = (c: number) => all.find((m) => m.court === c && (m.status === "live" || m.calledAt));
    const waiting = all.filter((m) => (m.status === "scheduled" || m.status === "pending") && !m.calledAt && m.a && m.b)
      .sort((a, b) => at(a) - at(b) || (a.scheduledAt ?? "~").localeCompare(b.scheduledAt ?? "~"));
    return {
      proj,
      courts: Array.from({ length: n }, (_, i) => ({ court: i + 1, m: onCourt(i + 1), next: waiting.find((w) => w.court === i + 1 && w.scheduledAt) })),
      upcoming: waiting.slice(0, 8),
    };
  }, [matches.data, t.data?.courts, t.data?.slot_minutes, patch, now]);
  const late = (m: Match) => { const d = proj.get(m.id)?.delay ?? 0; return d >= LATE_MINUTES ? d : 0; };
  const when = (m: Match) => { const p = proj.get(m.id); return p ? fmtClock(p.start) : m.scheduledAt ? fmtTime(m.scheduledAt) : "—"; };

  // Điện thoại: chia sân thành nhóm 4 sân (số sân theo giải, không cố định), cộng một tab "Trận tiếp theo".
  const groups = useMemo(() => {
    const out: (typeof courts)[] = [];
    for (let i = 0; i < courts.length; i += COURTS_PER_TAB) out.push(courts.slice(i, i + COURTS_PER_TAB));
    return out;
  }, [courts]);
  const tabs = [
    ...groups.map((g, i) => {
      const a = g[0]?.court, b = g[g.length - 1]?.court;
      return { id: `tv-tab-${i}`, label: a === b ? `Sân ${cn(a)}` : `Sân ${cn(a)}–${cn(b)}` };
    }),
    { id: UPCOMING_TAB, label: "Trận tiếp theo" },
  ];
  const { barRef, active, go } = useScrollTabs(tabs.map((x) => x.id));

  if (t.error) return <main id="main" className="atlas-screen theme-fixed grid min-h-dvh place-items-center p-6 text-xl"><p role="alert">{t.error}</p></main>;
  const cols = courts.length <= 2 ? "lg:grid-cols-2" : courts.length <= 4 ? "lg:grid-cols-2" : courts.length <= 6 ? "lg:grid-cols-3" : "lg:grid-cols-4";

  return (
    <div className="atlas-screen theme-fixed min-h-dvh" style={{ colorScheme: "dark" }}>
      <header className="atlas-band max-md:snap-start flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-b-2xl border-b border-white/15 px-4 py-3 md:gap-4 md:px-6 md:py-4">
        <div className="min-w-0 flex-1 max-md:basis-full"><p className="atlas-tag mb-2">Smash Team · Màn hình thi đấu</p><h1 className="atlas-display-title">{t.data?.name ?? "…"}</h1></div>
        <SponsorStrip sponsors={sponsors.data ?? []} />
        <div className="flex shrink-0 flex-wrap items-center gap-4">
          <span className={`flex items-center gap-2 text-sm font-semibold ${live ? "text-emerald-400" : "text-neutral-400"}`}>
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${live ? "animate-pulse bg-emerald-400" : "bg-neutral-500"}`} />
            {live ? "Trực tiếp" : "Đang kết nối…"}
          </span>
          <time className="tabular text-3xl font-bold lg:text-5xl">{clockFmt.format(now)}</time>
          <button type="button" onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
            aria-label="Toàn màn hình" className="grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 cursor-pointer">
            <Maximize className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </header>

      {/* Thanh tab — chỉ trên điện thoại; desktop / TV giữ nguyên bố cục lưới. */}
      <nav ref={barRef} aria-label="Chuyển nhanh giữa các sân"
        className="tv-tabbar sticky top-0 z-20 flex gap-2 overflow-x-auto border-b border-white/10 px-4 py-2.5 md:hidden"
        style={{ background: "var(--atlas-bg)", scrollbarWidth: "none" }}>
        {tabs.map((x, i) => (
          <button key={x.id} type="button" data-tab={i} onClick={() => go(i)} aria-current={active === i ? "true" : undefined}
            className={`min-h-11 shrink-0 cursor-pointer rounded-full px-4 text-sm font-bold transition-colors ${active === i ? "bg-white text-black" : "bg-white/10 text-neutral-200 hover:bg-white/20"}`}>
            {x.label}
          </button>
        ))}
      </nav>

      <main id="main" className={`tv-snap grid gap-4 p-4 md:grid-cols-2 ${cols}`} aria-live="polite">
        {groups.map((g, gi) => (
          <div key={gi} id={`tv-tab-${gi}`} className="tv-tab grid gap-3 sm:grid-cols-2 md:contents">
            {g.map(({ court, m, next }) => {
          const called = Boolean(m && m.status !== "live");
          const last = m?.games[m.games.length - 1];
          return (
            <section key={court} aria-label={`Sân ${cn(court)}`}
              className={`flex min-w-0 flex-col rounded-xl border-2 border-t-4 p-4 md:min-h-56 md:p-5 ${!m ? "border-white/10 bg-white/[0.03]" : called ? "border-amber-400 bg-amber-400/10" : "border-red-500 bg-red-600/10"}`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="headline text-3xl md:text-4xl">Sân {cn(court)}</h2>
                {m && (called
                  ? <span className="flex animate-pulse items-center gap-2 rounded-full bg-amber-400 px-3 py-1 text-base font-black text-black md:px-4 md:py-1.5 md:text-lg"><Megaphone className="h-5 w-5" aria-hidden />MỜI RA SÂN</span>
                  : <span className="rounded-full bg-red-600 px-3 py-1 text-center text-base font-black md:px-4 md:py-1.5 md:text-lg">ĐANG ĐÁNH{proj.get(m.id)?.overrun ? ` · QUÁ GIỜ +${proj.get(m.id)?.overrun}′` : ""}</span>)}
              </div>
              {!m ? <p className="mt-auto text-2xl text-neutral-400">Sân trống</p> : (
                <>
                  <p className="text-lg text-neutral-300">{matchTitle(m)}</p>
                  {(["a", "b"] as const).map((side, i) => {
                    // Trọng tài báo bên này chưa vào sân → tên nhấp nháy đỏ để VĐV thấy trên màn chiếu.
                    const absent = called && Boolean(m.noShow) && (m.noShow?.side === side || m.noShow?.side === "both");
                    return (
                    <div key={side} className="mt-2 flex items-center justify-between gap-4">
                      <span className={`min-w-0 break-words text-lg sm:text-2xl font-bold leading-tight lg:text-3xl ${m.winner === side ? "text-emerald-400" : ""} ${absent ? "animate-pulse text-red-400" : ""}`}>
                        <span className="sm:hidden">{shortTeamName(m[side] ?? null, "—")}</span>
                        <span className="hidden sm:inline">{m[side]?.name}</span>
                        {absent && <span className="block text-sm font-black uppercase tracking-widest">Chưa có mặt — mời ra sân {cn(court)}</span>}
                      </span>
                      {!called && (
                        <span className="flex shrink-0 items-baseline gap-3 tabular">
                          {m.games.slice(0, -1).map((g, k) => <span key={k} className="text-xl text-neutral-400">{g[i]}</span>)}
                          <span className="w-16 text-right text-5xl font-black lg:text-6xl">{last?.[i] ?? 0}</span>
                        </span>
                      )}
                    </div>
                    );
                  })}
                </>
              )}
              {next && (
                <p className="mt-auto flex min-w-0 items-baseline gap-2 border-t border-white/10 pt-3 text-lg text-neutral-300">
                  <span className="shrink-0 text-sm font-bold uppercase tracking-widest text-neutral-400">Kế tiếp</span>
                  <span className="tabular shrink-0 font-bold text-white">{when(next)}</span>
                  {late(next) > 0 && <span className="shrink-0 rounded-full bg-amber-400 px-2 text-sm font-black text-black">trễ {late(next)}′</span>}
                  <span className="min-w-0 truncate">{next.a?.code ?? shortTeamName(next.a)} – {next.b?.code ?? shortTeamName(next.b)}</span>
                </p>
              )}
            </section>
          );
            })}
          </div>
        ))}
      </main>

      {/* Điện thoại: tab "Trận tiếp theo" (luôn có, kể cả khi trống). Desktop: dải dưới như cũ, ẩn khi không có trận. */}
      <footer id={UPCOMING_TAB} className={`tv-tab rounded-t-2xl border-t border-white/10 px-4 py-4 max-md:min-h-[calc(100dvh-4rem)] md:px-6 ${upcoming.length ? "" : "md:hidden"}`}>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-neutral-400">
          <span className="md:hidden">Trận tiếp theo · giờ dự kiến</span><span className="hidden md:inline">Trận sắp tới</span>
        </h2>
        {upcoming.length === 0 ? <p className="text-lg text-neutral-400">Chưa có trận nào đang chờ.</p> : (
          <ol className="grid gap-x-8 gap-y-2 text-lg md:grid-cols-2">
            {upcoming.map((m) => (
              <li key={m.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-sm sm:text-lg">
                <span className="tabular shrink-0 text-neutral-200">{when(m)}
                  {late(m) > 0 && m.scheduledAt && <span className="ml-1 text-xs sm:text-sm text-neutral-500 line-through">{fmtClock(new Date(m.scheduledAt).getTime())}</span>}</span>
                {m.court && <span className="shrink-0 text-neutral-400">Sân {matchCourt(m)}</span>}
                <span className="shrink-0 font-bold text-red-400">{m.category.code}</span>
                {late(m) > 0 && <span className="ml-auto shrink-0 rounded-full bg-amber-400 px-2 text-xs sm:text-sm font-black text-black">trễ +{late(m)}′</span>}
                {/* Tên cặp đấu luôn ở dòng riêng dưới giờ · sân · nội dung, dù ngắn hay dài, để các dòng thẳng hàng. */}
                <span className="basis-full min-w-0 break-words">
                  <span className="sm:hidden">{shortTeamName(m.a)} <span className="text-neutral-400">vs</span> {shortTeamName(m.b)}</span>
                  <span className="hidden sm:inline">{m.a?.name} <span className="text-neutral-400">vs</span> {m.b?.name}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </footer>
    </div>
  );
}
