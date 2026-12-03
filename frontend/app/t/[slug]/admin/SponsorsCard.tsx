"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { api } from "../../../lib/api";
import { usePoll } from "../../../lib/usePoll";
import { logoDataUrl } from "../../../lib/sponsorLogo";
import type { Sponsor } from "../../../lib/types";
import { Button, CardSkeleton, Field, Notice } from "../../../components/ui";
import { useAdmin } from "./AdminContext";

/** Phải khớp MAX_SPONSORS của máy chủ. */
const MAX = 12;

/** Logo nhà tài trợ hiện giữa đầu Màn hình TV. Ảnh được thu nhỏ trên máy rồi mới gửi. */
export function SponsorsCard() {
  const { t, version, busy, act } = useAdmin();
  const list = usePoll((s) => api<Sponsor[]>(`/tournaments/${t.id}/sponsors`, { signal: s }), [t.id, version], 0);
  const [name, setName] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [fileError, setFileError] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const items = list.data ?? [];

  async function pick(file: File | undefined) {
    setFileError("");
    setLogo(null);
    if (!file) return;
    try {
      setLogo(await logoDataUrl(file));
      if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, "").slice(0, 80));
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "Không đọc được ảnh");
    }
  }

  async function add() {
    if (!logo || !name.trim()) return;
    const ok = await act(() => api(`/tournaments/${t.id}/sponsors`, { method: "POST", body: { name: name.trim(), logo } }), `Đã thêm ${name.trim()}`);
    if (ok) { setName(""); setLogo(null); setInputKey((k) => k + 1); }
  }

  const move = (i: number, d: -1 | 1) => {
    const ids = items.map((s) => s.id);
    ids.splice(i + d, 0, ...ids.splice(i, 1));
    void act(() => api(`/tournaments/${t.id}/sponsors/order`, { method: "PUT", body: { ids } }), "Đã đổi thứ tự logo");
  };

  return (
    <div className="space-y-4">
      {list.error && <Notice kind="error">Không tải được nhà tài trợ: {list.error}</Notice>}
      {!list.data ? <CardSkeleton rows={2} /> : !items.length ? <p className="text-sm text-slate-500">Chưa có logo nào — Màn hình TV để trống khoảng giữa.</p> : (
        <ol className="space-y-2">
          {items.map((s, i) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-2">
              <span className="flex h-12 w-24 shrink-0 items-center justify-center rounded-md bg-fg p-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL nhỏ, không qua bộ tối ưu ảnh */}
                <img src={s.logo} alt="" className="max-h-full max-w-full object-contain" />
              </span>
              <span className="min-w-0 flex-[1_1_8rem] break-words text-sm font-bold text-slate-900">{s.name}</span>
              <span className="flex shrink-0 gap-1">
                <Button variant="ghost" className="min-w-11 !px-3" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Đưa ${s.name} lên trước`}><ArrowUp className="h-4 w-4" aria-hidden /></Button>
                <Button variant="ghost" className="min-w-11 !px-3" disabled={busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Đưa ${s.name} ra sau`}><ArrowDown className="h-4 w-4" aria-hidden /></Button>
                <Button variant="ghost" className="min-w-11 !px-3 text-red-700" disabled={busy} aria-label={`Xoá ${s.name}`}
                  onClick={() => void act(() => api(`/sponsors/${s.id}`, { method: "DELETE" }), `Đã xoá ${s.name}`)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {list.data && items.length < MAX && (
        <div className="space-y-3 rounded-lg border border-dashed border-slate-300 p-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-bold text-slate-900 focus-within:ring-2 focus-within:ring-primary/35">
              <ImagePlus className="h-4 w-4" aria-hidden />Chọn logo
              <input key={inputKey} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
            {logo && (
              <span className="flex h-12 w-24 items-center justify-center rounded-md bg-fg p-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- xem trước ảnh vừa chọn */}
                <img src={logo} alt="Xem trước logo" className="max-h-full max-w-full object-contain" />
              </span>
            )}
          </div>
          {fileError && <Notice kind="error">{fileError}</Notice>}
          <Field label="Tên nhà tài trợ" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Vd: Cửa hàng cầu lông ABC" />
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={busy || !logo || !name.trim()} onClick={() => void add()}>Thêm nhà tài trợ</Button>
            <span className="text-xs text-slate-500">{items.length}/{MAX} logo · ảnh nền trong suốt hiển thị đẹp nhất</span>
          </div>
        </div>
      )}
    </div>
  );
}
