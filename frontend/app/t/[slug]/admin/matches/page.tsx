"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Clock, FileText, Pencil, PenLine, Swords } from "lucide-react";
import { api, fmtTime } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { useLive } from "../../../../lib/useLive";
import { useMatchPatches } from "../../../../lib/useMatchPatches";
import type { Match, MatchStatus, Staff } from "../../../../lib/types";
import { Button, Card, CardSkeleton, DqBadge, EmptyState, PageHeader, SearchBox, textInputClass } from "../../../../components/ui";
import { makeMatcher } from "../../../../lib/playerSearch";
import { StatusBadge, matchTitle } from "../../../../components/MatchViews";
import { useAdmin } from "../AdminContext";
import { CorrectResultModal } from "../CorrectResultModal";
import { MoveMatchModal } from "../MoveMatchModal";
import { MatchRefBaseOptions, NO_REFEREE, NoRefereeHint, RefereeOptions, matchListNotes, matchRefValue, saveMatchReferee, useRefLockConfirm } from "../RefereeOptions";
import { matchCourt } from "../../../../lib/match";

const FILTERS: { id: "all" | "unassigned" | "called" | MatchStatus; label: string }[] = [
  { id: "all", label: "Tất cả" }, { id: "unassigned", label: "Chưa chọn TT" }, { id: "called", label: "Mời ra sân" }, { id: "live", label: "Đang đánh" }, { id: "scheduled", label: "Sắp đánh" },
  { id: "finished", label: "Kết thúc" }, { id: "cancelled", label: "Đã huỷ" },
];

const courtRefLabel = (m: Match) => (m.court && m.courtReferee ? `TT sân ${matchCourt(m)} (${m.courtReferee.name})` : null);

