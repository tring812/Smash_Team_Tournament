export type Role = "admin" | "user";
export type MatchStatus = "pending" | "scheduled" | "live" | "finished" | "walkover" | "bye" | "cancelled";
export type Game = [number, number];

/** Tương thích API bắt đầu cũ; Bàn điểm hiện ghi điểm trực tiếp và không gửi yêu cầu này. */
export interface StartMatchInput {
  version: number;
}

export interface Viewer {
  id: string;
  username: string | null;
  full_name: string;
  role: Role;
  /** Chỉ có ở GET /me: tài khoản gắn hồ sơ VĐV (kiêm VĐV + trọng tài). */
  isAthlete?: boolean;
}

/** Tài khoản trong trang quản lý (chỉ admin hệ thống thấy). */
export interface Account extends Viewer {
  disabled_at: string | null;
  last_login_at: string | null;
  created_at: string;
  has_password: boolean;
  referee_tournament_ids?: string[];
}

/** POST /admin/users: tài khoản vừa tạo + các giải đã thêm làm trọng tài. */
export interface CreatedAccount extends Viewer {
  refereeTournamentIds: string[];
}

export interface TournamentSummary {
  id: string;
  slug: string;
  name: string;
  venue: string;
  starts_at: string;
  status: "draft" | "published" | "ongoing" | "completed";
  /** Vai trò của người xem trong giải (chỉ có trong GET /tournaments khi đã đăng nhập). */
  my_role?: "organizer" | "referee" | null;
  /** Có nhiệm vụ trọng tài ở giải này (vai trò trọng tài, phụ trách sân, hoặc được gán trận). */
  is_referee?: boolean;
}

export interface Category {
  id: string;
  code: string;
  name: string;
  is_doubles: boolean;
  /** Hình thức: "groups" = vòng bảng → loại trực tiếp; "knockout" = không chia bảng, bốc thăm thẳng vào nhánh. */
  format?: "groups" | "knockout";
  group_count: number;
  advance_per_group: number;
  third_place?: boolean;
  points_to_win: number;
  max_points: number;
  games_to_win: number;
  /** Luật riêng theo vòng: knockout["1"] = chung kết, "2" = bán kết…, "third" = tranh hạng Ba–Tư, "*" = mọi vòng loại. */
  round_rules: { group?: ScoringRules; knockout?: Record<string, ScoringRules> };
  stage: "setup" | "groups" | "knockout" | "completed";
  entry_count: number;
}

export interface Tournament extends TournamentSummary {
  courts: number;
  slot_minutes: number;
  /** Phút nghỉ tối thiểu giữa 2 trận của một VĐV (Điều phối sân né gợi ý). */
  rest_minutes: number;
  /** Số hiệu sân BTC đặt: phần tử i là tên sân i+1 ("" = dùng số sân). */
  court_labels?: string[];
  max_categories_per_athlete?: number | null;
  /** Chỉ có trong phản hồi PATCH /tournaments/:id: số trận chờ bị gỡ khỏi lưới vì giảm số sân. */
  unplacedMatches?: number;
  /** Chỉ có trong phản hồi PATCH /tournaments/:id: số khung giờ trên lưới lịch đã dời theo giờ khai mạc mới. */
  shiftedSlots?: number;
  viewerRole: "admin" | "organizer" | "referee" | null;
  /** Người xem được xoá giải (quản trị viên hoặc người tạo giải). */
  canDelete: boolean;
  categories: Category[];
}

/** Giải đã xoá còn khôi phục được (GET /deleted-tournaments). */
export interface DeletedTournament {
  id: string;
  slug: string;
  name: string;
  starts_at: string;
  deleted_at: string;
  /** Sau mốc này máy chủ xoá hẳn. */
  purge_at: string;
  deleted_by: string | null;
}

/** Một VĐV của đội: athleteId = hồ sơ VĐV theo giải (phân biệt người trùng tên), không kèm MSSV/SĐT. */
export interface PlayerRef {
  athleteId: string | null;
  name: string;
}

export interface Side {
  id: string;
  name: string;
  /** Mã đội theo nội dung, vd MS-A1 (null = chưa chia bảng). */
  code?: string | null;
  club: string;
  disqualified: boolean;
  players?: PlayerRef[];
}

/** Ô VĐV trên biên bản: đội a/b, VĐV 1/2 (đánh đơn chỉ có a1, b1). */
export type Slot = "a1" | "a2" | "b1" | "b2";

