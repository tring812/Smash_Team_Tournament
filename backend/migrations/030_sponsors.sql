-- 030_sponsors.sql — Logo nhà tài trợ của giải (hiện trên thanh đầu Màn hình TV).
-- Logo lưu dạng data URL ảnh raster (PNG / JPEG / WebP) đã được trình duyệt thu nhỏ; không có endpoint tải tệp.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

CREATE TABLE IF NOT EXISTS tournament_sponsors (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  logo          TEXT NOT NULL CHECK (logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' AND char_length(logo) <= 60000),
  position      INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tournament_sponsors_tournament_idx ON tournament_sponsors (tournament_id, position);

ALTER TABLE tournament_events DROP CONSTRAINT IF EXISTS tournament_events_action_check;
ALTER TABLE tournament_events ADD CONSTRAINT tournament_events_action_check CHECK (action IN
  ('draw', 'redraw', 'disqualify', 'reinstate', 'swap', 'edit_entry', 'schedule',
   'category_create', 'category_update', 'category_delete',
   'call_match', 'uncall_match', 'move_match', 'court_referee', 'athlete_update', 'rules_update',
   'referee_create', 'referee_update', 'referee_remove',
   'rally_fix_server', 'rally_undo', 'score_confirm', 'start_match', 'score_correct', 'assign_referee',
   'entries_add', 'entry_remove', 'knockout_create', 'match_reopen', 'staff_upsert', 'staff_remove',
   'tournament_update', 'tournament_delete', 'tournament_restore', 'group_rename',
   'slot_edit', 'match_place', 'no_show_report',
   'sponsor_add', 'sponsor_remove', 'sponsor_reorder'));

COMMIT;
