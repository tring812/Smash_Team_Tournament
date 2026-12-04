"use client";

import { useParams } from "next/navigation";
import { useMemo } from "react";
import { api } from "../../../../lib/api";
import { usePoll } from "../../../../lib/usePoll";
import { useLive } from "../../../../lib/useLive";
import { useMatchPatches } from "../../../../lib/useMatchPatches";
import type { Match, Tournament } from "../../../../lib/types";
import { Scoreboard } from "../../../../components/Scoreboard";

/**
 * KHUNG TỈ SỐ CHO OBS (Browser Source) — công khai, không cần đăng nhập, gắn theo SÂN chứ không theo trận:
 * BTC gọi trận mới vào sân thì khung tự chuyển sang trận đó, không phải đổi link trong OBS.
 * Nền trong suốt, chỉ có khung ở góc trái trên (nguồn 1920×1080). Sân trống / chưa có trận → không hiện gì.
 * Cập nhật tức thì qua SSE như màn hình TV; polling dự phòng.
 */
export default function ObsCourtPage() {
  const { slug, court: courtParam } = useParams<{ slug: string; court: string }>();
  const court = Number(courtParam);
  const t = usePoll((s) => api<Tournament>(`/tournaments/${encodeURIComponent(slug)}`, { signal: s }), [slug], 300_000);
  const { tick, matchEvent, live } = useLive(t.data?.id);
  const patch = useMatchPatches(matchEvent);
  const matches = usePoll(
    (s) => (t.data ? api<Match[]>(`/tournaments/${t.data.id}/matches`, { signal: s }) : Promise.resolve([])),
    [t.data?.id, tick], live ? 30_000 : 15_000,
  );

  const current = useMemo(() => {
    const here = (matches.data ?? []).map(patch).filter((m) => m.court === court);
    return here.find((m) => m.status === "live") ?? here.find((m) => m.calledAt && (m.status === "scheduled" || m.status === "pending"));
  }, [matches.data, patch, court]);

  // Biên bản (để biết bên đang giao cầu) chỉ tải cho MỘT trận đang ở sân, mỗi khi trận đó đổi version.
  const detail = usePoll(
    (s) => (current ? api<Match>(`/matches/${current.id}`, { signal: s }) : Promise.resolve(null)),
    [current?.id, current?.version], 0,
  );
  const shown = current && detail.data?.id === current.id
    ? (detail.data.version >= current.version ? detail.data : { ...current, rallies: detail.data.rallies })
    : current;

  return (
    <main id="main" className="min-h-dvh p-12">
      {/* OBS ghép khung lên hình camera: bỏ nền trang. */}
      <style>{"html,body{background:transparent!important}"}</style>
      {Number.isInteger(court) && court > 0 && shown && <Scoreboard match={shown} court={court} />}
    </main>
  );
}
