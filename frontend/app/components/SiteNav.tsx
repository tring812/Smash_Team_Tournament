"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  CalendarClock, Check, ChevronDown, ClipboardList, KeyRound, ListOrdered, LogOut, Plus, Settings2, UsersRound,
} from "lucide-react";
import { api, loginUrl } from "../lib/api";
import { currentTournamentLookup, desktopNavHighlight, tournamentLookupHref, type DesktopNavItem } from "../lib/desktopNav";
import { invalidateNavTournaments, NAV_LIST_TTL_MS, navList, postLoginTarget, sortTournaments } from "../lib/tournamentOrder";
import type { TournamentSummary, Viewer } from "../lib/types";
import { AtlasBrand } from "./AtlasBrand";

const STATUS: Record<TournamentSummary["status"], { label: string; cls: string }> = {
  ongoing: { label: "Đang diễn ra", cls: "bg-red-50 text-red-700" },
  published: { label: "Sắp diễn ra", cls: "bg-slate-100 text-slate-600" },
  draft: { label: "Nháp", cls: "bg-amber-50 text-amber-800" },
  completed: { label: "Đã kết thúc", cls: "bg-slate-100 text-slate-500" },
};
const dateFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
const LOOKUPS = [
  { item: "standings", label: "Tra cứu BXH", hint: "Chọn giải để xem bảng xếp hạng", Icon: ListOrdered },
  { item: "schedule", label: "Tra cứu lịch đánh", hint: "Chọn giải để xem lịch đánh", Icon: CalendarClock },
] as const;
type Lookup = (typeof LOOKUPS)[number];

/** "Ban tổ chức" → "BC"; "Nguyễn Văn An" → "NA". */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Đóng bảng khi bấm ra ngoài các vùng `inside` hoặc nhấn Esc (trả focus về nút mở). */
function useDismiss(open: boolean, close: () => void, inside: RefObject<HTMLElement | null>[], returnFocus: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!inside.some((r) => r.current?.contains(e.target as Node))) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); returnFocus.current?.focus(); }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close, inside, returnFocus]);
}

/** Một nền chạy dưới các nút, đo lại khi font, chiều rộng hoặc mục hiển thị thay đổi. */
function useDesktopIndicator(item: DesktopNavItem | null) {
  const list = useRef<HTMLUListElement>(null);
  const indicator = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const root = list.current;
    const bar = indicator.current;
    if (!root || !bar) return;
    const target = item ? root.querySelector<HTMLElement>(`[data-desktop-tab="${item}"]`) : null;
    const measure = () => {
      const box = target?.getBoundingClientRect();
      if (!box?.width) {
        bar.style.opacity = "0";
        return;
      }
      const x = box.left - root.getBoundingClientRect().left;
      bar.style.width = `${box.width}px`;
      bar.style.transform = `translateX(${x}px)`;
      bar.style.opacity = "1";
      root.dataset.indicatorReady = "true";
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (target) observer.observe(target);
    return () => observer.disconnect();
  }, [item]);
  return { list, indicator };
}

/**
 * Điều hướng chính.
 * - Máy tính: logo về trang chủ, hai nút tra cứu và tài khoản.
 * - Điện thoại: logo + tài khoản ở trên, hai nút tra cứu ở thanh đáy.
 * - Bàn trọng tài và quản lý giải nằm trong menu tài khoản của người có quyền.
 */
