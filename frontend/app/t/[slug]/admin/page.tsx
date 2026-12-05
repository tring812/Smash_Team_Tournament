"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, ArrowUpRight, CalendarClock, CheckCircle2, ChevronDown, Flag, HeartHandshake, Layers, MonitorPlay, Radio, Settings2, ShieldAlert, Users } from "lucide-react";
import { api, fmtTime } from "../../../lib/api";
import { adminOverview, remainingByCategory } from "../../../lib/adminOverview";
import { usePoll } from "../../../lib/usePoll";
import { useLive } from "../../../lib/useLive";
import { useMatchPatches } from "../../../lib/useMatchPatches";
import type { Match, TournamentEvent } from "../../../lib/types";
import { useMemo, useState } from "react";
import { Button, Card, CardSkeleton, EmptyState, Modal, Notice, Select } from "../../../components/ui";
import { StatusBadge, matchTitle } from "../../../components/MatchViews";
import { ACTION_LABEL, STAGE_LABEL, describeEvent, useAdmin } from "./AdminContext";
import { DangerZone, TournamentInfoCard } from "./TournamentSettings";
import { SponsorsCard } from "./SponsorsCard";

export default function AdminOverview() {
  const { slug } = useParams<{ slug: string }>();
  const { t, version } = useAdmin();
  // Trực tiếp qua SSE: thay đổi cấu trúc → tải lại; vài trận đổi → chỉ vá các trận đó. Poll chỉ dự phòng.
  const { tick, matchEvent, live } = useLive(t.id);
  const matchesPoll = usePoll((s) => api<Match[]>(`/tournaments/${t.id}/matches`, { signal: s }), [t.id, version, tick], live ? 60_000 : 15_000);
  const patch = useMatchPatches(matchEvent);
  const matchList = useMemo(() => matchesPoll.data?.map(patch), [matchesPoll.data, patch]);
  const events = usePoll((s) => api<TournamentEvent[]>(`/tournaments/${t.id}/events`, { signal: s }), [t.id, version], 60_000);
  const summary = adminOverview(matchList ?? [], t.courts);
  const entries = t.categories.reduce((n, c) => n + c.entry_count, 0);
  const base = `/t/${slug}/admin`;
  const statItems = [
    { icon: Radio, label: "Đang thi đấu", value: matchList ? summary.live : "—", note: matchList ? `${summary.called} trận đã gọi vào sân` : "Đang tải trận đấu", tone: "text-red-700 bg-red-50" },
    { icon: MonitorPlay, label: "Sân đang trống", value: matchList ? `${summary.freeCourts}/${t.courts}` : "—", note: "Theo trạng thái nhận sân", tone: "text-emerald-700 bg-emerald-50" },
    { icon: CheckCircle2, label: "Đã hoàn thành", value: matchList ? `${summary.finished}/${summary.total}` : "—", note: matchList ? `${summary.waiting} trận đang chờ` : "Đang tải tiến độ", tone: "text-slate-700 bg-slate-100" },
    { icon: Users, label: "Đội / VĐV đăng ký", value: entries, note: `${t.categories.length} nội dung thi đấu`, tone: "text-slate-700 bg-slate-100" },
  ];

  return (
    <div className="space-y-6">
      {matchesPoll.error && <Notice kind="error">Không tải được trạng thái trận: {matchesPoll.error}</Notice>}

      <section aria-labelledby="overview-h" className="atlas-band theme-fixed grid items-center gap-4 rounded-[.875rem] p-4 sm:p-7 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-7 xl:p-8">
        <div className="min-w-0">
          <p className="atlas-tag mb-2 sm:mb-3">Trung tâm điều hành</p>
          <h1 id="overview-h" className="atlas-display-title text-balance">Tổng quan giải đấu</h1>
          <p className="mt-2 sm:mt-3 flex items-start gap-2 text-xs sm:text-sm leading-5 sm:leading-6 text-neutral-200">
            <CalendarClock className="mt-0.5 sm:mt-1 size-4 shrink-0 text-red-300" aria-hidden />
            <span>{fmtTime(t.starts_at)} · {t.venue || "Chưa có địa điểm"}</span>
          </p>
          <Link href={`${base}/courts`} className="atlas-band-button mt-4 sm:mt-5 w-full justify-center sm:w-auto" data-primary="true">
            <MonitorPlay className="size-4 shrink-0" aria-hidden />Điều phối sân<ArrowUpRight className="size-4 shrink-0" aria-hidden />
          </Link>
        </div>
        <div className="min-w-0 rounded-xl border border-white/15 bg-black/30 p-3.5 sm:p-5">
          <h2 id="progress-h" className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-neutral-200"><Flag className="size-4 shrink-0 text-primary" aria-hidden />Tiến độ giải đấu</h2>
          <p className="headline mt-2 sm:mt-3 text-4xl tabular-nums sm:text-6xl">{matchList ? `${summary.progress}%` : "—"}</p>
          <div role="progressbar" aria-labelledby="progress-h" aria-valuemin={0} aria-valuemax={100} aria-valuenow={matchList ? summary.progress : undefined} className="mt-2.5 sm:mt-3 h-2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${summary.progress}%` }} />
          </div>
          <p className="mt-2.5 sm:mt-3 text-xs leading-5 text-neutral-300">{!matchList ? "Đang tải tiến độ…" : summary.total ? `${summary.finished} / ${summary.total} trận đã kết thúc · ${live ? "Cập nhật trực tiếp" : "Cập nhật mỗi 15 giây"}` : "Chưa có trận đấu. Bắt đầu bằng việc thêm đội và bốc thăm."}</p>
        </div>
      </section>

      <section aria-labelledby="stats-h">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="stats-h" className="headline text-xl sm:text-2xl">Thống kê điều hành</h2>
          <nav aria-label="Thao tác nhanh" className="flex w-full sm:w-auto flex-wrap gap-1.5">
            <Link href={`${base}/categories`} className="atlas-band-button grow justify-center whitespace-nowrap sm:grow-0"><Layers className="size-4 shrink-0" aria-hidden />Nội dung & VĐV</Link>
            <Link href={`${base}/schedule`} className="atlas-band-button grow justify-center whitespace-nowrap sm:grow-0"><CalendarClock className="size-4 shrink-0" aria-hidden />Xếp lịch</Link>
            <Link href={`/t/${slug}/tv`} target="_blank" rel="noopener" className="atlas-band-button grow justify-center whitespace-nowrap sm:grow-0"><MonitorPlay className="size-4 shrink-0" aria-hidden />Màn hình TV<ArrowUpRight className="size-3 shrink-0" aria-hidden /></Link>
          </nav>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
          {statItems.map(({ icon: Icon, label, value, note, tone }) => (
            <div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-surface p-3 sm:p-5">
              <dt className="flex items-center gap-1.5 sm:gap-2 text-xs font-semibold text-slate-700 sm:text-sm">
                <span className={`grid size-7 shrink-0 place-items-center rounded-md sm:size-8 ${tone}`}><Icon className="size-4" aria-hidden /></span>{label}
              </dt>
              <dd className="headline mt-2.5 sm:mt-3 text-3xl tabular-nums sm:text-5xl">{value}</dd>
              <dd className="mt-1.5 sm:mt-2 text-xs leading-4 sm:leading-5 text-slate-600">{note}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Card title="Trận trên sân" hint="Trận đang đánh hoặc đã gọi ra sân; bấm Tất cả sân để gọi trận mới." actions={<Link href={`${base}/courts`} className="inline-flex min-h-11 items-center gap-1 text-xs font-bold text-primary">Tất cả sân<ArrowRight className="h-4 w-4" aria-hidden /></Link>}>
            {!matchList ? <CardSkeleton rows={2} /> : !summary.onCourt.length ? <EmptyState title="Chưa có trận đang chiếm sân" desc="Gọi trận vào sân từ trang Điều phối sân để bắt đầu." /> : (
              <ul className="divide-y divide-slate-100">
                {summary.onCourt.slice(0, 5).map((m) => <li key={m.id}>
                  <Link href={`/ref/${m.id}`} className="group flex items-center gap-3 rounded-lg py-4 transition-colors hover:bg-slate-50" aria-label={`Mở bàn điểm: ${m.a?.name ?? "Chưa có đội"} gặp ${m.b?.name ?? "Chưa có đội"}`}>
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-slate-100 text-center text-[10px] font-bold uppercase text-slate-600"><span>Sân<span className="block font-display text-2xl leading-none text-slate-900">{m.court ?? "—"}</span></span></span>
                    <span className="min-w-0 flex-1"><span className="mb-1 flex flex-wrap items-center gap-2"><span className="text-[11px] text-slate-500">{matchTitle(m)}</span><StatusBadge status={m.status} called={Boolean(m.calledAt)} /></span><span className="block truncate text-sm font-bold text-slate-900">{m.a?.name ?? "Chờ đội"} <span className="font-normal text-slate-500">—</span> {m.b?.name ?? "Chờ đội"}</span><span className="mt-1 block text-xs font-semibold tabular-nums text-primary">{m.games.length ? m.games.map((g) => `${g[0]}–${g[1]}`).join(" · ") : "Chưa có điểm"}</span></span>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-primary" aria-hidden />
                  </Link>
                </li>)}
              </ul>
            )}
            {summary.onCourt.length > 5 && <p className="mt-2 text-xs text-slate-500">Còn {summary.onCourt.length - 5} trận trên sân — xem tại Điều phối sân.</p>}
          </Card>

          <Card title="Nội dung thi đấu" hint="Tiến độ từng nội dung; bấm Quản lý để thêm đội, bốc thăm, tạo nhánh." actions={<Link href={`${base}/categories`} className="inline-flex min-h-11 items-center text-xs font-bold text-primary">Quản lý<ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Link>}>
            {!t.categories.length ? <EmptyState title="Chưa có nội dung thi đấu" desc="Thêm nội dung trước khi nhập danh sách VĐV." /> : <ul className="divide-y divide-slate-100">
              {t.categories.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 py-3"><span className="min-w-0"><span className="text-sm font-bold text-slate-900">{c.name}</span><span className="mt-1 block text-xs text-slate-500">{c.code} · {c.entry_count} đội</span></span><span className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-bold ${c.stage === "setup" ? "bg-amber-50 text-amber-800" : c.stage === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{STAGE_LABEL[c.stage]}</span></li>)}
            </ul>}
          </Card>
        </div>

        <div className="min-w-0 space-y-5">
          <TournamentStatusCard matches={matchList} />
          <Card title="Thao tác gần đây" hint="Các thao tác mới nhất của BTC; xem đầy đủ ở Nhật ký." actions={<Link href={`${base}/log`} className="inline-flex min-h-11 items-center text-xs font-bold text-primary">Nhật ký<ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Link>}>
            {events.error && <Notice kind="error">{events.error}</Notice>}
            {!events.data ? <CardSkeleton rows={3} /> : !events.data.length ? <p className="text-sm text-slate-500">Chưa có thao tác nào.</p> : <ol className="space-y-0">
              {events.data.slice(0, 5).map((ev) => <li key={ev.id} className="relative border-l border-slate-200 pb-5 pl-5 last:pb-0"><span className="absolute -left-1 top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden /><p className="text-sm font-bold text-slate-900">{ACTION_LABEL[ev.action]}{ev.category_code && <span className="ml-1.5 rounded bg-slate-100 px-1.5 text-[10px] text-slate-600">{ev.category_code}</span>}</p><p className="mt-1 break-words text-xs leading-5 text-slate-600">{describeEvent(ev, t.court_labels)}</p><p className="mt-1 text-[11px] text-slate-500">{fmtTime(ev.created_at)} · {ev.actor}</p></li>)}
            </ol>}
          </Card>
        </div>
      </div>

      <section aria-label="Cài đặt giải" className="space-y-3">
        <details className="group rounded-xl border border-slate-200 bg-surface">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 sm:px-5"><Settings2 className="h-5 w-5 shrink-0 text-slate-500" aria-hidden /><span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-900">Thông tin & cấu hình giải</span><span className="mt-1 block text-xs text-slate-500">Tên giải, địa điểm, giờ bắt đầu, số sân và thời lượng trận</span></span><ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden /></summary>
          <div className="border-t border-slate-200 p-3 sm:p-5"><TournamentInfoCard key={`${t.id}-${t.slug}-${t.starts_at}-${t.courts}-${t.slot_minutes}-${t.rest_minutes}-${t.name}-${t.venue}`} matches={matchList ?? null} /></div>
        </details>
        <details className="group rounded-xl border border-slate-200 bg-surface">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 sm:px-5"><HeartHandshake className="h-5 w-5 shrink-0 text-slate-500" aria-hidden /><span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-900">Nhà tài trợ</span><span className="mt-1 block text-xs text-slate-500">Logo hiện giữa đầu Màn hình TV</span></span><ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden /></summary>
          <div className="border-t border-slate-200 p-3 sm:p-5"><SponsorsCard /></div>
        </details>
        {t.canDelete && <details className="group rounded-xl border border-red-200 bg-surface"><summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-5"><ShieldAlert className="h-5 w-5 shrink-0 text-red-700" aria-hidden /><span className="flex-1 text-sm font-bold text-red-700">Thao tác nhạy cảm</span><ChevronDown className="h-4 w-4 text-red-700 transition-transform group-open:rotate-180" aria-hidden /></summary><div className="border-t border-red-100 p-3 sm:p-5"><DangerZone /></div></details>}
      </section>
    </div>
  );
}

type TournamentStatus = "draft" | "published" | "ongoing" | "completed";

/** Hai lựa chọn khó quay lại / ảnh hưởng người đang thi đấu → hỏi lại trước khi lưu. Máy chủ vẫn kiểm tra lại. */
const STATUS_CONFIRM: Partial<Record<TournamentStatus, { title: string; body: string; action: string }>> = {
  completed: {
    title: "Kết thúc giải?",
    body: "Sau khi kết thúc, trọng tài và BTC không nhập điểm được nữa (BTC vẫn sửa được kết quả đã chốt). Giải phải không còn trận đang đánh hoặc đã gọi vào sân.",
    action: "Kết thúc giải",
  },
  draft: {
    title: "Chuyển giải về Nháp?",
    body: "Khán giả sẽ không xem được giải và trọng tài không vào chấm điểm được. Chỉ chuyển được khi chưa có trận nào được gọi vào sân hoặc nhập điểm.",
    action: "Chuyển về Nháp",
  },
};

function TournamentStatusCard({ matches }: { matches: Match[] | undefined }) {
  const { t, busy, act } = useAdmin();
  const remaining = remainingByCategory(matches ?? []);
  const remainingTotal = remaining.reduce((n, [, k]) => n + k, 0);
  const [ask, setAsk] = useState<TournamentStatus | null>(null);
  const save = (status: TournamentStatus) => act(() => api(`/tournaments/${t.id}`, { method: "PATCH", body: { status } }), "Đã cập nhật trạng thái");
  const confirm = ask ? STATUS_CONFIRM[ask] : undefined;
  return (
    <Card title="Trạng thái giải" hint="Nháp: chỉ BTC thấy · Công bố: khán giả xem được · Kết thúc: khoá nhập điểm.">
      <Select label="Hiển thị với khán giả" value={t.status} disabled={busy} onChange={(e) => {
        const next = e.target.value as TournamentStatus;
        if (STATUS_CONFIRM[next]) setAsk(next);
        else void save(next);
      }}>
        <option value="draft">Nháp (chỉ BTC thấy)</option><option value="published">Công bố</option><option value="ongoing">Đang diễn ra</option><option value="completed">Đã kết thúc (khoá nhập điểm)</option>
      </Select>
      <p className="mt-3 text-xs leading-5 text-slate-500">Kết thúc giải sẽ khoá nhập điểm. Chuyển về Nháp hoặc Kết thúc cần xác nhận; các lựa chọn khác lưu ngay.</p>
      <Modal open={Boolean(confirm)} onClose={() => setAsk(null)} title={confirm?.title ?? ""}>
        <p className="text-sm leading-6 text-slate-700">{confirm?.body}</p>
        {ask === "completed" && remainingTotal > 0 && (
          <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Còn <strong>{remainingTotal} trận chưa đánh</strong> ({remaining.map(([code, n]) => `${code} ${n}`).join(", ")}). Kết thúc giải thì các trận này
            không có kết quả và không nhập điểm được nữa.
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setAsk(null)}>Huỷ</Button>
          <Button variant="danger" disabled={busy} onClick={async () => {
            // Lỗi (vd còn trận đang đánh) hiện ở đầu trang qua act → đóng hộp thoại để BTC đọc.
            if (ask) await save(ask);
            setAsk(null);
          }}>{confirm?.action}</Button>
        </div>
      </Modal>
    </Card>
  );
}
