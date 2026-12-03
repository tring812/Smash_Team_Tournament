import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./atlas.css";
import SiteShell from "./components/SiteShell";

// Hanken Grotesk (font của template Atlas), biến thiên 100–900, một WOFF2 gộp Latin/tiếng Việt.
const hanken = localFont({
  src: [{ path: "./fonts/HankenGrotesk-latin-vietnamese.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-hanken",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  fallback: ["Smash Hanken Fallback", "Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: { default: "Smash Team Championship", template: "%s · Smash Team Championship" },
  description: "Giải cầu lông Smash Team. Theo dõi lịch thi đấu, bảng xếp hạng, nhánh loại trực tiếp và bàn trọng tài.",
};

export const viewport: Viewport = {
  themeColor: "#0c0d10",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android: bàn phím ảo thu nhỏ vùng hiển thị (dvh) → hộp thoại trượt từ đáy và ô nhập không bị bàn phím che.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={`${hanken.variable} font-sans h-full antialiased`}>
      <head>
        {/* Xoá lựa chọn Sáng/Tối cũ vì trang chỉ dùng phối màu Atlas. */}
        <script dangerouslySetInnerHTML={{ __html: 'try{localStorage.removeItem("st-theme")}catch(e){}' }} />
      </head>
      <body className="min-h-full flex flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-surface focus:px-4 focus:py-2 focus:shadow">
          Bỏ qua tới nội dung
        </a>
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}
