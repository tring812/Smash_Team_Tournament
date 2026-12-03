"use client";

import Link from "next/link";
import type { Match, Staff } from "../../../lib/types";

/**
 * Các lựa chọn trong ô "Trọng tài" (trận / sân): gom theo vai trò để BTC thấy ngay ai là trọng tài của giải.
 * Chỉ người đã là trọng tài / BTC CỦA GIẢI mới được phân công (máy chủ kiểm lại) — tài khoản mới tạo ở trang
 * Tài khoản phải được thêm vào giải trước (chọn giải khi tạo, hoặc ở Ban tổ chức & trọng tài).
 */
export function RefereeOptions({ staff, notes, disableBusy = false }: {
  staff: Staff[];
  /** Người đang bận trong lượt này: nhãn ("đang chấm sân 2") và có đang chấm trận không. */
  notes?: ReadonlyMap<string, RefNote>;
  /** Khoá người đang chấm trận ở sân khác (mỗi lượt một trọng tài chỉ cầm một sân). */
  disableBusy?: boolean;
}) {
  const refs = staff.filter((s) => s.role === "referee");
  const orgs = staff.filter((s) => s.role === "organizer");
  const option = (r: Staff) => {
    const n = notes?.get(r.user_id);
    return <option key={r.user_id} value={r.user_id} disabled={disableBusy && n?.scoring}>{r.full_name}{n ? ` · ${n.label}` : ""}</option>;
  };
  return (
    <>
      {refs.length > 0 && (
        <optgroup label="Trọng tài">
          {refs.map(option)}
        </optgroup>
      )}
      {orgs.length > 0 && (
        <optgroup label="Ban tổ chức">
          {orgs.map(option)}
        </optgroup>
      )}
    </>
  );
}

export type RefNote = { label: string; scoring: boolean };

/** Giá trị ô "Trọng tài trận" cho lựa chọn "Chưa có trọng tài" (chỉ cần khi sân có trọng tài sân). */
export const NO_REFEREE = "none";
export const matchRefValue = (m: Pick<Match, "referee" | "noReferee">, courtHasRef: boolean) =>
  m.noReferee && courtHasRef ? NO_REFEREE : m.referee?.id ?? "";
export const matchRefBody = (v: string) => (v === NO_REFEREE ? { refereeUserId: null, none: true } : { refereeUserId: v || null });

/** Lựa chọn đầu của ô "Trọng tài trận": theo trọng tài sân (nếu sân có) và "Chưa có trọng tài" (chỉ BTC chấm điểm). */
export function MatchRefBaseOptions({ courtLabel }: { courtLabel: string | null }) {
  return (
    <>
      {courtLabel && <option value="">— Theo {courtLabel} —</option>}
      <option value={courtLabel ? NO_REFEREE : ""}>— Chưa có trọng tài —</option>
    </>
  );
}

/**
 * Ai đang bận trong lượt này, tính từ bảng sân: người chấm trận đang ở sân (gán riêng hoặc theo sân) và trọng tài sân.
 * `exceptCourt`: bỏ qua sân đang thao tác (người của chính sân đó không tính là bận).
 */
export function refereeNotes(courts: { court: number; referee: { id: string } | null; current: { referee?: { id: string } | null; noReferee?: boolean } | null }[], exceptCourt?: number) {
  const notes = new Map<string, RefNote>();
  for (const c of courts) {
    if (c.court === exceptCourt) continue;
    if (c.referee && !notes.has(c.referee.id)) notes.set(c.referee.id, { label: `phụ trách sân ${c.court}`, scoring: false });
  }
  for (const c of courts) {
    const scorer = c.current ? (c.current.noReferee ? c.current.referee ?? null : c.current.referee ?? c.referee) : null;
    if (scorer && c.court !== exceptCourt) notes.set(scorer.id, { label: `đang chấm sân ${c.court}`, scoring: true });
  }
  return notes;
}

/** Nhắc khi giải chưa có trọng tài nào: tài khoản tạo ở trang Tài khoản chưa tự thuộc giải. */
export function NoRefereeHint({ staff, slug }: { staff: Staff[] | null; slug: string }) {
  if (!staff || staff.some((s) => s.role === "referee")) return null;
  return (
    <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      Giải chưa có trọng tài nào nên ô phân công chỉ có Ban tổ chức. Tài khoản tạo ở trang Tài khoản cần được thêm vào giải:{" "}
      <Link href={`/t/${slug}/admin/staff`} className="font-bold underline">Ban tổ chức &amp; trọng tài</Link>.
    </p>
  );
}
