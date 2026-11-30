"use client";

import { useMemo, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { api } from "../../../../lib/api";
import type { Category, Entry } from "../../../../lib/types";
import { textInputClass } from "../../../../components/ui";
import { useAdmin } from "../AdminContext";

/**
 * Đổi tên bảng SAU khi đã chia bảng (`PATCH /categories/:id/groups/:groupId`): trận, điểm, xếp hạng giữ nguyên,
 * chỉ tên bảng và mã đội (MS-A1 → MS-11) đổi theo. Dùng được cả khi vòng bảng đã có điểm.
 */
export function GroupRenamer({ cat, entries }: { cat: Category; entries: Entry[] }) {
  const { busy, act } = useAdmin();
  const groups = useMemo(() => {
    const m = new Map<string, { id: string; name: string; size: number }>();
    for (const e of entries) {
      if (!e.group_id || !e.group_name) continue;
      const g = m.get(e.group_id) ?? { id: e.group_id, name: e.group_name, size: 0 };
      g.size += 1;
      m.set(e.group_id, g);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "vi", { numeric: true }));
  }, [entries]);
  const [edit, setEdit] = useState<{ id: string; value: string } | null>(null);
  if (!groups.length) return null;

  const save = async () => {
    if (!edit) return;
    const ok = await act(() => api<{ name: string }>(`/categories/${cat.id}/groups/${edit.id}`, { method: "PATCH", body: { name: edit.value } }),
      (r) => `Đã đổi tên thành bảng ${r.name}`);
    if (ok) setEdit(null);
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 p-3">
      <span className="mr-1 text-sm font-bold text-slate-600">Tên bảng</span>
      {groups.map((g) => (edit?.id === g.id ? (
        <form key={g.id} className="flex items-center gap-1" onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
          <label>
            <span className="sr-only">Tên mới cho bảng {g.name}</span>
            <input autoFocus required maxLength={10} value={edit.value} onChange={(ev) => setEdit({ id: g.id, value: ev.target.value })}
              onKeyDown={(ev) => { if (ev.key === "Escape") setEdit(null); }} className={`${textInputClass} min-h-11 w-24 py-1.5`} />
          </label>
          <button type="submit" aria-label="Lưu tên bảng" disabled={busy}
            className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-emerald-700 hover:bg-emerald-100 disabled:opacity-40">
            <Check className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" aria-label="Huỷ đổi tên" onClick={() => setEdit(null)}
            className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-slate-500 hover:bg-slate-200">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </form>
      ) : (
        <button key={g.id} type="button" disabled={busy} onClick={() => setEdit({ id: g.id, value: g.name })} aria-label={`Đổi tên bảng ${g.name}`}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-surface px-3 text-sm font-semibold text-slate-800 hover:border-slate-400">
          Bảng {g.name} <span className="font-normal text-slate-500">· {g.size}</span>
          <Pencil className="h-3.5 w-3.5 text-slate-500" aria-hidden />
        </button>
      )))}
      <span className="w-full text-xs text-slate-500">Bấm vào bảng để đổi tên (1–4 chữ/số). Trận và điểm giữ nguyên; mã đội đổi theo, vd {cat.code}-A1 → {cat.code}-11.</span>
    </div>
  );
}
