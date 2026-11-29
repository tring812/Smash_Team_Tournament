-- 017_match_slot_minutes.sql — Lưu thời lượng dự kiến (phút) khi xếp lịch cho từng trận để kiểm tra trùng khung giờ chính xác giữa các giai đoạn.
BEGIN;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS slot_minutes INTEGER;
ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_slot_minutes_check;
ALTER TABLE matches ADD CONSTRAINT matches_slot_minutes_check
  CHECK (slot_minutes IS NULL OR slot_minutes BETWEEN 5 AND 240);

COMMIT;
