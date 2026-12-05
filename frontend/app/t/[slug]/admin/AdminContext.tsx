"use client";

import { createContext, useContext } from "react";
import { fmtTime } from "../../../lib/api";
import type { Tournament, TournamentEvent } from "../../../lib/types";
import { courtName } from "../../../lib/match";

/**
 * `local`: trang tự cập nhật phần dữ liệu vừa đổi (vd thay đúng trận máy chủ trả về) → KHÔNG tăng `version`, nên không tải
 * lại thông tin giải + mọi danh sách của trang. Bỏ trống = tải lại toàn bộ như trước (bốc thăm, xếp lịch, sửa đội…).
 */
export type ActFn = <R>(fn: () => Promise<R>, ok: string | ((r: R) => string), opts?: { local?: (r: R) => void }) => Promise<boolean>;

export interface AdminCtx {
  t: Tournament;
  /** Tăng sau mỗi thao tác thành công → các trang con tải lại dữ liệu. */
  version: number;
  busy: boolean;
  /** Chạy một thao tác ghi, báo kết quả ở đầu trang, tải lại (hoặc để trang tự cập nhật — xem ActFn). True nếu thành công. */
  act: ActFn;
  setError: (text: string) => void;
}

export const AdminContext = createContext<AdminCtx | null>(null);

export function useAdmin(): AdminCtx {
  const v = useContext(AdminContext);
  if (!v) throw new Error("useAdmin phải nằm trong AdminLayout");
  return v;
}

export const STAGE_LABEL: Record<Tournament["categories"][number]["stage"], string> = {
  setup: "Nhận đăng ký", groups: "Vòng bảng", knockout: "Loại trực tiếp", completed: "Đã xong",
};

export const ACTION_LABEL: Record<TournamentEvent["action"], string> = {
  draw: "Bốc thăm", redraw: "Bốc thăm lại", disqualify: "Truất quyền", reinstate: "Huỷ truất quyền",
  swap: "Đổi bảng", edit_entry: "Sửa đội", schedule: "Xếp lịch",
  category_create: "Tạo nội dung", category_update: "Sửa nội dung", category_delete: "Xoá nội dung",
  call_match: "Gọi vào sân", uncall_match: "Rút trận", move_match: "Dời trận", court_referee: "Trọng tài sân", athlete_update: "Sửa hồ sơ VĐV", rules_update: "Luật điểm theo vòng",
  referee_create: "Tạo TK trọng tài", referee_update: "Sửa TK trọng tài", referee_remove: "Gỡ trọng tài",
  rally_fix_server: "Sửa người giao", rally_undo: "Hoàn tác pha cầu", score_confirm: "Xác nhận kết quả",
  start_match: "Bắt đầu trận", score_correct: "Sửa kết quả", assign_referee: "Phân công trọng tài",
  entries_add: "Thêm đội", entry_remove: "Xoá đội", knockout_create: "Tạo nhánh", match_reopen: "Mở lại trận",
  staff_upsert: "Thêm / đổi nhân sự", staff_remove: "Gỡ nhân sự",
  tournament_update: "Sửa thông tin giải", tournament_delete: "Xoá giải", tournament_restore: "Khôi phục giải",
  group_rename: "Đổi tên bảng", slot_edit: "Sửa khung giờ", match_place: "Xếp trận vào ô", no_show_report: "Báo VĐV chưa vào sân",
  sponsor_add: "Thêm nhà tài trợ", sponsor_remove: "Xoá nhà tài trợ", sponsor_reorder: "Xếp nhà tài trợ",
};

const STAFF_ROLE: Record<string, string> = { organizer: "BTC", referee: "trọng tài" };
const TOURNAMENT_FIELD: Record<string, string> = {
  name: "tên", slug: "đường dẫn", venue: "địa điểm", startsAt: "giờ khai mạc", courts: "số sân", slotMinutes: "phút/trận", restMinutes: "phút nghỉ",
  maxCategoriesPerAthlete: "số nội dung tối đa", status: "trạng thái",
};
const TOURNAMENT_STATUS: Record<string, string> = { draft: "nháp", published: "công bố", ongoing: "đang diễn ra", completed: "kết thúc" };

