export type DesktopNavItem = "standings" | "schedule";

type Preview = { item: DesktopNavItem; pathname: string };

/** Đường dẫn của từng mục tra cứu sau khi người xem chọn giải. */
export function tournamentLookupHref(slug: string, item: DesktopNavItem): string {
  return `/t/${encodeURIComponent(slug)}${item === "standings" ? "/groups" : ""}`;
}

/** Chỉ đánh dấu nút đang xem trên trang lịch hoặc bảng xếp hạng. */
export function currentTournamentLookup(pathname: string): { slug: string; item: DesktopNavItem } | null {
  const match = /^\/t\/([^/]+)(?:\/(groups|schedule))?\/?$/.exec(pathname);
  const slug = match?.[1];
  return slug ? { slug, item: match?.[2] === "groups" ? "standings" : "schedule" } : null;
}

/** Cho bộ chọn giải đang mở ưu tiên; khi đổi trang thì bỏ trạng thái rê chuột của trang cũ. */
export function desktopNavHighlight(
  pathname: string,
  current: DesktopNavItem | null,
  open: DesktopNavItem | null,
  preview: Preview | null,
): DesktopNavItem | null {
  if (open) return open;
  if (preview?.pathname === pathname) return preview.item;
  return current;
}
