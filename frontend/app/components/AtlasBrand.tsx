/** Dấu nhận diện dùng chung của Smash Team; hình ảnh chỉ để trang trí cạnh tên thương hiệu. */
export function AtlasBrand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="atlas-brand">
      {/* eslint-disable-next-line @next/next/no-img-element -- logo nhỏ trong thanh điều hướng, không cần tối ưu qua _next/image */}
      <img src="/smash-team-logo.png" alt="" width={304} height={256} className="h-7 w-auto shrink-0 object-contain" aria-hidden />
      {!compact && <span>Smash Team</span>}
    </span>
  );
}
