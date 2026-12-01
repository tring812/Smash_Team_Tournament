"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { api, ApiError, safeNext } from "../lib/api";
import { invalidateNavTournaments, postLoginTarget } from "../lib/tournamentOrder";
import type { TournamentSummary, Viewer } from "../lib/types";
import { CardSkeleton, Notice, textInputClass } from "../components/ui";
import { AtlasBrand } from "../components/AtlasBrand";

/**
 * Đăng nhập bằng tài khoản của web giải (do quản trị viên cấp). Không có đăng ký công khai:
 * BTC/trọng tài được admin tạo tài khoản ở "Tài khoản".
 */
export default function LoginPage() {
  return <Suspense fallback={<CardSkeleton rows={3} />}><LoginInner /></Suspense>;
}

function LoginInner() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devLogin, setDevLogin] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    api<{ user: Viewer | null; devLogin?: boolean }>("/me", { signal: ctl.signal })
      .then(async (r) => {
        if (!r.user) { setDevLogin(Boolean(r.devLogin)); return; }
        let target = next;
        if (next === "/" && r.user.role !== "admin") {
          try { target = postLoginTarget(next, r.user, await api<TournamentSummary[]>("/tournaments", { signal: ctl.signal })); } catch { target = next; }
        }
        if (!ctl.signal.aborted) router.replace(target);
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [next, router]);

  async function redirectAfterLogin(user: Viewer | null) {
    invalidateNavTournaments();
    let target = next;
    if (next === "/" && user && user.role !== "admin") {
      try {
        const ts = await api<TournamentSummary[]>("/tournaments");
        target = postLoginTarget(next, user, ts);
      } catch {
        target = next;
      }
    }
    window.location.assign(target); // tải lại toàn trang để thanh điều hướng đọc phiên mới
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ user: Viewer }>("/auth/login", { method: "POST", body: { username: username.trim(), password } });
      await redirectAfterLogin(r.user);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? "Thử quá nhiều lần, vui lòng đợi vài phút." : err instanceof Error ? err.message : "Có lỗi xảy ra");
      setBusy(false);
    }
  }

  async function dev(role: "admin" | "user", name: string) {
    setBusy(true);
    try {
      const r = await api<{ user: Viewer }>("/auth/dev-login", { method: "POST", body: { role, name } });
      await redirectAfterLogin(r.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Có lỗi xảy ra");
      setBusy(false);
    }
  }

  return (
    <div className="atlas-login-panel mx-auto grid max-w-4xl overflow-hidden shadow-sm md:grid-cols-2">
      <aside className="atlas-band theme-fixed flex flex-col justify-between gap-6 p-6 sm:p-10">
        <AtlasBrand />
        <div>
          <p className="atlas-tag mb-3">Sẵn sàng vào sân</p>
          <h2 className="atlas-display-title text-balance">Điều hành giải đấu</h2>
          <p className="atlas-band-note mt-4 text-sm leading-7">Không gian làm việc của Ban tổ chức và trọng tài, từ lúc nhận sân đến điểm cuối cùng.</p>
        </div>
      </aside>
      <div className="p-6 sm:p-10">
        <p className="atlas-tag mb-4">Ban tổ chức · Trọng tài</p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Đăng nhập</h1>
        <p className="mt-1 text-sm text-slate-500">Dành cho Ban tổ chức và trọng tài. Khán giả xem lịch, bảng đấu không cần đăng nhập.</p>

        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          {error && <Notice kind="error">{error}</Notice>}
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-slate-700">Tên đăng nhập</span>
            <input className={textInputClass} value={username} onChange={(e) => setUsername(e.target.value)}
              autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-slate-700">Mật khẩu</span>
            <span className="relative block">
              <input className={`${textInputClass} pr-12 sm:pr-12`} type={show ? "text" : "password"} value={password}
                onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                 className="absolute inset-y-0 right-0 grid w-11 place-items-center text-slate-500 hover:text-primary cursor-pointer">
                {show ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
              </button>
            </span>
          </label>
          <button type="submit" disabled={busy || !username.trim() || !password}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed">
            <LogIn className="w-4 h-4" aria-hidden />{busy ? "Đang đăng nhập…" : "Đăng nhập"}
          </button>
          <p className="text-center text-xs text-slate-500">Quên mật khẩu? Liên hệ quản trị viên để đặt lại.</p>
        </form>

        {devLogin && (
          <div className="mt-6 border-t border-dashed border-amber-300 pt-4">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-amber-700">Chỉ môi trường dev</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => dev("admin", "Admin Dev")}
                className="min-h-11 rounded-full border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-800 cursor-pointer">Dev: Admin</button>
              <button type="button" onClick={() => dev("user", "Trọng tài Dev")}
                className="min-h-11 rounded-full border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-800 cursor-pointer">Dev: Trọng tài</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
