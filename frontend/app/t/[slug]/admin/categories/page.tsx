"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { ArrowLeftRight, ChevronDown, FileSpreadsheet, GitBranch, Pencil, Plus, RotateCcw, Search, Shuffle, Trash2, Users } from "lucide-react";
import { api } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { makeMatcher } from "../../../../lib/playerSearch";
import type { Category, Entry, Match } from "../../../../lib/types";
import { Button, Card, DqBadge, EmptyState, Field, Modal, PageHeader, Select, textInputClass } from "../../../../components/ui";
import { STAGE_LABEL, useAdmin } from "../AdminContext";
import { RoundRulesCard } from "./RoundRulesCard";
import { ManualGroups } from "./ManualGroups";
import { GroupRenamer } from "./GroupRenamer";
import { ManualKnockout } from "./ManualKnockout";

const ExcelPanel = dynamic(() => import("./ExcelPanel").then((m) => m.ExcelPanel), {
  loading: () => <p role="status" className="p-4 text-sm text-slate-500">Đang tải công cụ Excel…</p>,
});

type Format = "groups" | "knockout";

const PRESETS = {
  bwf: { label: "21 điểm, trần 30 (BWF)", pointsToWin: 21, maxPoints: 30 },
  p25: { label: "25 điểm, trần 31", pointsToWin: 25, maxPoints: 31 },
  p15: { label: "15 điểm, trần 21", pointsToWin: 15, maxPoints: 21 },
  p15cap: { label: "15 điểm (tối đa 15)", pointsToWin: 15, maxPoints: 15 },
  p11: { label: "11 điểm, trần 15", pointsToWin: 11, maxPoints: 15 },
} as const;

/** Dòng "Tên 1 / Tên 2 ; CLB" → entry (giải mở rộng: không ELO, không hạt giống). Dòng trống bỏ qua. */
/**
 * Mỗi dòng: `tên ; CLB ; MSSV ; SĐT` (đôi: `tên A / tên B ; CLB ; MSSV A / MSSV B ; SĐT A / SĐT B`).
 * Chỉ tên là bắt buộc; MSSV/SĐT giúp phân biệt người trùng tên và nhận ra một người đánh nhiều nội dung.
 */
function parseEntries(text: string, doubles: boolean) {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
    const [players = "", club = "", sids = "", phones = ""] = line.split(";").map((s) => s.trim());
    const pair = (v: string) => v.split("/").map((s) => s.trim());
    const [p1 = "", p2] = pair(players);
    const [s1, s2] = pair(sids);
    const [ph1, ph2] = pair(phones);
    return {
      player1Name: p1, player2Name: doubles ? (p2 ?? "") : null, club,
      player1StudentId: s1 || null, player1Phone: ph1 || null,
      ...(doubles ? { player2StudentId: s2 || null, player2Phone: ph2 || null } : {}),
    };
  });
}

