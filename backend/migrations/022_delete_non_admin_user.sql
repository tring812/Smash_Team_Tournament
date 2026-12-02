-- 022_delete_non_admin_user.sql — Cho phép admin xoá tài khoản không phải admin mà vẫn giữ nguyên
-- nhật ký BTC / điểm (actor_user_id / created_by → NULL qua trigger ON DELETE SET NULL của khoá ngoại).
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE court_referees DROP CONSTRAINT IF EXISTS court_referees_user_id_fkey;
ALTER TABLE court_referees ADD CONSTRAINT court_referees_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE tournament_events ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE tournament_events DROP CONSTRAINT IF EXISTS tournament_events_actor_user_id_fkey;
ALTER TABLE tournament_events ADD CONSTRAINT tournament_events_actor_user_id_fkey
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE match_score_events ALTER COLUMN actor_user_id DROP NOT NULL;
ALTER TABLE match_score_events DROP CONSTRAINT IF EXISTS match_score_events_actor_user_id_fkey;
ALTER TABLE match_score_events ADD CONSTRAINT match_score_events_actor_user_id_fkey
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE match_rallies DROP CONSTRAINT IF EXISTS match_rallies_created_by_fkey;
ALTER TABLE match_rallies ADD CONSTRAINT match_rallies_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

COMMIT;
