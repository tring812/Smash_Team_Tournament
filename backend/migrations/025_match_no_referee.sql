-- 025_match_no_referee.sql — BTC chọn "Chưa có trọng tài" cho một trận: trận không theo trọng tài sân,
-- chỉ BTC nhập điểm, cho tới khi BTC gán người hoặc chọn lại "theo trọng tài sân".
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS no_referee boolean NOT NULL DEFAULT false;

COMMIT;