export default function CategoriesPage() {
  const { t, version, busy, act } = useAdmin();
  const [catId, setCatId] = useState("");
  const [excelOpen, setExcelOpen] = useState(false);
  const [excelLoaded, setExcelLoaded] = useState(false);
  // Nội dung đang chọn bị xoá → tự quay về nội dung đầu tiên.
  const cat = t.categories.find((c) => c.id === catId) ?? t.categories[0];
  const cid = cat?.id ?? "";

  const entries = usePoll((s) => (cid ? api<Entry[]>(`/categories/${cid}/entries`, { signal: s }) : Promise.resolve([])), [cid, version], 30_000);
  const matches = usePoll((s) => (cid ? api<Match[]>(`/tournaments/${t.id}/matches?categoryId=${cid}`, { signal: s }) : Promise.resolve([])), [cid, version], 30_000);

  const [addOpen, setAddOpen] = useState(false);
  const [newCat, setNewCat] = useState({ code: "MS", name: "Đơn nam", isDoubles: false, format: "groups" as Format, groupCount: 2, advancePerGroup: 2, preset: "bwf" as keyof typeof PRESETS, gamesToWin: 2, thirdPlace: false });
  const [bulk, setBulk] = useState("");
  const [swap, setSwap] = useState({ a: "", b: "" });
  const [editing, setEditing] = useState<{ e: Entry; p1: string; p2: string; club: string } | null>(null);

  const list = entries.data ?? [];
  const started = (m: Match) => !["bye", "cancelled"].includes(m.status) && (["live", "finished", "walkover"].includes(m.status) || m.games.length > 0);
  const groupsStarted = (matches.data ?? []).some((m) => m.stage === "group" && started(m));
  const anyStarted = (matches.data ?? []).some(started);
  // Mọi trận vòng bảng đã có kết quả (hoặc bị huỷ) → mới tạo được nhánh loại trực tiếp.
  const groupMatches = (matches.data ?? []).filter((m) => m.stage === "group");
  const groupsDone = matches.data !== undefined && groupMatches.every((m) => ["finished", "walkover", "bye", "cancelled"].includes(m.status));
  const swapA = list.find((x) => x.id === swap.a);
  // Danh sách đội: thu gọn mặc định khi dài (> 8), tìm theo tên / CLB / mã đội.
  const [listOpen, setListOpen] = useState<Record<string, boolean>>({});
  const [listQuery, setListQuery] = useState("");
  const open = listOpen[cid] ?? list.length <= 8;
  const listMatcher = makeMatcher(listQuery);
  const shown = listMatcher ? list.filter((e) => listMatcher.test(`${e.name} ${e.club} ${e.code ?? ""} ${e.group_name ? `bảng ${e.group_name}` : ""}`)) : list;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Quản lý giải" title="Nội dung & VĐV" desc="Thêm nội dung, nhập danh sách đăng ký, bốc thăm ngẫu nhiên và điều hành đội."
        actions={<Button onClick={() => setAddOpen(true)}><Plus className="w-4 h-4" aria-hidden />Thêm nội dung</Button>} />

      <section className="rounded-xl border border-slate-200 bg-surface">
        <button type="button" aria-expanded={excelOpen} aria-controls="excel-tools" onClick={() => { setExcelLoaded(true); setExcelOpen((v) => !v); }} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-sm font-bold text-slate-800">
          <FileSpreadsheet className="h-5 w-5 shrink-0 text-primary" aria-hidden /><span className="flex-1">Nhập / xuất Excel</span><ChevronDown className={`h-4 w-4 transition-transform ${excelOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
        <div id="excel-tools" hidden={!excelOpen}>{excelLoaded && <ExcelPanel current={cat} />}</div>
      </section>

      {t.categories.length === 0 ? (
        <Card><EmptyState icon={<Users className="w-10 h-10" />} title="Chưa có nội dung thi đấu" desc="Tạo nội dung đầu tiên, ví dụ Đơn nam (MS) hoặc Đôi nam nữ (XD)."
          action={<Button onClick={() => setAddOpen(true)}><Plus className="w-4 h-4" aria-hidden />Thêm nội dung</Button>} /></Card>
      ) : (
        <div role="tablist" aria-label="Chọn nội dung" className="flex flex-wrap gap-2">
          {t.categories.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={c.id === cid} onClick={() => { setCatId(c.id); setSwap({ a: "", b: "" }); }}
              className="atlas-choice atlas-filter min-h-11 cursor-pointer rounded-full px-4 text-sm transition-colors">
              <strong>{c.code}</strong> · {c.entry_count} đội · {STAGE_LABEL[c.stage]}
            </button>
          ))}
        </div>
      )}

      {cat && (
        <Card title={`${cat.code} — ${cat.name}`} actions={<>
          <CategoryActions cat={cat} entries={list} matches={matches.data ?? []} groupsStarted={groupsStarted} groupsDone={groupsDone} anyStarted={anyStarted} />
          <CategoryCrud cat={cat} entryCount={list.length} anyStarted={anyStarted} onDeleted={() => setCatId("")} />
        </>}>
          <p className="-mt-2 mb-5 text-sm text-slate-500">
            {cat.is_doubles ? "Đôi" : "Đơn"} · {cat.format === "knockout" ? "Loại trực tiếp, không chia bảng" : `${cat.group_count} bảng · ${cat.advance_per_group} đội/bảng đi tiếp`} · {cat.points_to_win} điểm{cat.max_points > cat.points_to_win ? ` (trần ${cat.max_points})` : " (tối đa)"} · {cat.games_to_win === 1 ? "1 game" : `thắng ${cat.games_to_win}/${cat.games_to_win * 2 - 1} game`}
            {cat.third_place && " · Có tranh hạng Ba–Tư"}
          </p>

          {cat.stage === "setup" && (
            <form className="mb-6 grid gap-3 rounded-2xl bg-slate-50 p-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await act(() => api(`/categories/${cat.id}/entries`, { method: "POST", body: { entries: parseEntries(bulk, cat.is_doubles) } }), "Đã thêm đội")) setBulk("");
              }}>
              <label className="flex flex-col gap-2 text-sm">
                <span className="font-bold text-slate-600">Dán danh sách đăng ký (mỗi dòng 1 {cat.is_doubles ? "cặp" : "VĐV"}) — hoặc dùng Nhập từ Excel ở trên</span>
                <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={5} required className={`${textInputClass} font-mono text-sm`}
                  placeholder={cat.is_doubles ? "Nguyễn An / Trần Chi ; CLB Quận 7 ; 21520001 / 21520002 ; 0901234567 / 0912345678\nLê Bình / Phạm Dung" : "Nguyễn An ; CLB Quận 7 ; 21520001 ; 0901234567\nLê Bình"} />
                <span className="text-xs text-slate-500">Định dạng: tên{cat.is_doubles ? " / tên" : ""} ; CLB ; MSSV{cat.is_doubles ? " / MSSV" : ""} ; SĐT{cat.is_doubles ? " / SĐT" : ""} — chỉ tên là bắt buộc; MSSV/SĐT giúp phân biệt người trùng tên. Bốc thăm <strong>ngẫu nhiên</strong> và tự tách VĐV cùng CLB {cat.format === "knockout" ? "ra xa nhau trên nhánh" : "ra các bảng"}.</span>
              </label>
              <div><Button type="submit" disabled={busy}><Plus className="w-4 h-4" aria-hidden />Thêm vào danh sách</Button></div>
            </form>
          )}

          {cat.stage === "groups" && (
            <form className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl bg-slate-50 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void act(() => api(`/categories/${cat.id}/swap`, { method: "POST", body: { entryA: swap.a, entryB: swap.b } }), "Đã đổi bảng & tạo lại lịch vòng tròn 2 bảng")
                  .then((ok) => ok && setSwap({ a: "", b: "" }));
              }}>
              <div className="min-w-0 w-full sm:w-auto sm:min-w-56 sm:flex-1">
                <Select label="Đổi chỗ đội" value={swap.a} required onChange={(e) => setSwap({ a: e.target.value, b: "" })}>
                  <option value="">— Chọn đội —</option>
                  {list.filter((x) => !x.disqualified_at && x.group_id).map((x) => <option key={x.id} value={x.id}>Bảng {x.group_name} · {x.name}</option>)}
                </Select>
              </div>
              <ArrowLeftRight className="hidden sm:block mb-3.5 w-5 h-5 text-primary" aria-hidden />
              <div className="min-w-0 w-full sm:w-auto sm:min-w-56 sm:flex-1">
                <Select label="với đội ở bảng khác" value={swap.b} required disabled={!swapA} onChange={(e) => setSwap({ ...swap, b: e.target.value })}>
                  <option value="">— Chọn đội —</option>
                  {list.filter((x) => !x.disqualified_at && x.group_id && x.group_id !== swapA?.group_id).map((x) => <option key={x.id} value={x.id}>Bảng {x.group_name} · {x.name}</option>)}
                </Select>
              </div>
              <Button type="submit" variant="outline" className="w-full sm:w-auto" disabled={busy || !swap.a || !swap.b}>Đổi bảng</Button>
              <p className="w-full text-xs text-slate-500">Chỉ đổi được khi 2 bảng chưa có trận nào được nhập điểm. Lịch vòng tròn của 2 bảng được tạo lại.</p>
            </form>
          )}

          {cat.stage !== "setup" && <GroupRenamer key={cat.id} cat={cat} entries={list} />}

          {list.length === 0 ? <EmptyState icon={<Users className="w-10 h-10" />} title="Chưa có đội nào" desc={cat.stage === "setup" ? "Dán danh sách ở ô phía trên hoặc bấm Nhập từ Excel." : undefined} /> : (
            <section className="rounded-xl border border-slate-200">
              <button type="button" aria-expanded={open} aria-controls="entry-list" onClick={() => setListOpen({ ...listOpen, [cid]: !open })}
                className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left text-sm font-bold text-slate-800">
                <Users className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span className="flex-1">Danh sách {cat.is_doubles ? "cặp" : "VĐV"} · {list.length}{open ? "" : " — bấm để mở"}</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
              </button>
              <div id="entry-list" hidden={!open} className="border-t border-slate-100 p-3">
              <label className="relative mb-3 block">
                <span className="sr-only">Tìm trong danh sách</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input type="search" value={listQuery} onChange={(e) => setListQuery(e.target.value)}
                  placeholder={`Tìm tên VĐV, cặp, CLB hoặc mã (vd ${cat.code}-A1)…`} className={`${textInputClass} pl-9 sm:pl-9`} />
              </label>
              {listMatcher && <p className="mb-2 text-xs text-slate-500">{shown.length}/{list.length} khớp</p>}
              <div className="max-h-[32rem] overflow-y-auto">
              <ul className="space-y-2.5 md:hidden">
                {shown.map((e) => {
                  const isDq = Boolean(e.disqualified_at);
                  const canEdit = !isDq && !e.has_played && cat.stage !== "completed";
                  return (
                    <li key={e.id} className={`flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-slate-100 p-3 text-sm ${isDq ? "text-slate-400" : ""}`}>
                      <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-2.5">
                        {e.group_name && <span className="inline-grid h-7 min-w-7 shrink-0 place-items-center rounded-lg bg-black px-1 text-xs font-bold text-white">{e.group_name}</span>}
                        <div className="min-w-0">
                          <p className={`font-semibold ${isDq ? "line-through" : "text-slate-900"}`}>{e.name}{isDq && <DqBadge reason={e.dq_reason} />}</p>
                          {isDq && e.dq_reason && <p className="text-xs">Lý do: {e.dq_reason}</p>}
                          <p className="mt-0.5 text-xs text-slate-500">
                            {e.code && <strong className="text-slate-700">{e.code} · </strong>}{e.club || "Không CLB"}{e.draw_lot !== null && ` · Thăm #${e.draw_lot}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {canEdit && (
                          <Button variant="ghost" className="px-3" disabled={busy} aria-label={`Sửa ${e.name}`}
                            onClick={() => setEditing({ e, p1: e.player1_name, p2: e.player2_name ?? "", club: e.club })}>
                            <Pencil className="w-4 h-4" aria-hidden />Sửa
                          </Button>
                        )}
                        {cat.stage === "setup" && (
                          <Button variant="danger" className="px-3" disabled={busy} aria-label={`Xoá ${e.name}`}
                            onClick={() => act(() => api(`/entries/${e.id}`, { method: "DELETE" }), `Đã xoá ${e.name}`)}>
                            <Trash2 className="w-4 h-4" aria-hidden />Xoá
                          </Button>
                        )}
                        {isDq && (cat.stage === "setup" || (cat.stage === "groups" && e.group_id)) && (
                          <Button variant="outline" className="px-3" disabled={busy}
                            onClick={() => act(() => api(`/entries/${e.id}/reinstate`, { method: "POST" }), `Đã huỷ truất quyền ${e.name}`)}>
                            <RotateCcw className="w-4 h-4" aria-hidden />Huỷ truất quyền
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto rounded-xl md:block">
              <table className="w-full text-sm">
                <caption className="sr-only">Danh sách đội nội dung {cat.code}</caption>
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-5 py-3 sm:px-6">Bảng · Mã</th>
                    <th scope="col" className="py-3 pr-3">Đội / VĐV</th>
                    <th scope="col" className="py-3 pr-3">CLB</th>
                    <th scope="col" className="py-3 pr-3 text-right"><abbr title="Bốc thăm phụ — phá hoà cuối cùng ở bảng xếp hạng">Thăm</abbr></th>
                    <th scope="col" className="py-3 pr-5 sm:pr-6"><span className="sr-only">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => {
                    const isDq = Boolean(e.disqualified_at);
                    const canEdit = !isDq && !e.has_played && cat.stage !== "completed";
                    return (
                      <tr key={e.id} className={`border-t border-slate-100 ${isDq ? "text-slate-400" : ""}`}>
                        <td className="px-5 py-3 sm:px-6">
                          {e.group_name ? (
                            <span className="flex items-center gap-2">
                              <span className="inline-grid h-7 min-w-7 place-items-center rounded-lg bg-black px-1 text-xs font-bold text-white">{e.group_name}</span>
                              {e.code && <span className="tabular whitespace-nowrap text-xs font-bold text-slate-600">{e.code}</span>}
                            </span>
                          ) : "—"}
                        </td>
                        <th scope="row" className="py-3 pr-3 text-left font-semibold">
                          <span className={isDq ? "line-through" : "text-slate-900"}>{e.name}</span>
                          {isDq && <><DqBadge reason={e.dq_reason} />{e.dq_reason && <span className="block text-xs font-normal">Lý do: {e.dq_reason}</span>}</>}
                        </th>
                        <td className="py-3 pr-3 text-slate-600">{e.club || "—"}</td>
                        <td className="tabular py-3 pr-3 text-right text-slate-500">{e.draw_lot ?? "—"}</td>
                        <td className="py-2 pr-5 sm:pr-6">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {canEdit && (
                              <Button variant="ghost" className="px-3" disabled={busy} aria-label={`Sửa ${e.name}`}
                                onClick={() => setEditing({ e, p1: e.player1_name, p2: e.player2_name ?? "", club: e.club })}>
                                <Pencil className="w-4 h-4" aria-hidden /><span className="hidden md:inline">Sửa</span>
                              </Button>
                            )}
                            {cat.stage === "setup" && (
                              <Button variant="danger" className="px-3" disabled={busy} aria-label={`Xoá ${e.name}`}
                                onClick={() => act(() => api(`/entries/${e.id}`, { method: "DELETE" }), `Đã xoá ${e.name}`)}>
                                <Trash2 className="w-4 h-4" aria-hidden /><span className="hidden md:inline">Xoá</span>
                              </Button>
                            )}
                            {isDq && (cat.stage === "setup" || (cat.stage === "groups" && e.group_id)) && (
                              <Button variant="outline" className="px-3" disabled={busy}
                                onClick={() => act(() => api(`/entries/${e.id}/reinstate`, { method: "POST" }), `Đã huỷ truất quyền ${e.name}`)}>
                                <RotateCcw className="w-4 h-4" aria-hidden />Huỷ truất quyền
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
              </div>
              </div>
            </section>
          )}

          {/* key: đổi nội dung / danh sách đội đổi (thêm, xoá, bốc thăm) → nạp lại bản nháp chia bảng */}
          {cat.format !== "knockout" && (cat.stage === "setup" || (cat.stage === "groups" && !groupsStarted)) && (
            <ManualGroups key={`${cat.id}:${cat.group_count}:${list.map((e) => `${e.id}${e.group_name ?? ""}${e.disqualified_at ? "x" : ""}`).join(",")}`}
              cat={cat} entries={list} />
          )}
        </Card>
      )}

      {/* key: đổi nội dung / vừa lưu → nạp lại bản nháp từ dữ liệu mới */}
      {cat && <RoundRulesCard key={`${cat.id}:${JSON.stringify(cat.round_rules ?? {})}:${matches.data ? 1 : 0}`} cat={cat} matches={matches.data ?? []} />}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Thêm nội dung thi đấu" maxWidth="max-w-xl">
        <form className="grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const p = PRESETS[newCat.preset];
            const ok = await act(() => api(`/tournaments/${t.id}/categories`, {
              method: "POST",
              body: { code: newCat.code, name: newCat.name, isDoubles: newCat.isDoubles, format: newCat.format, groupCount: newCat.groupCount,
                 advancePerGroup: newCat.advancePerGroup, pointsToWin: p.pointsToWin, maxPoints: p.maxPoints, gamesToWin: newCat.gamesToWin,
                 thirdPlace: newCat.thirdPlace },
            }), `Đã thêm nội dung ${newCat.code}`);
            if (ok) setAddOpen(false);
          }}>
          <Field label="Mã" required pattern="[A-Z0-9]{1,10}" value={newCat.code} onChange={(e) => setNewCat({ ...newCat, code: e.target.value.toUpperCase() })} hint="MS, WS, MD, WD, XD…" />
          <Field label="Tên" required value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} />
          <Select label="Loại" value={newCat.isDoubles ? "d" : "s"} onChange={(e) => setNewCat({ ...newCat, isDoubles: e.target.value === "d" })}>
            <option value="s">Đơn</option><option value="d">Đôi</option>
          </Select>
          <FormatSelect value={newCat.format} onChange={(format) => setNewCat({ ...newCat, format })} />
          {newCat.format === "groups" && <>
            <Field label="Số bảng" type="number" inputMode="numeric" min={1} max={32} value={newCat.groupCount} onChange={(e) => setNewCat({ ...newCat, groupCount: Number(e.target.value) })} />
            <Field label="Số đội đi tiếp / bảng" type="number" inputMode="numeric" min={1} max={4} value={newCat.advancePerGroup} onChange={(e) => setNewCat({ ...newCat, advancePerGroup: Number(e.target.value) })} />
          </>}
          <Select label="Luật điểm" value={newCat.preset} onChange={(e) => setNewCat({ ...newCat, preset: e.target.value as keyof typeof PRESETS })}>
            {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          <Select label="Thể thức" value={newCat.gamesToWin} onChange={(e) => setNewCat({ ...newCat, gamesToWin: Number(e.target.value) })}>
            <option value={2}>Thắng 2/3 game</option><option value={1}>1 game</option>
          </Select>
          <ThirdPlaceOption checked={newCat.thirdPlace} onChange={(thirdPlace) => setNewCat({ ...newCat, thirdPlace })} />
          <div className="flex items-end justify-end gap-2 sm:col-span-2">
            <Button variant="ghost" onClick={() => setAddOpen(false)}>Huỷ</Button>
            <Button type="submit" disabled={busy}>Thêm nội dung</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={`Sửa đội: ${editing?.e.name ?? ""}`}>
        {editing && cat && (
          <form className="grid gap-4"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const ok = await act(() => api(`/entries/${editing.e.id}`, { method: "PATCH", body: { player1Name: editing.p1, player2Name: cat.is_doubles ? editing.p2 : null, club: editing.club } }), "Đã cập nhật đội");
              if (ok) setEditing(null);
            }}>
            <Field label="VĐV 1" required value={editing.p1} onChange={(ev) => setEditing({ ...editing, p1: ev.target.value })} />
            {cat.is_doubles && <Field label="VĐV 2 (đồng đội)" required value={editing.p2} onChange={(ev) => setEditing({ ...editing, p2: ev.target.value })} />}
            <Field label="CLB" value={editing.club} onChange={(ev) => setEditing({ ...editing, club: ev.target.value })} hint="Chỉ sửa được khi đội chưa thi đấu trận nào." />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>Huỷ</Button>
              <Button type="submit" disabled={busy}>Lưu</Button>
            </div>
          </form>
        )}
      </Modal>

    </div>
  );
}

