import Link from "next/link";
import { ArrowUpLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="atlas-page-banner atlas-band">
      <p className="atlas-tag mb-3">Lỗi 404</p>
      <h1 className="atlas-display-title">Không tìm thấy trang</h1>
      <p className="atlas-band-note mt-3 text-sm">Kiểm tra lại đường dẫn hoặc về trang chủ để tìm giải đấu.</p>
      <Link href="/" className="atlas-band-button mt-5" data-primary="true">
        <ArrowUpLeft className="size-4" aria-hidden /> Về trang chủ
      </Link>
    </div>
  );
}