/** Một sự kiện biên bản diễn biến điểm (GET /matches/:id → rallies). */
export interface Rally {
  seq: number;
  game: number;
  /** start = chọn người giao/nhận · point = pha cầu · fix_server = sửa người giao · override = BTC sửa tay tỉ số */
  type: "start" | "point" | "fix_server" | "override";
  side: "a" | "b" | null;
  /** start / fix_server: người giao được chọn · point: người giao pha kế tiếp (máy chủ tính) */
  server: Slot | null;
  receiver: Slot | null;
  score: Game | null;
  games: Game[] | null;
  at: string;
}

export interface ScoringRules {
  pointsToWin: number;
  maxPoints: number;
  gamesToWin: number;
}

/** Khung giờ của lưới lịch sân (GET /tournaments/:id/slots). Ngày = ngày giờ VN của startsAt. */
export interface ScheduleSlot {
  id: string;
  startsAt: string;
  minutes: number;
  /** break = khung nghỉ (Khai mạc, Nghỉ trưa…), không xếp trận. */
  kind: "play" | "break";
  label: string | null;
}

export interface Match {
  id: string;
  tournamentId: string;
  /** Trạng thái giải của trận — "completed" thì Bàn điểm khoá nhập điểm. */
  tournamentStatus: "draft" | "published" | "ongoing" | "completed";
  category: { id: string; code: string; name: string };
  stage: "group" | "knockout";
  groupName: string | null;
  round: number;
  isThirdPlace?: boolean;
  /** "Lượt 2" (vòng bảng) hoặc "Bán kết", "Chung kết"… (loại trực tiếp) */
  roundLabel: string;
  position: number;
  status: MatchStatus;
  games: Game[];
  court: number | null;
  /** Số hiệu sân của giải (xem courtName). */
  courtLabels?: string[];
  scheduledAt: string | null;
  /** Khung giờ trên lưới lịch sân (null = chưa xếp). */
  slotId?: string | null;
  /** Sân của ô trên lưới — trận đã gọi sang sân khác vẫn giữ ô cũ. */
  plannedCourt?: number | null;
  /** Thời lượng dự kiến (phút) theo khung; null = theo phút/trận của giải. */
  slotMinutes?: number | null;
  /** BTC đã gọi vào sân, chưa có điểm (null khi chưa gọi hoặc đã đánh). */
  calledAt: string | null;
  /** Lúc được gọi vào sân — giữ cả khi đang đánh (tính thời gian chiếm sân). */
  courtSince: string | null;
  version: number;
  updatedAt: string;
  referee: { id: string; name: string } | null;
  courtReferee?: { id: string; name: string } | null;
  /** BTC chọn "Chưa có trọng tài": không theo trọng tài sân, chỉ BTC nhập điểm. */
  noReferee?: boolean;
  /** Trọng tài báo VĐV đã được gọi mà chưa vào sân (bên vắng + lúc báo); tự xoá khi trận bắt đầu / rút về / gọi lại. */
  noShow?: { side: "a" | "b" | "both"; at: string } | null;
  a: Side | null;
  b: Side | null;
  winner: "a" | "b" | null;
  rules: ScoringRules;
  /** Chỉ có ở GET /matches/:id và các thao tác biên bản. */
  rallies?: Rally[];
}

export interface StandingRow {
  entryId: string;
  rank: number | null;
  played: number;
  won: number;
  lost: number;
  gamesFor: number;
  gamesAgainst: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDiff?: number;
  name: string;
  club: string;
  disqualified: boolean;
  dqReason: string | null;
  players?: PlayerRef[];
}

export interface GroupStanding {
  groupId: string;
  name: string;
  complete: boolean;
  /** Bảng còn < 2 đội thi đấu: không có trận để đánh, không "đã xong" nhưng đội còn lại vẫn đi tiếp. */
  solo?: boolean;
  standings: StandingRow[];
}

export interface Bracket {
  rounds: { round: number; label: string; matches: Match[] }[];
  thirdPlace?: Match | null;
}

/**
 * `data` của sự kiện SSE `changed` (`GET /tournaments/:id/stream`): chỉ là phạm vi thay đổi, không mang dữ liệu trận.
 * `match`: chỉ tỉ số / biên bản / trọng tài của các trận này đổi; `structure`: tải lại toàn bộ.
 */
