"use client";

import { useContext, useState, type FormEvent } from "react";
import { Button, Field, Modal, Notice, Select } from "../../../components/ui";
import { api } from "../../../lib/api";
import { completeScore } from "../../../lib/matchControls";
import type { Game, Match, ResultCorrection } from "../../../lib/types";
import { AdminContext } from "./AdminContext";
import { matchCourt } from "../../../lib/match";

export function CorrectResultModal({ match, onClose, onDone }: { match: Match; onClose: () => void; onDone?: (updated: Match) => void }) {
  const admin = useContext(AdminContext);
  const [winner, setWinner] = useState<"" | "a" | "b">(match.status === "walkover" ? match.winner ?? "" : "");
  const [scores, setScores] = useState<[string, string][]>(() => Array.from(
    { length: match.rules.gamesToWin * 2 - 1 },
    (_, i) => match.games[i] ? [String(match.games[i][0]), String(match.games[i][1])] : ["", ""],
  ));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Bước xác nhận "Mở lại để đánh tiếp" (trọng tài bấm nhầm Kết thúc / W.O.). */
  const [reopening, setReopening] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const base = { version: match.version, reason: reason.trim() };
    let body: ResultCorrection;
    if (winner) {
      body = { ...base, action: "walkover", walkoverWinner: winner };
    } else {
      const games: Game[] = [];
      for (const [i, [a, b]] of scores.entries()) {
        if (!a && !b) continue;
        if (!a || !b || games.length !== i || !/^\d+$/.test(a) || !/^\d+$/.test(b)) {
          setError("Nhập đủ điểm hai bên theo thứ tự game, không để trống game ở giữa.");
          return;
        }
        games.push([Number(a), Number(b)]);
      }
      if (!completeScore(games, match.rules)) {
        setError("Tỉ số chưa hợp lệ hoặc chưa đủ số game thắng theo luật của trận.");
        return;
      }
      body = { ...base, action: "finish", games };
    }
    setError(null);
    setSaving(true);
    try {
      const updated = await api<Match>(`/matches/${match.id}/result`, { method: "PUT", body });
      if (admin) await admin.act(async () => updated, "Đã sửa kết quả và lưu lý do vào nhật ký");
      onDone?.(updated);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function reopen() {
    setError(null);
    setSaving(true);
    try {
      const updated = await api<Match>(`/matches/${match.id}/reopen`, { method: "POST", body: { reason: reason.trim() } });
      if (admin) await admin.act(async () => updated, "Đã mở lại trận để đánh tiếp");
      onDone?.(updated);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Sửa kết quả đã chốt">
      <form className="space-y-4" onSubmit={submit}>
        {error && <Notice kind="error">{error}</Notice>}
        <p className="text-sm font-semibold">{match.a?.name} – {match.b?.name}</p>
        <p className="text-sm text-slate-600">Trận không mở lại và không chiếm sân. Nhật ký BTC lưu kết quả trước, sau và lý do sửa.</p>
        <Select label="Cách xác nhận kết quả" value={winner} onChange={(e) => setWinner(e.target.value as typeof winner)}>
          <option value="">Tính theo tỉ số</option>
          <option value="a">W.O. — {match.a?.name} thắng</option>
          <option value="b">W.O. — {match.b?.name} thắng</option>
        </Select>
        {!winner && scores.map((game, i) => (
          <fieldset key={i} className="grid grid-cols-2 gap-3">
            <legend className="mb-1 text-sm font-semibold">Game {i + 1}</legend>
            {game.map((value, side) => (
              <Field key={side} label={side === 0 ? "Điểm bên A" : "Điểm bên B"}
                type="number" min={0} max={match.rules.maxPoints} inputMode="numeric" value={value}
                onChange={(e) => setScores(scores.map((g, j) => i !== j ? g : side === 0 ? [e.target.value, g[1]] : [g[0], e.target.value]))} />
            ))}
          </fieldset>
        ))}
        <Field label="Lý do sửa kết quả" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)}
          hint="Không ghi thông tin liên hệ hay mã số sinh viên." />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" variant="primary" loading={saving && !reopening} disabled={saving || reason.trim().length < 3}>Lưu kết quả</Button>
        </div>
        <div className="space-y-2 border-t border-slate-200 pt-4">
          <p className="text-sm font-semibold">Trọng tài bấm nhầm kết thúc giữa trận?</p>
          {!reopening ? (
            <Button variant="outline" disabled={saving} onClick={() => setReopening(true)}>Mở lại để đánh tiếp</Button>
          ) : (
            <>
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Trận về <b>Đang đánh</b> {match.court ? `ở sân ${matchCourt(match)}` : ""} với tỉ số hiện có (W.O. xử khi chưa ra sân thì về hàng chờ).
                Đội thắng được rút khỏi trận vòng sau nếu trận đó chưa đấu. Nhật ký lưu lý do ở trên.
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" disabled={saving} onClick={() => setReopening(false)}>Thôi</Button>
                <Button variant="primary" loading={saving} disabled={reason.trim().length < 3} onClick={() => void reopen()}>Xác nhận mở lại</Button>
              </div>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}
