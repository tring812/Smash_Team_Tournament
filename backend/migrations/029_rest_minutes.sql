-- 029_rest_minutes.sql — Thời gian nghỉ tối thiểu giữa 2 trận của một VĐV thành cài đặt của giải (trước cố định 10 phút).
-- Điều phối sân dùng để ghi "đang nghỉ" và tránh gợi ý trận có VĐV vừa đánh xong. 0 = không cần nghỉ.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS rest_minutes INTEGER NOT NULL DEFAULT 10;
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_rest_minutes_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_rest_minutes_check CHECK (rest_minutes BETWEEN 0 AND 60);

COMMIT;
