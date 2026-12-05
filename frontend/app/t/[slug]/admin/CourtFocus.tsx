"use client";

import { useState } from "react";
import { courtName } from "../../../lib/match";

const PHONE = "(max-width: 767px)";

/**
 * Lưới giờ × sân trên điện thoại quá rộng (4 sân ≈ 960px) → mặc định chỉ hiện sân 1, chọn sân bằng dải tab;
 * máy tính bảng / desktop hiện tất cả. `null` = tất cả sân.
 * Lưới chỉ dựng sau khi tải dữ liệu trên trình duyệt nên giá trị đầu khác máy chủ không gây lệch hydrate.
 */
export function useCourtFocus() {
  return useState<number | null>(() => (typeof window !== "undefined" && window.matchMedia?.(PHONE).matches ? 1 : null));
}

/** Các sân sẽ hiện trên lưới theo sân đang chọn (sân đã bị bớt thì quay về tất cả). */
export function focusCourts<T>(all: T[], courtOf: (x: T) => number, focus: number | null): T[] {
  const picked = focus === null ? [] : all.filter((x) => courtOf(x) === focus);
  return picked.length ? picked : all;
}

export function CourtFocusBar({ courts, labels, focus, onFocus }: { courts: number[]; labels?: readonly string[]; focus: number | null; onFocus: (c: number | null) => void }) {
  if (courts.length < 2) return null;
  const chip = "atlas-choice min-h-11 shrink-0 cursor-pointer rounded-full px-4 text-sm font-bold transition-colors";
  return (
    <div role="group" aria-label="Chọn sân hiển thị" className="atlas-filter-bar flex min-w-0 gap-1 overflow-x-auto bg-slate-100 p-1 md:hidden">
      {courts.map((c) => (
        <button key={c} type="button" aria-pressed={focus === c} onClick={() => onFocus(c)} className={chip}>Sân {courtName(labels, c)}</button>
      ))}
      <button type="button" aria-pressed={focus === null} onClick={() => onFocus(null)} className={chip}>Tất cả</button>
    </div>
  );
}
