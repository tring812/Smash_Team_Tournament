"use client";

import { memo, useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { Search, X } from "lucide-react";

/* Thẻ, biểu mẫu và banner dùng chung bảng màu Atlas. */

type CloseWatcherLike = { onclose: (() => void) | null; destroy(): void };

/**
 * Nút / cử chỉ Back của Android đóng hộp đang mở thay vì rời trang (Esc trên máy tính cũng vậy).
 * Dùng CloseWatcher (Chrome / Samsung Internet trên Android 120+), không thêm mục vào lịch sử nên không vướng điều hướng
 * của Next. Trình duyệt chưa hỗ trợ (iOS, Firefox) chỉ còn Esc như trước.
 */
export function useCloseOnBack(open: boolean, onClose: () => void) {
  const ref = useRef(onClose);
  useEffect(() => { ref.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const CW = (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher;
    if (CW) {
      try {
        const w = new CW();
        w.onclose = () => ref.current();
        return () => w.destroy();
      } catch { /* tài liệu chưa sẵn sàng → dùng Esc */ }
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") ref.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

export function Card({ children, className = "", title, hint, actions, id }: {
  children: ReactNode; className?: string; title?: string; actions?: ReactNode; id?: string;
  /** Một dòng hướng dẫn ngắn dưới tiêu đề. */
  hint?: ReactNode;
}) {
  return (
    <section id={id} className={`atlas-card bg-surface rounded-xl border border-slate-200 shadow-sm ${title ? "p-4 sm:p-6" : ""} ${className}`}>
      {title && (
        <div className="mb-3 sm:mb-4 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <h2 className="headline text-xl sm:text-2xl text-slate-900">{title}</h2>
            {hint && <p className="mt-1 text-xs sm:text-sm text-slate-500">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, desc, actions, eyebrow, variant = "plain" }: {
  title: string; desc?: ReactNode; actions?: ReactNode; eyebrow?: string; variant?: "plain" | "atlas";
}) {
  const atlas = variant === "atlas";
  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 sm:gap-4 ${atlas ? "atlas-page-banner atlas-band theme-fixed" : "atlas-page-header py-1.5 sm:py-2"}`}>
      <div className="min-w-0 max-w-full">
        {eyebrow && <p className={`atlas-tag ${atlas ? "mb-2 sm:mb-3" : "mb-1.5 sm:mb-2"}`}>{eyebrow}</p>}
        <h1 className={atlas ? "atlas-display-title text-balance" : "headline break-words text-3xl text-slate-900 sm:text-5xl"}>{title}</h1>
        {desc && <p className={atlas ? "atlas-band-note mt-2 sm:mt-3 text-sm leading-6" : "mt-1 text-sm sm:text-base text-slate-500"}>{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type BtnVariant = "black" | "primary" | "ghost" | "danger" | "outline";
const BTN: Record<BtnVariant, string> = {
  black: "border border-line bg-surface-2 text-fg hover:border-primary",
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  ghost: "bg-slate-100 text-slate-700 hover:bg-slate-200",
  danger: "bg-surface text-red-700 border border-red-200 hover:bg-red-50",
  outline: "bg-surface text-slate-800 border border-slate-200 hover:border-slate-400",
};

/** Nút thao tác có vùng chạm tối thiểu 44px. */
export function Button({ variant = "black", loading = false, className = "", children, disabled, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean }) {
  return (
    <button type="button" {...p} disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 px-4 sm:px-5 min-h-11 rounded-lg text-sm font-bold transition-all active:scale-[0.98] touch-manipulation select-none cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${BTN[variant]} ${className}`}>
      {loading ? "Đang xử lý..." : children}
    </button>
  );
}

export function StatCard({ icon, label, value, tone = "slate" }: { icon: ReactNode; label: string; value: ReactNode; tone?: "red" | "slate" | "green" | "amber" }) {
  const tones = { red: "bg-red-100 text-red-700", slate: "bg-surface-2 text-fg", green: "bg-emerald-100 text-emerald-700", amber: "bg-amber-100 text-amber-700" };
  return (
    <div className="atlas-card bg-surface rounded-xl p-4 sm:p-5 shadow-sm border border-slate-200 flex items-center gap-3.5 sm:gap-4 hover:shadow-md transition-shadow">
      <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 ${tones[tone]}`} aria-hidden>{icon}</div>
      <div className="min-w-0">
        <p className="text-xs sm:text-sm font-medium text-slate-500">{label}</p>
        <p className="font-display text-3xl sm:text-4xl font-bold tabular-nums tracking-tight text-slate-900">{value}</p>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, desc, action }: { icon?: ReactNode; title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-10 px-6">
      {icon && <div className="flex justify-center mb-3 text-slate-400" aria-hidden>{icon}</div>}
      <p className="font-bold text-slate-700">{title}</p>
      {desc && <p className="text-sm text-slate-500 mt-1">{desc}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="h-14 rounded-2xl bg-slate-100" />)}
    </div>
  );
}

function ModalBase({ open, onClose, title, children, maxWidth = "max-w-md" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; maxWidth?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // onClose thường là arrow function mới mỗi lần render (vd `() => setDraft(null)`). Nếu đặt nó vào deps của effect
  // focus bên dưới thì MỖI PHÍM gõ (setState → render lại) sẽ chạy lại effect: trả focus về nút mở rồi focus ô ĐẦU TIÊN
  // → chữ đang gõ ở ô thứ hai "nhảy" sang ô Họ tên, bộ gõ tiếng Việt (Telex/VNI) bị ngắt giữa chừng. Giữ qua ref.
  useCloseOnBack(open, onClose);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    // Chỉ khi VỪA MỞ: đưa focus vào ô nhập đầu tiên (trừ khi một ô autoFocus đã nhận); trả focus về nút mở khi đóng.
    if (!box.current?.contains(document.activeElement)) {
      box.current?.querySelector<HTMLElement>("input, select, textarea, button:not([aria-label='Đóng'])")?.focus();
    }
    return () => prev?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title}
        className={`w-full ${maxWidth} bg-surface rounded-t-2xl rounded-b-none sm:rounded-xl border border-line border-t-4 border-t-primary shadow-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:p-6 max-h-[92dvh] overflow-y-auto overscroll-contain animate-fade-up`}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 mb-4">
          <h3 className="text-lg font-bold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Đóng"
            className="w-11 h-11 shrink-0 rounded-full bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-colors cursor-pointer">
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export const Modal = memo(ModalBase);

export const textInputClass =
  "atlas-field w-full min-h-11 px-3.5 sm:px-4 py-2.5 text-base sm:text-sm rounded-lg border focus:ring-2 focus:ring-primary/35 outline-none transition-all";

/** Ô lọc danh sách tại chỗ (kính lúp + input search); kèm "x/y khớp" khi đang lọc. */
export function SearchBox({ value, onChange, label, placeholder, shown, total, className = "" }: {
  value: string; onChange: (v: string) => void; label: string; placeholder: string; shown?: number; total?: number; className?: string;
}) {
  return (
    <div className={className}>
      <label className="relative block">
        <span className="sr-only">{label}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off"
          className={`${textInputClass} pl-9 sm:pl-9`} />
      </label>
      {value.trim() && total !== undefined && <p className="mt-1.5 text-xs text-slate-500" aria-live="polite">{shown}/{total} khớp</p>}
    </div>
  );
}

export function Field({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-2 text-sm">
      <span className="font-bold text-slate-600">{label}</span>
      <input {...p} className={textInputClass} />
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className="flex flex-col gap-2 text-sm">
      <span className="font-bold text-slate-600">{label}</span>
      <select {...p} className={`${textInputClass} cursor-pointer`}>{children}</select>
    </label>
  );
}

/** Có onClose: hiện nút đóng (dùng cho thông báo tạm, đi cùng useFlash để tự tắt). */
export function Notice({ kind, children, onClose }: { kind: "error" | "ok"; children: ReactNode; onClose?: () => void }) {
  const tone = kind === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (!onClose) {
    return <p role={kind === "error" ? "alert" : "status"} className={`rounded-2xl border px-4 py-3 text-sm font-medium ${tone}`}>{children}</p>;
  }
  return (
    <div role={kind === "error" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-2xl border py-1 pl-4 pr-1 text-sm font-medium ${tone}`}>
      <p className="flex-1 py-2">{children}</p>
      <button type="button" onClick={onClose} aria-label="Đóng thông báo"
        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-70 transition hover:bg-black/5 hover:opacity-100">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

export function DqBadge({ reason }: { reason?: string | null }) {
  return (
    <span title={reason ?? undefined}
      className="ml-1.5 inline-flex items-center rounded-full bg-red-600 px-2 py-0.5 align-middle text-[11px] font-bold uppercase tracking-wide text-white">
      Bị truất quyền
    </span>
  );
}