function FormatSelect({ value, onChange, disabled }: { value: Format; onChange: (value: Format) => void; disabled?: boolean }) {
  return (
    <div className="sm:col-span-2">
      <Select label="Hình thức thi đấu" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Format)}>
        <option value="groups">Vòng bảng → loại trực tiếp</option>
        <option value="knockout">Loại trực tiếp, không chia bảng</option>
      </Select>
      <p className="mt-1 text-xs text-slate-500">
        {value === "knockout"
          ? "Bốc thăm xếp thẳng mọi đội vào nhánh (8 đội → tứ kết). Số đội không phải 2, 4, 8, 16… thì có lượt miễn đấu."
          : "Đánh vòng tròn trong bảng, các đội đứng đầu bảng vào nhánh loại trực tiếp."}
      </p>
    </div>
  );
}

function ThirdPlaceOption({ checked, onChange, disabled }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-sm sm:col-span-2">
      <input className="mt-1 accent-primary" type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span><strong>Tranh hạng Ba–Tư</strong><br /><span className="text-xs text-slate-500">
        {disabled ? "Đã tạo nhánh, không thể đổi." : "Hai đội thua bán kết gặp nhau; mặc định theo Bán kết hoặc đặt riêng trong Luật điểm theo vòng."}
      </span></span>
    </label>
  );
}

