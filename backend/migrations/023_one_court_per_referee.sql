-- 023_one_court_per_referee.sql — Mỗi lượt một trọng tài chỉ cầm một sân.
--  * Một người chỉ phụ trách tối đa MỘT sân của giải: dữ liệu cũ một người nhiều sân chỉ giữ lần gán mới nhất.
--  * Trận đang ở sân (đang đánh / đã gọi) chốt trọng tài hiệu lực vào matches.referee_user_id, để đổi trọng tài sân
--    hay chuyển sân không đổi người chấm giữa trận.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

DELETE FROM court_referees cr
 USING court_referees newer
 WHERE newer.tournament_id = cr.tournament_id AND newer.user_id = cr.user_id
   AND (newer.assigned_at > cr.assigned_at OR (newer.assigned_at = cr.assigned_at AND newer.court > cr.court));

CREATE UNIQUE INDEX IF NOT EXISTS court_referees_one_court ON court_referees (tournament_id, user_id);

UPDATE matches m SET referee_user_id = cr.user_id
  FROM court_referees cr
 WHERE cr.tournament_id = m.tournament_id AND cr.court = m.court AND m.referee_user_id IS NULL
   AND (m.status = 'live' OR (m.called_at IS NOT NULL AND m.status IN ('pending', 'scheduled')));

COMMIT;
