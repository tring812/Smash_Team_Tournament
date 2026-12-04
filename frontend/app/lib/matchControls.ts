import { gameState } from "./scoring";
import type { Game, Match, TournamentSummary, Viewer } from "./types";

/** Chỉ xác nhận khi toàn bộ tỉ số hợp lệ và không có game dư sau khi trận đã được quyết định. */
export function completeScore(games: Game[], rules: Match["rules"]): boolean {
  if (!games.length || games.length > rules.gamesToWin * 2 - 1) return false;
  let a = 0;
  let b = 0;
  for (const game of games) {
    if (a === rules.gamesToWin || b === rules.gamesToWin) return false;
    const state = gameState(game, rules);
    if (state !== "a" && state !== "b") return false;
    if (state === "a") a += 1;
    else b += 1;
  }
  return a === rules.gamesToWin || b === rules.gamesToWin;
}

export interface ScoreAccess {
  checked: boolean;
  allowed: boolean;
  code: "UNAUTHENTICATED" | "UNASSIGNED" | "OTHER_REFEREE" | "NOT_CALLED" | null;
  reason: string | null;
}

/**
 * Kiểm tra phía giao diện xem người đang đăng nhập có quyền chọn/chấm trận này không.
 * Máy chủ luôn kiểm tra lại; khi `viewer === undefined` (chưa tải xong hoặc lỗi mạng) giữ `allowed: true` để tránh khoá nhầm lúc mất mạng.
 */
export function canViewerScoreMatch(
  match: Pick<Match, "tournamentId" | "court" | "referee" | "courtReferee" | "noReferee" | "status" | "calledAt">,
  viewer: Viewer | null | undefined,
  tournaments: TournamentSummary[] | null | undefined,
): ScoreAccess {
  if (viewer === undefined) return { checked: false, allowed: true, code: null, reason: null };
  if (viewer === null) {
    return {
      checked: true,
      allowed: false,
      code: "UNAUTHENTICATED",
      reason: "Vui lòng đăng nhập bằng tài khoản trọng tài được phân công để chấm điểm trận này.",
    };
  }
  if (viewer.role === "admin") return { checked: true, allowed: true, code: null, reason: null };
  const tour = tournaments?.find((t) => t.id === match.tournamentId);
  if (tour?.my_role === "organizer") return { checked: true, allowed: true, code: null, reason: null };
  const assigned = match.referee ?? (match.court && !match.noReferee ? match.courtReferee ?? null : null);
  if (!assigned) {
    return {
      checked: true,
      allowed: false,
      code: "UNASSIGNED",
      reason: "Trận này chưa được BTC phân công trọng tài — bạn chỉ có thể chọn trận đã phân công cho mình.",
    };
  }
  if (assigned.id !== viewer.id) {
    return {
      checked: true,
      allowed: false,
      code: "OTHER_REFEREE",
      reason: `Trận này đã được BTC phân công cho trọng tài ${assigned.name} — bạn chỉ có thể chọn trận được phân công cho mình.`,
    };
  }
  // Trọng tài chỉ điều khiển trận sau khi BTC bấm "Gọi" ở Điều phối sân (trận đã xong vẫn xem được như thường).
  if (["pending", "scheduled"].includes(match.status) && !match.calledAt) {
    return {
      checked: true,
      allowed: false,
      code: "NOT_CALLED",
      reason: "Trận chưa được BTC gọi vào sân — chờ BTC bấm \"Gọi\" ở Điều phối sân, màn hình sẽ tự mở khoá.",
    };
  }
  return { checked: true, allowed: true, code: null, reason: null };
}

/** Cổng thao tác phía giao diện; máy chủ vẫn kiểm tra quyền, phiên bản và trạng thái độc lập. */
export function matchControls(
  match: Pick<Match, "status" | "tournamentStatus" | "a" | "b" | "court" | "rules">,
  games: Game[],
  pending: number,
  busy: boolean,
  sync: "idle" | "saving" | "saved" | "offline" | "error",
) {
  const closed = ["finished", "walkover", "bye", "cancelled"].includes(match.status);
  const available = !closed && match.tournamentStatus !== "completed" && Boolean(match.a && match.b);
  const complete = completeScore(games, match.rules);
  return {
    closed,
    ready: available,
    canScore: available && !complete && !busy,
    canFinish: available && complete && pending === 0 && !busy && !["saving", "offline", "error"].includes(sync),
  };
}
