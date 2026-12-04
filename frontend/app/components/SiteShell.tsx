"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import SiteNav from "./SiteNav";
import { AtlasBrand } from "./AtlasBrand";

/** Trang công khai dùng chung khung Atlas. Quản trị và TV giữ khung thao tác riêng. */
export default function SiteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  // Quản trị có sidebar riêng; màn hình TV chiếu toàn màn hình, khung OBS chỉ có bảng tỉ số — không thanh điều hướng.
  if (/^\/t\/[^/]+\/(admin|tv|obs)(\/|$)/.test(pathname)) return <>{children}</>;
  return (
    <div className="atlas-site flex min-w-0 flex-1 flex-col">
      <SiteNav />
      {pathname === "/" ? (
        <main id="main" className="theme-fixed w-full flex-1">{children}</main>
      ) : (
        <div className="atlas-page-area atlas-canvas min-w-0 flex-1">
          <main id="main" className="atlas-wrap atlas-content">{children}</main>
        </div>
      )}
      <footer className="atlas-footer theme-fixed pb-safe">
        <div className="atlas-wrap">
          <div className="atlas-footer-top">
            <div>
              <Link href="/" aria-label="Smash Team — Trang chủ" className="inline-flex min-h-11 items-center"><AtlasBrand /></Link>
              <p className="atlas-meta mt-2 max-w-xs text-sm leading-6">Theo dõi giải cầu lông Smash Team từ vòng bảng đến chung kết.</p>
            </div>
            <nav aria-label="Liên kết chân trang" className="atlas-footer-links">
              <Link href="/#tournaments">Danh sách giải<ArrowUpRight className="size-3.5" aria-hidden /></Link>
              <Link href="/#features">Cách theo dõi<ArrowUpRight className="size-3.5" aria-hidden /></Link>
              <Link href="/#faq">Hỏi đáp<ArrowUpRight className="size-3.5" aria-hidden /></Link>
            </nav>
          </div>
          <div className="atlas-footer-bottom">Smash Team Championship</div>
        </div>
      </footer>
    </div>
  );
}
