-- 024_athlete_referee_link.sql — Người vừa thi đấu vừa cầm còi: gắn hồ sơ VĐV với tài khoản trọng tài của giải,
-- để kiểm tra "người bận" xét cả hai vai (đang thi đấu / đang cầm còi). Mỗi tài khoản gắn tối đa một VĐV mỗi giải.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE athletes ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS athletes_user_key ON athletes (tournament_id, user_id) WHERE user_id IS NOT NULL;

COMMIT;
