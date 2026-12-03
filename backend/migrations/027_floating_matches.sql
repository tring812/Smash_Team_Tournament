-- 027_floating_matches.sql — Dọn trận "lơ lửng ngoài lưới" còn sót từ trước khi PATCH /matches/:id thôi nhận giờ:
-- trận chờ (chưa gọi) có giờ nhưng không gắn ô lịch → không dịch theo khi BTC dời khung, mà vẫn chiếm giờ đó khi
-- kiểm tra trùng lịch và hiện ở lịch công khai.
--  * Có ô chơi trùng đúng giờ bắt đầu → gắn vào ô đó (giữ sân).
--  * Không có → về "Chưa xếp" (bỏ giờ / sân), BTC xếp lại trên lưới.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

UPDATE matches m SET slot_id = s.id, version = m.version + 1, updated_at = now()
  FROM schedule_slots s
 WHERE m.slot_id IS NULL AND m.scheduled_at IS NOT NULL AND m.called_at IS NULL AND m.status IN ('pending', 'scheduled')
   AND s.tournament_id = m.tournament_id AND s.starts_at = m.scheduled_at AND s.kind = 'play';

UPDATE matches SET court = NULL, scheduled_at = NULL, slot_minutes = NULL,
       status = CASE WHEN status = 'scheduled' THEN 'pending' ELSE status END, version = version + 1, updated_at = now()
 WHERE slot_id IS NULL AND scheduled_at IS NOT NULL AND called_at IS NULL AND status IN ('pending', 'scheduled');

COMMIT;