/** Tóm tắt 1 dòng nhật ký để hiển thị. */
/** `labels`: số hiệu sân của giải (t.court_labels) để nhật ký ghi đúng tên sân. */
export function describeEvent(ev: TournamentEvent, labels?: readonly string[]): string {
  const cn = (n: unknown) => courtName(labels, typeof n === "number" ? n : null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- details là JSON tự do theo từng action
  const d = ev.details as Record<string, any>;
  switch (ev.action) {
    case "disqualify": return `${d.athleteName ? `${d.athleteName} · đội ${d.name}${d.scope === "tournament" ? " · toàn giải" : ""}` : d.name} — ${d.reason}${d.cancelledMatches ? ` (huỷ ${d.cancelledMatches} trận)` : ""}${d.walkoverMatchId ? " (đối thủ thắng W.O)" : ""}`;
    case "reinstate": return `${d.name} (khôi phục ${d.restoredMatches} trận)`;
    case "swap": return `${d.a?.name} (${d.a?.from}→${d.a?.to}) ⇄ ${d.b?.name} (${d.b?.from}→${d.b?.to})`;
    case "edit_entry": return `${d.before?.name} → ${d.after?.name}`;
    case "schedule": return `${d.stage === "knockout" ? "Loại trực tiếp" : "Vòng bảng"}: ${d.scheduled} trận, ${d.courts} sân, ${d.slotMinutes} phút/trận, từ ${fmtTime(String(d.startsAt))}${typeof d.noRest === "number" ? ` · ${d.noRest} lượt VĐV không được nghỉ` : ""}`;
    case "category_create": return `${d.code} — ${d.name}`;
    case "category_update": return d.before?.code !== d.after?.code || d.before?.name !== d.after?.name
      ? `${d.before?.code} — ${d.before?.name} → ${d.after?.code} — ${d.after?.name}` : `${d.after?.code}: ${(d.fields as string[] | undefined)?.join(", ") ?? ""}`;
    case "category_delete": return `${d.code} — ${d.name} (${d.entries} đội)`;
    case "start_match": return `Bắt đầu trên sân ${cn(d.court)}`;
    case "call_match": return `Sân ${cn(d.court)}${d.fromCourt && d.fromCourt !== d.court ? ` (lịch dự kiến sân ${cn(d.fromCourt)})` : ""}`;
    case "rally_fix_server": return `Người giao: ${d.name ?? d.server}${Array.isArray(d.score) ? ` (lúc ${d.score[0]}-${d.score[1]})` : ""}`;
    case "rally_undo": return `Bỏ ${d.type === "point" ? `pha cầu${Array.isArray(d.score) ? ` ${d.score[0]}-${d.score[1]}` : ""}` : d.type === "start" ? "chọn người giao" : "sửa người giao"}`;
    case "score_confirm": return d.walkover ? `Bỏ cuộc — bên ${String(d.winner).toUpperCase()} thắng` : `Kết quả ${(d.games as number[][] | null)?.map((g) => g.join("-")).join(", ") ?? ""}`;
    case "score_correct": {
      const describe = (r: { status: string; winner: string; games: number[][] }) => r.status === "walkover"
        ? `W.O. (${String(r.winner).toUpperCase()} thắng)` : r.games.map((g) => g.join("–")).join(", ");
      return `${d.teams.join(" – ")}: ${describe(d.before)} → ${describe(d.after)}. Lý do: ${d.reason}`;
    }
    case "group_rename": return `Bảng ${d.from} → bảng ${d.to}`;
    case "slot_edit": return d.op === "create"
      ? `Thêm ${d.count} khung ${d.kind === "break" ? "nghỉ " : ""}× ${d.minutes} phút từ ${fmtTime(String(d.at))}${d.shifted ? ` · ${d.shifted} khung sau lùi xuống` : ""}`
      : d.op === "delete" ? `Xoá khung ${fmtTime(String(d.at))}${d.shifted ? ` · ${d.shifted} khung sau kéo lên` : ""}`
      : `Khung ${fmtTime(String(d.from?.at))} (${d.from?.minutes}′) → ${fmtTime(String(d.to?.at))} (${d.to?.minutes}′)${d.shifted ? ` · ${d.shifted} khung sau dời ${d.shiftMinutes > 0 ? "+" : ""}${d.shiftMinutes}′` : ""}`;
    case "match_place": return d.to
      ? `${d.from?.at ? `Sân ${cn(d.from.court)} · ${fmtTime(String(d.from.at))}` : "Chưa xếp"} → Sân ${cn(d.to.court)} · ${fmtTime(String(d.to.at))}${d.swappedWith ? " (đổi chỗ)" : ""}`
      : `Gỡ khỏi lưới (Sân ${d.from?.court ? cn(d.from.court) : "—"} · ${d.from?.at ? fmtTime(String(d.from.at)) : "—"})`;
    case "uncall_match": return `Rút khỏi sân ${cn(d.court)}, về hàng chờ`;
    case "no_show_report": return `Sân ${cn(d.court)}: ${d.side === "both" ? "cả hai bên" : `bên ${String(d.side).toUpperCase()}`} chưa vào sân`;
    case "move_match": return `Sân ${d.from?.court ? cn(d.from.court) : "—"} · ${d.from?.at ? fmtTime(String(d.from.at)) : "chưa xếp"} → Sân ${d.to?.court ? cn(d.to.court) : "—"} · ${d.to?.at ? fmtTime(String(d.to.at)) : "chưa xếp"}`;
    case "assign_referee": return d.referee ? `Giao trận cho trọng tài ${d.referee}` : d.none ? "Trận chưa có trọng tài (chỉ BTC chấm)" : "Trận theo trọng tài sân";
    case "court_referee": return `Sân ${cn(d.court)}: ${d.referee ?? "bỏ trọng tài"}`;
    case "athlete_update": return `${d.before && d.before !== d.name ? `${d.before} → ` : ""}${d.name}: ${(d.fields as string[] | undefined)?.map((f) => ({ fullName: "họ tên", studentId: "MSSV", phone: "SĐT", email: "email", club: "CLB" } as Record<string, string>)[f] ?? f).join(", ") ?? ""}`;
    case "rules_update": {
      const a = (d.after ?? {}) as { group?: unknown; knockout?: Record<string, unknown> };
      const parts = [a.group ? "vòng bảng" : null, ...Object.keys(a.knockout ?? {}).map((k) => (k === "*" ? "mọi vòng loại" : k === "1" ? "chung kết" : k === "2" ? "bán kết" : k === "3" ? "tứ kết" : `vòng 1/${2 ** (Number(k) - 1)}`))].filter(Boolean);
      return `${d.code}: ${parts.length ? `luật riêng cho ${parts.join(", ")}` : "bỏ mọi luật riêng (dùng mặc định)"}`;
    }
    case "sponsor_add": case "sponsor_remove": return String(d.name ?? "");
    case "sponsor_reorder": return `${d.count} logo`;
    case "referee_create": return `${d.name} (@${d.username})`;
    case "referee_update": return `${d.name}: ${(d.fields as string[] | undefined)?.map((f) => ({ fullName: "đổi tên", password: "đặt lại mật khẩu", disabled: d.disabled ? "khoá" : "mở khoá" } as Record<string, string>)[f] ?? f).join(", ") ?? ""}`;
    case "referee_remove": return `${d.name}${d.disabled ? " (đã khoá tài khoản)" : ""}${d.unassignedMatches ? ` · bỏ phân công ${d.unassignedMatches} trận` : ""}`;
    case "entries_add": return `${d.code}: +${d.count} đội`;
    case "entry_remove": return `${d.code}: ${d.name}`;
    case "knockout_create": return `${d.code}: ${d.qualifiers} đội, ${d.rounds} vòng${d.thirdPlace ? ", có tranh hạng Ba–Tư" : ""}`;
    case "match_reopen": return `Trận về trạng thái đang đánh (trước: ${d.before?.status === "walkover" ? "W.O." : (d.before?.games as number[][] | undefined)?.map((g) => g.join("–")).join(", ") ?? ""})${d.reason ? `. Lý do: ${d.reason}` : ""}`;
    case "staff_upsert": return `${d.name}: ${d.before ? `${STAFF_ROLE[d.before] ?? d.before} → ` : ""}${STAFF_ROLE[d.role] ?? d.role}`;
    case "staff_remove": return `${d.name} (${STAFF_ROLE[d.role] ?? d.role})`;
    case "tournament_update": return `${(d.fields as string[] | undefined)?.map((f) => TOURNAMENT_FIELD[f] ?? f).join(", ") ?? ""}${d.status ? ` · ${TOURNAMENT_STATUS[d.status] ?? d.status}` : ""}${d.auto ? " (tự động khi trận đầu tiên bắt đầu)" : ""}`;
    case "tournament_delete": case "tournament_restore": return `${d.name} (${d.slug})`;
    case "draw": case "redraw":
      // Bốc / tạo lại NHÁNH (nội dung loại trực tiếp hoặc nhánh sau vòng bảng) không có danh sách bảng.
      if (d.knockout || d.direct) return `Nhánh ${d.code}: ${d.qualifiers} đội, ${d.rounds} vòng${d.manual ? " (xếp cặp thủ công)" : ""}`;
      return `${(d.groups as unknown[] | undefined)?.length ?? 0} bảng${d.manual ? " (chia theo file)" : ""}${d.sameAsBefore ? " (chỉ có 1 cách chia)" : ""}`;
    default: return "";
  }
}