/**
 * `data` của sự kiện SSE `changed`. `match`: chỉ các trận này đổi; có `categoryIds` = kết quả của các nội dung đó đổi
 * (bảng xếp hạng / nhánh cần tải lại). `structure`: tải lại toàn bộ.
 */
/** `score`: chỉ tỉ số của trận đang đánh đổi (không đổi sân / trạng thái). */
export type LiveChange = { kind: "match"; matchIds: string[]; categoryIds?: string[]; score?: boolean } | { kind: "structure" };

export interface Entry {
  id: string;
  name: string;
  player1_name: string;
  player2_name: string | null;
  club: string;
  draw_lot: number | null;
  disqualified_at: string | null;
  dq_reason: string | null;
  group_id: string | null;
  group_name: string | null;
  /** Vị trí trong bảng (1, 2…) theo thứ tự BTC xếp. */
  group_position: number | null;
  /** Mã đội theo nội dung "<mã nội dung>-<bảng><vị trí>", vd MS-A1 (null = chưa chia bảng). */
  code: string | null;
  has_played: boolean;
  /** Hồ sơ VĐV (id — không phải dữ liệu cá nhân). */
  player1_athlete_id: string | null;
  player2_athlete_id: string | null;
}

/** Hồ sơ VĐV (CHỈ BTC — có MSSV/SĐT/email). */
export interface Athlete {
  id: string;
  full_name: string;
  student_id: string | null;
  phone: string | null;
  email: string | null;
  club: string;
  created_at: string;
  /** Tài khoản trọng tài / BTC của giải mà VĐV này cũng là (người kiêm trọng tài). */
  user_id: string | null;
  user_name: string | null;
  entries: { entryId: string; categoryId: string; categoryCode: string; entryName: string; disqualified: boolean; canDisqualify: boolean }[];
}

export type ResultCorrection = { version: number; reason: string } & (
  { action: "finish"; games: Game[] } | { action: "walkover"; walkoverWinner: "a" | "b" }
);

export type AthleteDisqualification = { reason: string } & (
  { scope: "category"; categoryId: string } | { scope: "tournament" }
);

/** Nhà tài trợ của giải; `logo` là data URL ảnh (PNG / JPEG / WebP) đã thu nhỏ. */
export interface Sponsor {
  id: string;
  name: string;
  logo: string;
  position: number;
}

export interface TournamentEvent {
  id: string;
  action: "draw" | "redraw" | "disqualify" | "reinstate" | "swap" | "edit_entry" | "schedule"
    | "category_create" | "category_update" | "category_delete"
    | "call_match" | "uncall_match" | "move_match" | "court_referee" | "athlete_update" | "rules_update"
    | "referee_create" | "referee_update" | "referee_remove"
    | "rally_fix_server" | "rally_undo" | "score_confirm" | "start_match" | "score_correct" | "assign_referee"
    | "entries_add" | "entry_remove" | "knockout_create" | "match_reopen" | "staff_upsert" | "staff_remove"
    | "tournament_update" | "tournament_delete" | "tournament_restore" | "group_rename"
    | "slot_edit" | "match_place" | "no_show_report"
    | "sponsor_add" | "sponsor_remove" | "sponsor_reorder";
  details: Record<string, unknown>;
  created_at: string;
  actor: string;
  category_code: string | null;
}

/** Trọng tài của giải kèm tài khoản (GET /tournaments/:id/referees — chỉ BTC). */
export interface RefereeAccount {
  id: string;
  username: string | null;
  full_name: string;
  disabled_at: string | null;
  last_login_at: string | null;
  has_password: boolean;
  account_role: "admin" | "user";
  other_tournaments: number;
  matches_assigned: number;
  courts: number[];
  /** BTC này được sửa / khoá / đặt lại mật khẩu (tài khoản không làm ở giải của BTC khác). */
  can_manage: boolean;
}

export interface Staff {
  user_id: string;
  role: "organizer" | "referee";
  full_name: string;
}

/** Bảng điều phối sân (GET /tournaments/:id/courts). */
export interface CourtBoard {
  restMinutes: number;
  courts: { court: number; referee: { id: string; name: string } | null; current: Match | null; suggestionId: string | null }[];
  queue: { match: Match; busyWith: { name: string; court: number | null }[]; restingMinutes: number }[];
  /** Người kiêm VĐV + trọng tài đang thi đấu (trận đang chiếm sân) — không giao chấm được. */
  playing: { userId: string; court: number | null }[];
}
