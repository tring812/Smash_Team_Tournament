-- 028_referee_from_court.sql — Đánh dấu người chấm được chốt TỪ trọng tài sân (khi gọi / bắt đầu trận), để rút trận
-- về hàng chờ thì trận lại "theo trọng tài sân" kể cả khi trọng tài sân đã đổi người trong lúc đó.
-- Dữ liệu cũ để false (giữ cách cũ: chỉ nhận ra khi người chấm vẫn là trọng tài sân).
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS referee_from_court BOOLEAN NOT NULL DEFAULT false;

COMMIT;
