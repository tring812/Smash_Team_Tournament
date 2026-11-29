/** Dấu nhận diện dùng chung của Smash Team; ký hiệu chỉ để trang trí. */
export function AtlasBrand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="atlas-brand">
      <span className="atlas-brand-mark" aria-hidden>✲</span>
      {!compact && <span>Smash Team</span>}
    </span>
  );
}