/**
 * Sửa / xoá nội dung. Các trường bị khoá theo giai đoạn được tắt kèm lý do (server vẫn kiểm tra lại):
 * đơn/đôi khi đã có đội; số bảng & số đội đi tiếp khi đã bốc thăm; luật điểm khi đã có trận bắt đầu.
 * Xoá chỉ khi chưa trận nào bắt đầu, và phải gõ đúng mã nội dung để xác nhận.
 */
function CategoryCrud({ cat, entryCount, anyStarted, onDeleted }: { cat: Category; entryCount: number; anyStarted: boolean; onDeleted: () => void }) {
  const { busy, act } = useAdmin();
  const presetOf = (c: Category) => (Object.entries(PRESETS).find(([, p]) => p.pointsToWin === c.points_to_win && p.maxPoints === c.max_points)?.[0] ?? "keep") as keyof typeof PRESETS | "keep";
  const init = () => ({ code: cat.code, name: cat.name, isDoubles: cat.is_doubles, format: (cat.format ?? "groups") as Format, groupCount: cat.group_count, advancePerGroup: cat.advance_per_group, preset: presetOf(cat), gamesToWin: cat.games_to_win, thirdPlace: Boolean(cat.third_place) });
  const [edit, setEdit] = useState<ReturnType<typeof init> | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const drawn = cat.stage !== "setup";
  const bracketCreated = cat.stage === "knockout" || cat.stage === "completed";
  const lockDoubles = drawn || entryCount > 0;

  return (
    <>
      <Button variant="ghost" className="px-3" disabled={busy} onClick={() => setEdit(init())} aria-label={`Sửa nội dung ${cat.code}`}>
        <Pencil className="w-4 h-4" aria-hidden /><span className="hidden md:inline">Sửa</span>
      </Button>
      <Button variant="danger" className="px-3" disabled={busy || anyStarted} onClick={() => setDel("")} aria-label={`Xoá nội dung ${cat.code}`}
        title={anyStarted ? "Đã có trận được nhập điểm — không thể xoá" : undefined}>
        <Trash2 className="w-4 h-4" aria-hidden /><span className="hidden md:inline">Xoá</span>
      </Button>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} title={`Sửa nội dung ${cat.code}`} maxWidth="max-w-xl">
        {edit && (
          <form className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const p = edit.preset === "keep" ? null : PRESETS[edit.preset];
              const body = {
                code: edit.code, name: edit.name, isDoubles: edit.isDoubles, format: edit.format, groupCount: edit.groupCount,
                 advancePerGroup: edit.advancePerGroup, gamesToWin: edit.gamesToWin, thirdPlace: edit.thirdPlace,
                ...(p ? { pointsToWin: p.pointsToWin, maxPoints: p.maxPoints } : {}),
              };
              if (await act(() => api(`/categories/${cat.id}`, { method: "PATCH", body }), `Đã cập nhật nội dung ${edit.code}`)) setEdit(null);
            }}>
            <Field label="Mã" required pattern="[A-Z0-9]{1,10}" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} hint="MS, WS, MD, WD, XD…" />
            <Field label="Tên" required maxLength={100} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <Select label="Loại" value={edit.isDoubles ? "d" : "s"} disabled={lockDoubles} onChange={(e) => setEdit({ ...edit, isDoubles: e.target.value === "d" })}>
              <option value="s">Đơn</option><option value="d">Đôi</option>
            </Select>
            <FormatSelect value={edit.format} disabled={anyStarted} onChange={(format) => setEdit({ ...edit, format })} />
            {drawn && edit.format !== (cat.format ?? "groups") && (
              <p role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 sm:col-span-2">
                Đổi hình thức sẽ <strong>huỷ kết quả bốc thăm</strong> hiện tại ({cat.stage === "groups" ? "các bảng và lịch vòng bảng" : "nhánh đấu"}) và đưa nội dung về <strong>nhận đăng ký</strong>. Sau khi lưu, bấm bốc thăm lại.
              </p>
            )}
            {edit.format === "groups" && <>
              <Field label="Số bảng" type="number" inputMode="numeric" min={1} max={32} disabled={drawn} value={edit.groupCount}
                onChange={(e) => setEdit({ ...edit, groupCount: Number(e.target.value) })} />
              <Field label="Số đội đi tiếp / bảng" type="number" inputMode="numeric" min={1} max={4} disabled={drawn} value={edit.advancePerGroup}
                onChange={(e) => setEdit({ ...edit, advancePerGroup: Number(e.target.value) })} />
            </>}
            <Select label="Luật điểm mặc định" value={edit.preset} disabled={anyStarted} onChange={(e) => setEdit({ ...edit, preset: e.target.value as keyof typeof PRESETS | "keep" })}>
              {edit.preset === "keep" && <option value="keep">Giữ nguyên ({cat.points_to_win}, trần {cat.max_points})</option>}
              {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            <Select label="Thể thức" value={edit.gamesToWin} disabled={anyStarted} onChange={(e) => setEdit({ ...edit, gamesToWin: Number(e.target.value) })}>
              <option value={2}>Thắng 2/3 game</option><option value={1}>1 game</option>
            </Select>
            <ThirdPlaceOption checked={edit.thirdPlace} disabled={bracketCreated} onChange={(thirdPlace) => setEdit({ ...edit, thirdPlace })} />
            <ul className="space-y-1 text-xs text-slate-500 sm:col-span-2">
              {lockDoubles && <li>• Đơn/đôi chỉ đổi được khi nội dung chưa có đội nào.</li>}
              {drawn && <li>• Đã bốc thăm: không đổi số bảng / số đội đi tiếp{anyStarted ? "" : " (đổi hình thức thì được — sẽ huỷ kết quả bốc thăm)"}.</li>}
              {anyStarted && <li>• Đã có trận bắt đầu: không đổi hình thức thi đấu.</li>}
              {anyStarted && <li>• Đã có trận bắt đầu: không đổi luật điểm / thể thức.</li>}
            </ul>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setEdit(null)}>Huỷ</Button>
              <Button type="submit" disabled={busy}>Lưu thay đổi</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={del !== null} onClose={() => setDel(null)} title={`Xoá nội dung ${cat.code}?`}>
        <form className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api(`/categories/${cat.id}`, { method: "DELETE" }), `Đã xoá nội dung ${cat.code}`)) { setDel(null); onDeleted(); }
          }}>
          <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">
            Xoá <strong>{cat.code} — {cat.name}</strong> cùng <strong>{entryCount} đội</strong>, toàn bộ bảng đấu và lịch của nội dung này. Không thể hoàn tác. Nhật ký thao tác vẫn được giữ.
          </p>
          <Field label={`Gõ "${cat.code}" để xác nhận`} required value={del ?? ""} onChange={(e) => setDel(e.target.value.toUpperCase())} autoComplete="off" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDel(null)}>Huỷ</Button>
            <Button type="submit" variant="primary" disabled={busy || del !== cat.code}><Trash2 className="w-4 h-4" aria-hidden />Xoá vĩnh viễn</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function CategoryActions({ cat, entries, matches, groupsStarted, groupsDone, anyStarted }: { cat: Category; entries: Entry[]; matches: Match[]; groupsStarted: boolean; groupsDone: boolean; anyStarted: boolean }) {
  const entryCount = entries.filter((e) => !e.disqualified_at).length;
  if (cat.format === "knockout") return <DirectKnockoutActions cat={cat} entries={entries} matches={matches} entryCount={entryCount} anyStarted={anyStarted} />;
  if (cat.stage === "knockout") return <GroupKnockoutRedo cat={cat} matches={matches} />;
  return <GroupActions cat={cat} entryCount={entryCount} groupsStarted={groupsStarted} groupsDone={groupsDone} />;
}

