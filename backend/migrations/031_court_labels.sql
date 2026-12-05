-- 031_court_labels.sql — Số hiệu sân do BTC đặt (vd sân 1 của giải là "Sân 5" ở nhà thi đấu).
-- court_labels[i] là tên của sân i+1; chuỗi rỗng / thiếu = dùng số sân. Chỉ đổi cách hiển thị, trận vẫn lưu số sân.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS court_labels JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_court_labels_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_court_labels_check
  CHECK (jsonb_typeof(court_labels) = 'array' AND jsonb_array_length(court_labels) <= 50);

COMMIT;