export default function MatchesPage() {
  const { t, version, busy, setError } = useAdmin();
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [query, setQuery] = useState("");
  // Trực tiếp qua SSE; poll chỉ dự phòng.
  const { tick, matchEvent, live } = useLive(t.id);
  const matches = usePoll((s) => api<Match[]>(`/tournaments/${t.id}/matches${cat ? `?categoryId=${cat}` : ""}`, { signal: s }), [t.id, cat, version, tick], live ? 60_000 : 15_000);
  const patch = useMatchPatches(matchEvent);
  const list = useMemo(() => (matches.data ?? []).map(patch), [matches.data, patch]);
  const staff = usePoll((s) => api<Staff[]>(`/tournaments/${t.id}/staff`, { signal: s }), [t.id, version], 120_000);
  const [moving, setMoving] = useState<Match | null>(null);
  const [correcting, setCorrecting] = useState<Match | null>(null);
  /** Trận đang lưu trọng tài — chỉ khoá đúng ô đó, các ô khác vẫn chọn tiếp được. */
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const replace = (r: Match) => matches.mutate((list) => list.map((x) => (x.id === r.id ? r : x)));

  /**
   * Phân công trọng tài: đổi NGAY trên màn hình, gửi máy chủ, thay bằng trận máy chủ trả về.
   * Không tải lại danh sách trận / giải (trước đây ô chọn nhảy về tên cũ 1–2 giây chờ tải lại cả giải).
   * Lỗi → báo ở đầu trang và tải lại để hiện đúng trạng thái.
   */
  const lock = useRefLockConfirm();
  async function assignReferee(m: Match, refereeUserId: string) {
    const who = (staff.data ?? []).find((s) => s.user_id === refereeUserId);
    matches.mutate((list) => list.map((x) => (x.id === m.id ? { ...x, referee: who ? { id: who.user_id, name: who.full_name } : null, noReferee: refereeUserId === NO_REFEREE } : x)));
    setSaving((s) => new Set(s).add(m.id));
    try {
      const updated = await saveMatchReferee(m, refereeUserId, lock.confirm);
      if (updated) replace(updated); else void matches.refresh();
    } catch (e) {
      setError(`Phân công trọng tài trận ${m.a?.name ?? "?"} – ${m.b?.name ?? "?"} thất bại: ${(e as Error).message}`);
      void matches.refresh();
    } finally {
      setSaving((s) => { const n = new Set(s); n.delete(m.id); return n; });
    }
  }

  // "Mời ra sân" = đã gọi vào sân, chưa có điểm. "Sắp đánh" không gồm các trận đó (đã ở bộ lọc riêng).
  // "Chưa chọn TT" = trận mở chưa có trọng tài trận lẫn trọng tài sân, hoặc BTC chọn "Chưa có trọng tài".
  const byStatus = useMemo(() => list.filter((m) => m.status !== "bye" && (
    status === "all"
    || (status === "unassigned" ? ["pending", "scheduled", "live"].includes(m.status) && !m.referee && (m.noReferee || !(m.court && m.courtReferee))
      : status === "called" ? Boolean(m.calledAt) : m.status === status && !(status === "scheduled" && m.calledAt)))), [list, status]);
  const rows = useMemo(() => {
    const matcher = makeMatcher(query);
    if (!matcher) return byStatus;
    return byStatus.filter((m) => matcher.test([
      matchTitle(m), m.a?.code, m.b?.code, m.a?.name, m.b?.name, m.a?.club, m.b?.club,
      m.court ? `sân ${matchCourt(m)}` : "", m.referee?.name, m.courtReferee?.name,
    ].filter(Boolean).join(" ")));
  }, [byStatus, query]);
  /** Sân đang có trận (đang đánh / đã gọi) — làm mờ khi chuyển sân. */
  const busyCourts = useMemo(() => list.filter((m) => m.court && (m.status === "live" || m.calledAt)).map((m) => m.court!), [list]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Quản lý giải" title="Trận đấu & trọng tài" desc="BTC chọn trọng tài cho từng trận (chỉ trọng tài được chọn hoặc phụ trách sân mới vào chấm điểm được). Trận chưa chọn trọng tài chỉ BTC chấm được." />

      <NoRefereeHint staff={staff.data} slug={t.slug} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="atlas-filter-bar flex flex-wrap gap-1 bg-slate-100 p-1" role="group" aria-label="Lọc theo trạng thái">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={status === f.id} onClick={() => setStatus(f.id)}
              className="atlas-choice min-h-11 cursor-pointer rounded-full px-4 text-sm font-bold transition-colors">
              {f.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm font-bold text-slate-600">
          Nội dung
          <select value={cat} onChange={(e) => setCat(e.target.value)} className={`${textInputClass} w-auto cursor-pointer`}>
            <option value="">Tất cả</option>
            {t.categories.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
        </label>
      </div>

      <SearchBox value={query} onChange={setQuery} label="Tìm trận" placeholder="Mã đội (MS-A1), tên VĐV, CLB, bảng, sân, trọng tài…"
        shown={rows.length} total={byStatus.length} />

      <Card>
        {!matches.data ? <div className="p-4 sm:p-5"><CardSkeleton /></div> : rows.length === 0 ? (
          <EmptyState icon={<Swords className="w-10 h-10" />} title="Không có trận nào" desc="Thử bộ lọc khác, hoặc bốc thăm để tạo trận." />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 md:hidden">
              {rows.map((m) => (
                <li key={m.id} className={`space-y-2.5 p-4 text-sm ${m.status === "cancelled" ? "opacity-60" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">{matchTitle(m)}</span>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="tabular font-semibold text-slate-700">{fmtTime(m.scheduledAt)}</span>
                      {m.court && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">Sân {matchCourt(m)}</span>}
                      <StatusBadge status={m.status} called={Boolean(m.calledAt)} />
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 font-semibold text-slate-900">
                      {m.a?.name ?? "?"}{m.a?.disqualified && <DqBadge />} <span className="font-normal text-slate-400">vs</span> {m.b?.name ?? "?"}{m.b?.disqualified && <DqBadge />}
                    </p>
                    {m.games.length > 0 && <span className="tabular shrink-0 font-bold text-primary">{m.games.map((g) => g.join("-")).join(", ")}</span>}
                  </div>
                  <label className="block">
                    <span className="sr-only">Trọng tài trận {m.a?.name} gặp {m.b?.name}</span>
                    <select value={matchRefValue(m, m.court ? m.courtReferee?.id ?? null : null)} disabled={saving.has(m.id) || ["finished", "walkover", "cancelled"].includes(m.status)}
                      aria-busy={saving.has(m.id)} onChange={(e) => void assignReferee(m, e.target.value)}
                      className={`${textInputClass} cursor-pointer`}>
                      <MatchRefBaseOptions courtLabel={courtRefLabel(m)} />
                      <RefereeOptions staff={staff.data ?? []} notes={matchListNotes(list, m)} disableBusy={m.status === "live" || Boolean(m.calledAt)} />
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {["live", "finished", "walkover"].includes(m.status) && (
                      <Link href={`/bien-ban/${m.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-sm font-semibold text-slate-700 hover:border-slate-400"
                        aria-label={`Biên bản trận ${m.a?.name} gặp ${m.b?.name}`}>
                        <FileText className="w-4 h-4" aria-hidden />Biên bản
                      </Link>
                    )}
                    {["finished", "walkover"].includes(m.status) ? (
                      <Button variant="outline" className="flex-1 px-3" disabled={busy || !m.a || !m.b} onClick={() => setCorrecting(m)}>
                        <Pencil className="w-4 h-4" aria-hidden />Sửa kết quả
                      </Button>
                    ) : m.a && m.b && m.status !== "cancelled" ? (
                      <>
                        <Button variant="ghost" className="px-3.5" disabled={busy} onClick={() => setMoving(m)} aria-label={`Dời trận ${m.a?.name} gặp ${m.b?.name}`}>
                          <Clock className="w-4 h-4" aria-hidden />Dời
                        </Button>
                        <Link href={`/ref/${m.id}`} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-bold text-on-primary hover:bg-primary-hover">
                          <PenLine className="w-4 h-4" aria-hidden />Nhập điểm
                        </Link>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl md:block">
            <table className="w-full text-sm">
              <caption className="sr-only">Danh sách trận</caption>
              <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3">Giờ / Sân</th>
                  <th scope="col" className="py-3 pr-3">Trận</th>
                  <th scope="col" className="py-3 pr-3">Tỉ số</th>
                  <th scope="col" className="py-3 pr-3">Trọng tài</th>
                  <th scope="col" className="py-3 pr-5"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id} className={`border-t border-slate-100 align-top ${m.status === "cancelled" ? "opacity-60" : ""}`}>
                    <td className="tabular whitespace-nowrap px-5 py-3">
                      <span className="font-semibold text-slate-900">{fmtTime(m.scheduledAt)}</span>
                      {m.court && <span className="block text-xs text-slate-500">Sân {matchCourt(m)}</span>}
                    </td>
                    <td className="py-3 pr-3">
                      <span className="text-xs text-slate-500">{matchTitle(m)}</span>
                      <p className="mt-0.5 text-slate-900">
                        {m.a?.name ?? "?"}{m.a?.disqualified && <DqBadge />} <span className="text-slate-400">vs</span> {m.b?.name ?? "?"}{m.b?.disqualified && <DqBadge />}
                      </p>
                      <span className="mt-1 inline-block"><StatusBadge status={m.status} called={Boolean(m.calledAt)} /></span>
                    </td>
                    <td className="tabular py-3 pr-3 font-semibold">{m.games.map((g) => g.join("-")).join(", ") || "—"}</td>
                    <td className="py-3 pr-3">
                      <label className="sr-only" htmlFor={`ref-${m.id}`}>Trọng tài trận {m.a?.name} gặp {m.b?.name}</label>
                      <select id={`ref-${m.id}`} value={matchRefValue(m, m.court ? m.courtReferee?.id ?? null : null)} disabled={saving.has(m.id) || ["finished", "walkover", "cancelled"].includes(m.status)}
                        aria-busy={saving.has(m.id)} onChange={(e) => void assignReferee(m, e.target.value)}
                        className={`${textInputClass} min-w-40 cursor-pointer`}>
                        <MatchRefBaseOptions courtLabel={courtRefLabel(m)} />
                        <RefereeOptions staff={staff.data ?? []} notes={matchListNotes(list, m)} disableBusy={m.status === "live" || Boolean(m.calledAt)} />
                      </select>
                    </td>
                    <td className="whitespace-nowrap py-3 pr-5 text-right">
                      {["live", "finished", "walkover"].includes(m.status) && (
                        <Link href={`/bien-ban/${m.id}`} className="mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:border-slate-400"
                          aria-label={`Biên bản trận ${m.a?.name} gặp ${m.b?.name}`}>
                          <FileText className="w-4 h-4" aria-hidden />Biên bản
                        </Link>
                      )}
                      {["finished", "walkover"].includes(m.status) ? (
                        <Button variant="outline" className="px-3" disabled={busy || !m.a || !m.b}
                          onClick={() => setCorrecting(m)}>
                          <Pencil className="w-4 h-4" aria-hidden />Sửa kết quả
                        </Button>
                      ) : m.a && m.b && m.status !== "cancelled" ? (
                        <span className="inline-flex gap-2">
                        <Button variant="ghost" className="px-3" disabled={busy} onClick={() => setMoving(m)} aria-label={`Dời trận ${m.a?.name} gặp ${m.b?.name}`}>
                          <Clock className="w-4 h-4" aria-hidden />Dời
                        </Button>
                        <Link href={`/ref/${m.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-on-primary hover:bg-primary-hover">
                          <PenLine className="w-4 h-4" aria-hidden />Nhập điểm
                        </Link>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </Card>
      {lock.dialog}
      <MoveMatchModal key={moving?.id ?? "none"} match={moving} courts={t.courts} busyCourts={busyCourts} onClose={() => setMoving(null)} onDone={replace} />
      {correcting && <CorrectResultModal key={correcting.id} match={correcting} onClose={() => setCorrecting(null)} />}
    </div>
  );
}
