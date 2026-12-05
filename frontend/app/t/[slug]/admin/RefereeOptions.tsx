"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError } from "../../../lib/api";
import type { Match, Staff } from "../../../lib/types";
import { Button, Modal } from "../../../components/ui";
import { courtName, matchCourt } from "../../../lib/match";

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
/** Trận đang theo trọng tài sân: chưa gán riêng, hoặc người được chốt lúc gọi trận chính là trọng tài sân. */
export const followsCourtRef = (m: Pick<Match, "referee" | "noReferee">, courtRefId: string | null) =>
  !m.noReferee && (!m.referee || m.referee.id === courtRefId);
/** Giá trị ô "Trọng tài trận": "" = theo trọng tài sân (chọn lại "" là bỏ gán riêng). */
export const matchRefValue = (m: Pick<Match, "referee" | "noReferee">, courtRefId: string | null) =>
  courtRefId && m.noReferee ? NO_REFEREE : courtRefId && followsCourtRef(m, courtRefId) ? "" : m.referee?.id ?? "";
export const matchRefBody = (v: string) => (v === NO_REFEREE ? { refereeUserId: null, none: true } : { refereeUserId: v || null });

/**
 * Lưu trọng tài trận. Trận đang đánh bị khoá người chấm (409 REFEREE_LOCKED) → hỏi BTC; đồng ý thì gửi lại kèm `force`.
 * @returns trận máy chủ trả về, hoặc `null` khi BTC chọn giữ nguyên.
 */
export async function saveMatchReferee(m: Match, value: string, confirmLocked: (m: Match) => Promise<boolean>): Promise<Match | null> {
  const send = (force: boolean) => api<Match>(`/matches/${m.id}/referee`, { method: "PUT", body: { ...matchRefBody(value), ...(force ? { force } : {}) } });
  try {
    return await send(false);
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "REFEREE_LOCKED")) throw e;
    return (await confirmLocked(m)) ? send(true) : null;
  }
}

/** Hộp "Đổi người chấm giữa trận?" dùng chung: `confirm(m)` trả true khi BTC đồng ý. */
export function useRefLockConfirm() {
  const [pending, setPending] = useState<{ m: Match; resolve: (ok: boolean) => void } | null>(null);
  const confirm = (m: Match) => new Promise<boolean>((resolve) => setPending({ m, resolve }));
  const close = (ok: boolean) => { pending?.resolve(ok); setPending(null); };
  const dialog = (
    <Modal open={Boolean(pending)} onClose={() => close(false)} title="Đổi người chấm giữa trận?">
      <p className="text-sm text-slate-600">
        Trận <strong>{pending?.m.a?.name ?? "?"} – {pending?.m.b?.name ?? "?"}</strong> đang đánh. Người đang chấm sẽ mất quyền nhập điểm ngay;
        người mới chấm tiếp từ tỉ số hiện tại. Thao tác được ghi vào nhật ký.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => close(false)}>Giữ nguyên</Button>
        <Button variant="primary" onClick={() => close(true)}>Đổi người chấm</Button>
      </div>
    </Modal>
  );
  return { confirm, dialog };
}

/**
 * Ai đang bận, tính từ danh sách trận (trang Trận đấu & trọng tài — không có bảng sân): người chấm các trận đang ở sân
 * và trọng tài sân của chúng. `except`: trận đang chọn (người của chính trận / sân đó không tính là bận).
 */
export function matchListNotes(matches: Match[], except: Match) {
  const notes = new Map<string, RefNote>();
  const onCourt = matches.filter((x) => x.id !== except.id && x.court !== null && (x.status === "live" || x.calledAt));
  for (const x of matches) {
    if (x.court !== null && x.court !== except.court && x.courtReferee) notes.set(x.courtReferee.id, { label: `phụ trách sân ${matchCourt(x)}`, scoring: false });
  }
  for (const x of onCourt) {
    const scorer = x.noReferee ? x.referee : x.referee ?? x.courtReferee ?? null;
    if (scorer) notes.set(scorer.id, { label: `đang chấm sân ${matchCourt(x)}`, scoring: true });
  }
  return notes;
}

/** Lựa chọn đầu của ô "Trọng tài trận": theo trọng tài sân (nếu sân có) và "Chưa có trọng tài" (chỉ BTC chấm điểm). */
export function MatchRefBaseOptions({ courtLabel }: { courtLabel: string | null }) {
  return (
    <>
      {courtLabel && <option value="">— Theo {courtLabel} (bỏ gán riêng) —</option>}
      <option value={courtLabel ? NO_REFEREE : ""}>— Chưa có trọng tài —</option>
    </>
  );
}

/**
 * Ai đang bận trong lượt này, tính từ bảng sân: người chấm trận đang ở sân (gán riêng hoặc theo sân) và trọng tài sân.
 * `exceptCourt`: bỏ qua sân đang thao tác (người của chính sân đó không tính là bận).
 */
export function refereeNotes(courts: { court: number; referee: { id: string } | null; current: { referee?: { id: string } | null; noReferee?: boolean } | null }[], exceptCourt?: number,
  playing: { userId: string; court: number | null }[] = [], labels?: readonly string[]) {
  const notes = new Map<string, RefNote>();
  for (const c of courts) {
    if (c.court === exceptCourt) continue;
    if (c.referee && !notes.has(c.referee.id)) notes.set(c.referee.id, { label: `phụ trách sân ${courtName(labels, c.court)}`, scoring: false });
  }
  for (const c of courts) {
    const scorer = c.current ? (c.current.noReferee ? c.current.referee ?? null : c.current.referee ?? c.referee) : null;
    if (scorer && c.court !== exceptCourt) notes.set(scorer.id, { label: `đang chấm sân ${courtName(labels, c.court)}`, scoring: true });
  }
  // Người kiêm VĐV đang thi đấu: máy chủ chặn giao chấm (REFEREE_BUSY) dù ở sân nào.
  for (const p of playing) notes.set(p.userId, { label: `đang thi đấu sân ${courtName(labels, p.court)}`, scoring: true });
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
