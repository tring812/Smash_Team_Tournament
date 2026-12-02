"use client";

import { useCallback, useEffect, useState } from "react";

export type Flash = { kind: "error" | "ok"; text: string };

/** Thời gian hiển thị (ms): lỗi giữ lâu hơn để kịp đọc. */
export const FLASH_MS: Record<Flash["kind"], number> = { ok: 4000, error: 8000 };

/**
 * Thông báo kết quả thao tác tự tắt sau FLASH_MS. Mỗi lần đặt thông báo mới
 * (kể cả cùng nội dung) hẹn giờ lại từ đầu; hẹn giờ cũ bị huỷ khi có thông báo mới
 * hoặc khi component unmount.
 */
export function useFlash() {
  const [flash, setFlash] = useState<Flash | null>(null);
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), FLASH_MS[flash.kind]);
    return () => clearTimeout(id);
  }, [flash]);
  const dismiss = useCallback(() => setFlash(null), []);
  return [flash, setFlash, dismiss] as const;
}
