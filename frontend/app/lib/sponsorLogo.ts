/** Thu nhỏ logo nhà tài trợ trên trình duyệt (máy chủ không nhận tệp) thành data URL vừa giới hạn của API. */

/** Khớp ràng buộc của máy chủ (schemas.sponsor + migration 030). */
export const MAX_LOGO_CHARS = 60000;
const BOX = { w: 320, h: 128 };

/** Thanh TV: lặp `items` tới khi có ít nhất `min` logo, để một nửa dải chạy luôn dài hơn khung (không lộ khoảng trống). */
export function fillSponsors<T>(items: T[], min = 8): T[] {
  if (!items.length) return [];
  const out: T[] = [];
  while (out.length < min) out.push(...items);
  return out;
}

/** Kích thước vừa khung w×h, giữ tỉ lệ, không phóng to ảnh nhỏ. */
export function fitBox(width: number, height: number, maxW = BOX.w, maxH = BOX.h): { width: number; height: number } {
  const k = Math.min(1, maxW / width, maxH / height);
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Đọc tệp ảnh → data URL WebP (giữ nền trong suốt); trình duyệt không mã hoá WebP (Safari cũ) thì dùng PNG rồi JPEG. */
export async function logoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Chọn tệp ảnh (PNG, JPEG, WebP, SVG)");
  // CSP chỉ cho img-src 'self' data: → đọc tệp thành data URL thay vì blob: URL.
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Không đọc được tệp"));
    r.readAsDataURL(file);
  });
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => { throw new Error("Không đọc được ảnh này"); });
  const { width, height } = fitBox(img.naturalWidth || BOX.w, img.naturalHeight || BOX.h);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.drawImage(img, 0, 0, width, height);
  for (const [type, q] of [["image/webp", 0.9], ["image/webp", 0.75], ["image/png", undefined], ["image/jpeg", 0.85]] as const) {
    if (type === "image/jpeg") { // JPEG không có nền trong suốt → lót trắng thay vì đen
      g.globalCompositeOperation = "destination-over";
      g.fillStyle = "#fff";
      g.fillRect(0, 0, width, height);
    }
    const out = canvas.toDataURL(type, q);
    if (out.startsWith(`data:${type};`) && out.length <= MAX_LOGO_CHARS) return out;
  }
  throw new Error("Logo quá chi tiết, không nén được dưới 45 KB — thử ảnh khác");
}
