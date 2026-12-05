"use client";

import { useState, type FormEvent } from "react";
import { api, fmtTime } from "../../../lib/api";
import { usePoll } from "../../../lib/usePoll";
import type { Match, ScheduleSlot } from "../../../lib/types";
import { Button, Modal, Notice, Select } from "../../../components/ui";
import { matchTitle } from "../../../components/MatchViews";
import { useAdmin } from "./AdminContext";
import { courtName } from "../../../lib/match";

/**
 * Dời MỘT trận: trận chờ → chọn ô trên lưới lịch sân (khung giờ + sân, `PUT /matches/:id/placement`; ô đã có trận chờ
 * thì hai trận đổi chỗ). Trận đang ở sân (đang đánh / đã gọi) chỉ đổi được sân — "chuyển sân" (`PATCH /matches/:id`).
 */
export function MoveMatchModal({ match, courts, busyCourts = [], onClose, onDone }: {
  match: Match | null; courts: number;
  /** Sân đang có trận (đang đánh / đã gọi): không chọn được khi chuyển sân. */
  busyCourts?: number[];
  onClose: () => void;
  /** Có thì trang tự cập nhật bằng trận máy chủ trả về (không tải lại cả trang). */
  onDone?: (m: Match) => void;
}) {
  const { t, busy, act } = useAdmin();
  const onCourt = Boolean(match && (match.status === "live" || match.calledAt));
  // Chuyển sân: chọn sẵn sân trống đầu tiên (sân hiện tại và sân bận bị làm mờ).
  const [court, setCourt] = useState<string>(() => {
    if (!match) return "";
    if (!(match.status === "live" || match.calledAt)) return match.court && match.court <= courts ? String(match.court) : "";
    const free = Array.from({ length: courts }, (_, i) => i + 1).find((n) => n !== match.court && !busyCourts.includes(n));
    return free ? String(free) : "";
  });
  const [slotId, setSlotId] = useState<string>(match?.slotId ?? "");
  const slots = usePoll((sig) => (match && !onCourt
    ? api<ScheduleSlot[]>(`/tournaments/${match.tournamentId}/slots`, { signal: sig }) : Promise.resolve([] as ScheduleSlot[])), [match?.id, onCourt], 60_000);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!match) return;
    if (!onCourt && slotId && !court) { setErr("Chọn sân"); return; }
    // Lỗi (trùng sân / trùng VĐV) hiện NGAY TRONG hộp thoại, giữ nguyên lựa chọn để sửa.
    setSaving(true);
    setErr(null);
    try {
      const moved = onCourt
        ? await api<Match>(`/matches/${match.id}`, { method: "PATCH", body: { court: Number(court) } })
        : await api<Match>(`/matches/${match.id}/placement`, { method: "PUT", body: slotId ? { slotId, court: Number(court) } : { slotId: null } });
      await act(async () => moved, onCourt ? `Đã chuyển sang sân ${courtName(t.court_labels, Number(court))}` : "Đã dời trận", onDone ? { local: onDone } : undefined);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={Boolean(match)} onClose={onClose} title={onCourt ? "Chuyển sân" : "Dời trận"}>
      {match && (
        <form onSubmit={submit} className="space-y-4">
          {err && <Notice kind="error">{err}</Notice>}
          <div className="rounded-2xl bg-slate-50 p-3 text-sm">
            <p className="text-xs text-slate-500">{matchTitle(match)}</p>
            <p className="font-semibold text-slate-900">{match.a?.name ?? "?"} <span className="text-slate-400">vs</span> {match.b?.name ?? "?"}</p>
          </div>
          <Select label="Sân" value={court} onChange={(e) => setCourt(e.target.value)} required={onCourt}>
            {!onCourt && <option value="">— Chưa chọn sân —</option>}
            {Array.from({ length: courts }, (_, i) => {
              const n = i + 1;
              const current = onCourt && n === match.court;
              const busyHere = onCourt && !current && busyCourts.includes(n);
              return (
                <option key={n} value={n} disabled={current || busyHere}>
                  Sân {courtName(t.court_labels, n)}{current ? " — sân hiện tại" : busyHere ? " — đang có trận" : ""}
                </option>
              );
            })}
          </Select>
          {onCourt ? (
            <p className="text-xs text-slate-500">Trận đang ở sân: chỉ chuyển sân (sân mới phải đang trống), điểm số giữ nguyên.</p>
          ) : (
            <>
              <Select label="Khung giờ (lưới lịch sân)" value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                <option value="">— Chưa xếp (gỡ khỏi lưới) —</option>
                {(slots.data ?? []).filter((x) => x.kind === "play").map((x) => (
                  <option key={x.id} value={x.id}>{fmtTime(x.startsAt)} · {x.minutes} phút{x.label ? ` · ${x.label}` : ""}</option>
                ))}
              </Select>
              <p className="text-xs text-slate-500">Ô đã có trận chờ thì hai trận đổi chỗ. Không cho VĐV đánh 2 sân trong cùng khung. Thêm / sửa khung ở trang Xếp lịch sân.</p>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Huỷ</Button>
            <Button type="submit" variant="primary" loading={busy || saving}>{onCourt ? "Chuyển sân" : "Lưu"}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