function SiteNav() {
  const pathname = usePathname() ?? "/";
  const [viewer, setViewer] = useState<Viewer | null | undefined>(undefined);
  const [devLogin, setDevLogin] = useState(false);
  const [tournaments, setTournaments] = useState<TournamentSummary[] | null>(null);
  const [openLookup, setOpenLookup] = useState<{ item: DesktopNavItem; sheet: boolean; pathname: string } | null>(null);
  const [preview, setPreview] = useState<{ item: DesktopNavItem; pathname: string } | null>(null);

  // Mỗi lần chuyển trang: hỏi lại /me (đăng nhập / đăng xuất / bị khoá). Danh sách giải kèm vai trò người xem tải SONG SONG
  // với /me (cùng cookie nên đúng người xem) và chỉ khi đã cũ (> 30 s, hoặc vừa tạo giải) hoặc đổi tài khoản — trước đây
  // tải lại mỗi lần chuyển trang và phải chờ /me xong mới bắt đầu.
  const [hasList, setHasList] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    const load = () => api<TournamentSummary[]>("/tournaments", { signal: ctl.signal }).catch(() => null);
    const stale = !hasList || Date.now() - navList.at > NAV_LIST_TTL_MS;
    const early = stale ? load() : null;
    const apply = (ts: TournamentSummary[] | null, who: string) => {
      if (!ts || ctl.signal.aborted) return;
      navList.at = Date.now();
      navList.viewer = who;
      setTournaments(sortTournaments(ts));
      setHasList(true);
    };
    api<{ user: Viewer | null; devLogin?: boolean }>("/me", { signal: ctl.signal })
      .then((r) => {
        setViewer(r.user);
        setDevLogin(Boolean(r.devLogin));
        const who = r.user?.id ?? "guest";
        if (early) void early.then((ts) => apply(ts, who));
        else if (navList.viewer !== who) void load().then((ts) => apply(ts, who));
      })
      .catch(() => setViewer(null));
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chạy theo trang; hasList chỉ để biết lần đầu
  }, [pathname]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    // Tải lại hẳn trang chủ (không dùng router): xoá mọi trạng thái/dữ liệu của tài khoản vừa đăng xuất.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }

  /** CHỈ DEV: backend bật DEV_LOGIN=1 thì mới có các nút này. */
  async function loginDev(role: "admin" | "user", name: string) {
    const r = await api<{ user: Viewer }>("/auth/dev-login", { method: "POST", body: { role, name } });
    invalidateNavTournaments();
    try {
      const ts = await api<TournamentSummary[]>("/tournaments");
      const target = postLoginTarget(pathname === "/login" ? "/" : pathname, r.user, ts);
      if (target !== pathname) { window.location.assign(target); return; }
    } catch { /* giữ reload */ }
    window.location.reload();
  }

  const isReferee = Boolean(viewer) && (tournaments ?? []).some((t) => t.is_referee);
  const current = currentTournamentLookup(pathname);
  const activeLookup = openLookup?.pathname === pathname ? openLookup : null;
  // Màn nhập điểm (/ref/<id>) cần toàn màn hình và tránh bấm nhầm → không có thanh tab đáy.
  const showTabBar = !/^\/ref\/[^/]+/.test(pathname);

  const highlight = desktopNavHighlight(pathname, current?.item ?? null, activeLookup?.sheet === false ? activeLookup.item : null, preview);
  const { list: desktopList, indicator } = useDesktopIndicator(highlight);
  const itemProps = (item: DesktopNavItem) => ({
    "data-desktop-tab": item,
    "data-current": item === current?.item,
    "data-highlighted": item === highlight,
    className: "site-nav-item flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors",
    onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse") setPreview({ item, pathname });
    },
  });
  const isLookupOpen = (item: DesktopNavItem, sheet: boolean) => activeLookup?.item === item && activeLookup.sheet === sheet;
  const changeLookup = (item: DesktopNavItem, sheet: boolean, open: boolean) => {
    setOpenLookup((state) => open ? { item, sheet, pathname }
      : state?.item === item && state.sheet === sheet ? null : state);
  };

  return (
    <>
      <header className="atlas-nav theme-fixed fixed inset-x-0 top-0 z-50 pt-safe">
        <nav aria-label="Điều hướng chính" className="atlas-wrap flex min-h-[3.75rem] items-center justify-between gap-2 py-1.5 sm:min-h-[4.5rem] sm:gap-3 sm:py-2">
          <Link href="/" aria-label="Smash Team — Trang chủ" className="shrink-0">
            <AtlasBrand />
          </Link>

          <ul ref={desktopList} onPointerLeave={() => setPreview(null)} className="site-nav-desktop relative isolate hidden items-center gap-0.5 md:flex">
            <li ref={indicator} aria-hidden className="site-nav-indicator pointer-events-none absolute inset-y-0 left-0 -z-10 rounded-lg bg-secondary opacity-0" />
            {LOOKUPS.map((lookup) => (
              <li key={lookup.item}>
                <LookupPicker lookup={lookup} tournaments={tournaments} currentSlug={current?.item === lookup.item ? current.slug : null}
                  open={isLookupOpen(lookup.item, false)} onOpenChange={(open) => changeLookup(lookup.item, false, open)}
                  trigger={(p) => {
                    const { className, ...props } = itemProps(lookup.item);
                    return <button {...p} {...props} type="button" className={`${className} cursor-pointer`}>
                      <lookup.Icon className="h-4 w-4" aria-hidden />
                      {lookup.label}
                      <ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${p["aria-expanded"] ? "rotate-180" : ""}`} />
                    </button>;
                  }} />
              </li>
            ))}
          </ul>

          <div className="flex min-h-11 items-center justify-end gap-2">
            {isReferee && !/^\/ref(\/|$)/.test(pathname) && (
              <Link href="/ref"
                className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-2.5 text-xs font-bold text-on-primary shadow-sm transition-colors hover:bg-primary-hover sm:min-h-11 sm:px-3.5 sm:text-sm">
                <ClipboardList className="h-4 w-4 shrink-0" aria-hidden />
                <span>Bàn trọng tài</span>
              </Link>
            )}
            {viewer === undefined ? (
              <span className="h-11 w-11 animate-pulse rounded-full bg-white/10 md:w-32" aria-hidden />
            ) : viewer ? (
              <AccountMenu viewer={viewer} tournaments={tournaments} isReferee={isReferee} onLogout={logout} />
            ) : (
              <>
                {devLogin && (
                  <>
                    <button type="button" onClick={() => loginDev("admin", "Admin Dev")}
                      className="hidden min-h-11 cursor-pointer items-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-800 sm:inline-flex">Dev: Admin</button>
                    <button type="button" onClick={() => loginDev("user", "Trọng tài Dev")}
                      className="hidden min-h-11 cursor-pointer rounded-full border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-800 sm:block">Dev: Trọng tài</button>
                  </>
                )}
                {/* Khán giả không cần đăng nhập; giữ nút này tách khỏi các liên kết xem giải. */}
                <Link href={loginUrl(pathname)} className="atlas-login">
                  <span aria-hidden>↗</span>
                  Đăng nhập
                </Link>
              </>
            )}
          </div>
        </nav>
      </header>

      {showTabBar && (
        <nav aria-label="Điều hướng nhanh" data-tabbar
          className="atlas-tabbar theme-fixed fixed inset-x-0 bottom-0 z-50 border-t shadow-[0_-2px_16px_rgba(0,0,0,0.06)] backdrop-blur-md pb-safe md:hidden">
          <ul className="mx-auto flex max-w-md">
            {LOOKUPS.map((lookup) => (
              <li key={lookup.item} className="flex-1">
                <LookupPicker lookup={lookup} tournaments={tournaments} currentSlug={current?.item === lookup.item ? current.slug : null} sheet
                  open={isLookupOpen(lookup.item, true)} onOpenChange={(open) => changeLookup(lookup.item, true, open)}
                  trigger={(p) => {
                    const here = current?.item === lookup.item;
                    const active = here || p["aria-expanded"];
                    return <button {...p} type="button" aria-current={here ? "page" : undefined} className={`${tabCls(active)} w-full cursor-pointer`}>
                      <TabIcon active={active}><lookup.Icon className="h-5 w-5" aria-hidden /></TabIcon>
                      {lookup.label}
                    </button>;
                  }} />
              </li>
            ))}
            {isReferee && (
              <li className="flex-1">
                <Link href="/ref" aria-current={pathname === "/ref" ? "page" : undefined} className={`${tabCls(pathname === "/ref")} w-full`}>
                  <TabIcon active={pathname === "/ref"}><ClipboardList className="h-5 w-5" aria-hidden /></TabIcon>
                  Bàn trọng tài
                </Link>
              </li>
            )}
          </ul>
        </nav>
      )}
    </>
  );
}

const tabCls = (active: boolean) =>
  `flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${active ? "text-primary" : "text-slate-500 hover:text-white"}`;

function TabIcon({ active, children }: { active: boolean; children: ReactNode }) {
  return <span className={`grid h-8 w-14 place-items-center rounded-full transition-colors ${active ? "bg-red-50" : ""}`}>{children}</span>;
}

type TriggerProps = { "aria-expanded": boolean; "aria-controls": string; onClick: () => void; ref: RefObject<HTMLButtonElement | null> };

/**
 * Chọn giải và mở đúng mục lịch đánh hoặc bảng xếp hạng.
 * Máy tính: bảng thả xuống dưới nút. Điện thoại (`sheet`): bảng trượt lên ngay trên thanh tab đáy.
 */
function LookupPicker({ lookup, tournaments, currentSlug, sheet = false, trigger, open, onOpenChange }: {
  lookup: Lookup;
  tournaments: TournamentSummary[] | null;
  currentSlug: string | null;
  sheet?: boolean;
  trigger: (p: TriggerProps) => ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inside = useMemo(() => [btnRef, panelRef], []);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useDismiss(open, close, inside, btnRef);

  const list = (
    <>
      <p className="px-3 pb-2 pt-1 text-xs font-bold uppercase tracking-widest text-slate-500">{lookup.hint}</p>
      {tournaments === null ? (
        <div className="space-y-2 p-1" aria-hidden>
          {[0, 1].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
        </div>
      ) : tournaments.length === 0 ? (
        <p className="px-3 py-4 text-sm text-slate-500">Chưa có giải nào được công bố.</p>
      ) : (
        <ul className="max-h-[min(60vh,420px)] space-y-1 overflow-y-auto">
          {tournaments.map((t) => {
            const cur = t.slug === currentSlug;
            const s = STATUS[t.status];
            return (
              <li key={t.id}>
                <Link href={tournamentLookupHref(t.slug, lookup.item)} onClick={close} aria-current={cur ? "page" : undefined}
                   className={`atlas-lookup-option flex min-h-14 items-center gap-3 px-3 py-2.5 transition-colors ${cur ? "bg-slate-100" : "hover:bg-slate-50"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-slate-900">{t.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${s.cls}`}>
                        {t.status === "ongoing" && <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" />}
                        {s.label}
                      </span>
                      <span className="tabular">{dateFmt.format(new Date(t.starts_at))}</span>
                    </span>
                  </span>
                  {cur && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Đang xem" />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <div className={sheet ? "" : "relative"}>
      {trigger({ "aria-expanded": open, "aria-controls": id, onClick: () => onOpenChange(!open), ref: btnRef })}
      {open && !sheet && (
        <div ref={panelRef} id={id} role="region" aria-label={lookup.hint}
           className="absolute left-1/2 top-[calc(100%+12px)] w-[min(360px,calc(100vw-2rem))] -translate-x-1/2 animate-fade-up rounded-3xl border border-line bg-surface p-2 shadow-2xl">
          {list}
        </div>
      )}
      {/* Thanh tab đáy có backdrop-blur (tạo khung chứa cho phần tử fixed) → đưa bảng ra <body>. */}
      {open && sheet && createPortal(
        <div className="md:hidden">
          <div aria-hidden className="fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-40 bg-black/40" />
          <div ref={panelRef} id={id} role="region" aria-label={lookup.hint}
             className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-40 animate-fade-up rounded-t-3xl border-t border-line bg-surface p-3 shadow-2xl">
            {list}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Nút tài khoản → bảng: thông tin, QUẢN LÝ GIẢI (giải mình quản lý được + tạo giải mới),
 * tài khoản / đổi mật khẩu, giao diện, đăng xuất.
 */
function AccountMenu({ viewer, tournaments, isReferee, onLogout }: {
  viewer: Viewer; tournaments: TournamentSummary[] | null; isReferee: boolean; onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inside = useMemo(() => [wrapRef], []);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, inside, buttonRef);

  const isAdmin = viewer.role === "admin";
  const managed = (tournaments ?? []).filter((t) => isAdmin || t.my_role === "organizer");
  // Tài khoản chưa được phân công gì thì không gọi là "Trọng tài".
  const roleLabel = isAdmin ? "Quản trị viên" : managed.length ? "Ban tổ chức" : isReferee ? "Trọng tài" : "Chưa được phân công";
  const item = "atlas-account-option flex min-h-11 items-center gap-3 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-white";

  return (
    <div ref={wrapRef} className="relative">
      <button ref={buttonRef} type="button" aria-expanded={open} aria-controls={panelId}
        aria-label={`Tài khoản: ${viewer.full_name}`} onClick={() => setOpen((o) => !o)}
        className="atlas-account-trigger flex min-h-11 cursor-pointer items-center gap-2 rounded-full p-1 transition-colors md:pr-3">
        <span aria-hidden className="atlas-account-avatar grid h-9 w-9 place-items-center rounded-full text-xs font-bold">{initials(viewer.full_name)}</span>
        <span className="hidden max-w-40 truncate text-sm font-semibold md:inline">{viewer.full_name}</span>
        <ChevronDown aria-hidden className={`atlas-meta hidden h-4 w-4 transition-transform md:block ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div id={panelId}
           className="absolute right-0 top-[calc(100%+10px)] w-[min(20rem,calc(100vw-2rem))] max-h-[calc(100dvh-5.5rem-env(safe-area-inset-top,0px))] overflow-y-auto overscroll-contain origin-top-right animate-fade-up rounded-3xl border border-line bg-surface p-2 text-slate-900 shadow-2xl">
          <div className="flex items-center gap-3 px-3 py-3">
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-black text-sm font-bold text-white">{initials(viewer.full_name)}</span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{viewer.full_name}</p>
              <p className="truncate text-xs text-slate-500">{viewer.username ? `@${viewer.username} · ` : ""}{roleLabel}</p>
            </div>
          </div>

          {(isAdmin || managed.length > 0) && (
            <section aria-labelledby={`${panelId}-mg`} className="border-t border-slate-100 pt-2">
              <h2 id={`${panelId}-mg`} className="px-3 pb-1 text-xs font-bold uppercase tracking-widest text-slate-500">Quản lý giải</h2>
              {tournaments === null ? (
                <div className="mx-1 h-11 animate-pulse rounded-2xl bg-slate-100" aria-hidden />
              ) : (
                <ul className="max-h-56 overflow-y-auto">
                  {managed.map((t) => (
                    <li key={t.id}>
                      <Link href={`/t/${t.slug}/admin`} onClick={close} className={item}>
                        <Settings2 className="h-4 w-4 shrink-0" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{t.name}</span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS[t.status].cls}`}>{STATUS[t.status].label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {isAdmin && (
                 <Link href="/new" onClick={close} className="atlas-account-option flex min-h-11 items-center gap-3 px-3 text-sm font-semibold text-primary hover:bg-red-50">
                  <Plus className="h-4 w-4" aria-hidden /> Tạo giải mới
                </Link>
              )}
            </section>
          )}

          <div className="mt-2 border-t border-slate-100 pt-2">
            {isReferee && (
              <Link href="/ref" onClick={close} className={item}>
                <ClipboardList className="h-4 w-4" aria-hidden /> Bàn trọng tài
              </Link>
            )}
            <Link href="/accounts" onClick={close} className={item}>
              {isAdmin ? <UsersRound className="h-4 w-4" aria-hidden /> : <KeyRound className="h-4 w-4" aria-hidden />}
              {isAdmin ? "Quản lý tài khoản" : "Đổi mật khẩu"}
            </Link>
          </div>

          <div className="mt-1 border-t border-slate-100 pt-1">
            <button type="button" onClick={onLogout}
               className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-2xl px-3 text-sm font-semibold text-primary hover:bg-red-50">
              <LogOut className="h-4 w-4" aria-hidden /> Đăng xuất
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(SiteNav);
