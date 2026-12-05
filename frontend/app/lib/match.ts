import type { Match } from "./types";

/** Trận đã có kết quả (đánh xong hoặc xử W.O.). */
export const isDone = (m: Pick<Match, "status">) => m.status === "finished" || m.status === "walkover";
/** Tỉ số các game, vd "21-15, 19-21". */
export const scoreLine = (m: Pick<Match, "games">) => m.games.map((g) => `${g[0]}-${g[1]}`).join(", ");

/** Quá bấy nhiêu phút sau khi trọng tài báo vắng thì nhắc BTC cân nhắc xử W.O. (BTC quyết, máy không tự xử). */
export const NO_SHOW_WARN_MINUTES = 5;

/** Số phút VĐV vắng kể từ lúc trọng tài báo; null nếu không có báo vắng hoặc trận đã bắt đầu. */
export function noShowMinutes(m: Pick<Match, "noShow" | "status">, now: number): number | null {
  if (!m.noShow || m.status === "live") return null;
  return Math.max(0, Math.floor((now - Date.parse(m.noShow.at)) / 60_000));
}

/** Tên sân hiển thị: số hiệu BTC đặt (vd "5", "VIP"), không có thì chính số sân. */
export const courtName = (labels: readonly string[] | null | undefined, n: number | null | undefined): string =>
  n == null ? "?" : labels?.[n - 1]?.trim() || String(n);

/** Tên sân của trận (sân đang ở). */
export const matchCourt = (m: Pick<Match, "court" | "courtLabels">): string => courtName(m.courtLabels, m.court);

/** Tên sân viết tắt trong ô chật: "S5" với số hiệu là số, giữ nguyên số hiệu chữ (vd "VIP", không thành "SVIP"). */
export const courtShort = (name: string): string => (/^\d+$/.test(name) ? `S${name}` : name);
