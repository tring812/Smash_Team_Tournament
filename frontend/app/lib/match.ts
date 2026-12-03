import type { Match } from "./types";

/** Trận đã có kết quả (đánh xong hoặc xử W.O.). */
export const isDone = (m: Pick<Match, "status">) => m.status === "finished" || m.status === "walkover";
/** Tỉ số các game, vd "21-15, 19-21". */
export const scoreLine = (m: Pick<Match, "games">) => m.games.map((g) => `${g[0]}-${g[1]}`).join(", ");