/**
 * Nội dung vòng bảng đã tạo nhánh: BTC tạo lại nhánh tự động (theo thứ hạng bảng) hoặc sửa cặp đấu thủ công
 * khi chưa trận nào của nhánh có điểm — `POST /categories/:id/knockout` (máy chủ kiểm tra lại, kể cả trận đang gọi ra sân).
 */
function GroupKnockoutRedo({ cat, matches }: { cat: Category; matches: Match[] }) {
  const { busy, act } = useAdmin();
  const [confirm, setConfirm] = useState(false);
  const ko = matches.filter((m) => m.stage === "knockout");
  const koStarted = ko.some((m) => !["bye", "cancelled"].includes(m.status) && (["live", "finished", "walkover"].includes(m.status) || m.games.length > 0));
  const scheduled = ko.filter((m) => m.scheduledAt && ["pending", "scheduled"].includes(m.status)).length;
  const reason = "Đã có trận của nhánh được nhập điểm";
  return (
    <>
      <Button variant="outline" disabled={busy || koStarted} title={koStarted ? reason : "Xếp lại nhánh theo thứ hạng các bảng"}
        onClick={() => setConfirm(true)}>
        <RotateCcw className="w-4 h-4" aria-hidden />Tạo lại nhánh
      </Button>
      <ManualKnockout cat={cat} current={matches} disabled={koStarted} disabledReason={reason} />
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Tạo lại nhánh ${cat.code}?`}>
        <p className="text-sm text-slate-600">
          Nhánh hiện tại bị thay bằng nhánh <strong>xếp tự động theo thứ hạng các bảng</strong>. Muốn tự chọn cặp nào gặp cặp nào, dùng <strong>Sửa cặp đấu</strong>.
        </p>
        {scheduled > 0 && (
          <p role="alert" className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
            <strong>{scheduled} trận đã xếp giờ / sân sẽ mất lịch.</strong> Sau khi tạo lại, vào <strong>Xếp lịch sân</strong> để xếp lại vòng loại trực tiếp.
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>Huỷ</Button>
          <Button variant="primary" disabled={busy}
            onClick={async () => {
              setConfirm(false);
              await act(() => api(`/categories/${cat.id}/knockout`, { method: "POST" }), "Đã tạo lại nhánh loại trực tiếp");
            }}>
            <RotateCcw className="w-4 h-4" aria-hidden />Tạo lại
          </Button>
        </div>
      </Modal>
    </>
  );
}

/**
 * Nội dung loại trực tiếp (không chia bảng): bốc thăm xếp thẳng mọi đội vào nhánh (hoặc nhánh thủ công);
 * bốc lại (ngẫu nhiên hoặc xếp lại cặp bằng nhánh thủ công) được khi chưa trận nào của nhánh có điểm — `POST /categories/:id/draw`.
 */
function DirectKnockoutActions({ cat, entries, matches, entryCount, anyStarted }: { cat: Category; entries: Entry[]; matches: Match[]; entryCount: number; anyStarted: boolean }) {
  const { busy, act } = useAdmin();
  const [confirm, setConfirm] = useState(false);
  if (cat.stage !== "setup" && cat.stage !== "knockout") return null;
  const redraw = cat.stage === "knockout";
  const need = cat.third_place ? 4 : 2;
  let size = 1;
  while (size < entryCount) size *= 2;
  const firstRound = size <= 2 ? "chung kết" : size === 4 ? "bán kết" : size === 8 ? "tứ kết" : `vòng 1/${size / 2}`;
  return (
    <>
      <Button variant={redraw ? "outline" : "primary"} disabled={busy || entryCount < need || (redraw && anyStarted)}
        title={redraw && anyStarted ? "Đã có trận được nhập điểm" : entryCount < need ? `Cần ít nhất ${need} đội` : undefined}
        onClick={() => setConfirm(true)}>
        <Shuffle className="w-4 h-4" aria-hidden />{redraw ? "Bốc thăm lại" : "Bốc thăm nhánh đấu"}
      </Button>
      <ManualKnockout cat={cat} entries={entries} current={redraw ? matches : undefined}
        disabled={redraw && anyStarted} disabledReason="Đã có trận được nhập điểm" />
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`${redraw ? "Bốc thăm lại" : "Bốc thăm"} ${cat.code}?`}>
        <p className="text-sm text-slate-600">
          Xếp ngẫu nhiên <strong>{entryCount} {cat.is_doubles ? "cặp" : "VĐV"}</strong> thẳng vào nhánh loại trực tiếp, đánh từ <strong>{firstRound}</strong>
          {size > entryCount && <> (<strong>{size - entryCount} lượt miễn đấu</strong>)</>}; đội cùng CLB được xếp xa nhau trên nhánh.
          {redraw
            ? <> Nhánh hiện tại và lịch đã xếp của nó sẽ bị thay thế.</>
            : <> Sau khi bốc, nội dung <strong>không nhận thêm / xoá đội</strong> nữa; vẫn bốc lại được khi chưa có trận nào có điểm.</>}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>Huỷ</Button>
          <Button variant="primary" disabled={busy}
            onClick={async () => {
              setConfirm(false);
              await act(() => api(`/categories/${cat.id}/draw`, { method: "POST" }), redraw ? "Đã bốc thăm lại nhánh đấu" : "Đã bốc thăm & tạo nhánh loại trực tiếp");
            }}>
            <Shuffle className="w-4 h-4" aria-hidden />{redraw ? "Bốc lại" : "Bốc thăm"}
          </Button>
        </div>
      </Modal>
    </>
  );
}

function GroupActions({ cat, entryCount, groupsStarted, groupsDone }: { cat: Category; entryCount: number; groupsStarted: boolean; groupsDone: boolean }) {
  const { t, busy, act } = useAdmin();
  const [confirmDraw, setConfirmDraw] = useState(false);
  const [confirmRedraw, setConfirmRedraw] = useState(false);
  /** Số trận vòng bảng của nội dung đã xếp giờ — bốc lại sẽ mất lịch này. */
  const [scheduled, setScheduled] = useState<number | null>(null);
  const openRedraw = async () => {
    setScheduled(null);
    setConfirmRedraw(true);
    try {
      const ms = await api<Match[]>(`/tournaments/${t.id}/matches?categoryId=${cat.id}`);
      setScheduled(ms.filter((m) => m.stage === "group" && m.scheduledAt && ["pending", "scheduled"].includes(m.status)).length);
    } catch { setScheduled(null); }
  };
  if (cat.stage === "setup") {
    return (
      <>
        <Button variant="primary" disabled={busy || entryCount < cat.group_count * 2}
          title={entryCount < cat.group_count * 2 ? `Cần ít nhất ${cat.group_count * 2} đội` : undefined}
          onClick={() => setConfirmDraw(true)}>
          <Shuffle className="w-4 h-4" aria-hidden />Bốc thăm {cat.group_count} bảng
        </Button>
        <Modal open={confirmDraw} onClose={() => setConfirmDraw(false)} title={`Bốc thăm ${cat.code}?`}>
          <p className="text-sm text-slate-600">
            Chia <strong>{entryCount} {cat.is_doubles ? "cặp" : "VĐV"}</strong> vào <strong>{cat.group_count} bảng</strong> ngẫu nhiên (tự tách cùng CLB) và tạo lịch vòng tròn.
            Sau khi bốc, nội dung <strong>không nhận thêm / xoá đội</strong> nữa; vẫn bốc lại được khi chưa có trận nào có điểm.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDraw(false)}>Huỷ</Button>
            <Button variant="primary" disabled={busy}
              onClick={async () => {
                setConfirmDraw(false);
                await act(() => api(`/categories/${cat.id}/draw`, { method: "POST" }), "Đã bốc thăm ngẫu nhiên & tạo lịch vòng tròn");
              }}>
              <Shuffle className="w-4 h-4" aria-hidden />Bốc thăm
            </Button>
          </div>
        </Modal>
      </>
    );
  }
  if (cat.stage !== "groups") return null;
  return (
    <>
      <Button variant="outline" disabled={busy || groupsStarted} onClick={() => void openRedraw()}
        title={groupsStarted ? "Đã có trận được nhập điểm" : "Kết quả mới luôn khác lần trước"}>
        <Shuffle className="w-4 h-4" aria-hidden />Bốc thăm lại
      </Button>
      <Button disabled={busy || !groupsDone} title={groupsDone ? undefined : "Các bảng chưa đánh xong"}
        onClick={() => act(() => api(`/categories/${cat.id}/knockout`, { method: "POST" }), "Đã tạo nhánh loại trực tiếp")}>
        <GitBranch className="w-4 h-4" aria-hidden />Tạo nhánh loại trực tiếp
      </Button>
      <ManualKnockout cat={cat} disabled={!groupsDone} />
      {!groupsDone && (
        <p className="w-full text-xs text-slate-500">
          Tạo nhánh khi mọi trận vòng bảng đã có kết quả.{!groupsStarted && " Muốn đánh loại trực tiếp ngay, không chia bảng? Bấm Sửa → Hình thức thi đấu."}
        </p>
      )}
      <Modal open={confirmRedraw} onClose={() => setConfirmRedraw(false)} title="Bốc thăm lại?">
        <p className="text-sm text-slate-600">Bảng đấu và lịch vòng bảng hiện tại của <strong>{cat.code}</strong> sẽ bị thay thế. Cách chia mới luôn khác lần trước.</p>
        {scheduled !== null && scheduled > 0 && (
          <p role="alert" className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
            <strong>{scheduled} trận đã xếp giờ / sân sẽ mất lịch.</strong> Sau khi bốc lại, vào <strong>Xếp lịch sân</strong> để xếp lại vòng bảng.
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmRedraw(false)}>Huỷ</Button>
          <Button variant="primary" disabled={busy}
            onClick={async () => {
              await act(() => api<{ sameAsBefore: boolean }>(`/categories/${cat.id}/draw`, { method: "POST" }),
                (r) => (r.sameAsBefore ? "Chỉ có một cách chia bảng — kết quả giữ nguyên" : "Đã bốc thăm lại — cách chia bảng mới khác lần trước"));
              setConfirmRedraw(false);
            }}>
            <Shuffle className="w-4 h-4" aria-hidden />Bốc lại
          </Button>
        </div>
      </Modal>
    </>
  );
}
