-- 026_no_show_report.sql — Trọng tài báo BTC: VĐV đã được gọi ra sân nhưng chưa có mặt.
--  * matches.no_show_side ('a' | 'b' | 'both') + thời điểm báo; tự xoá khi trận bắt đầu, bị rút về,
--    được gọi lại hoặc có kết quả. Không lưu ghi chú tự do: trận hiện ở trang công khai.
--  * Nhật ký thêm hành động 'no_show_report'.
-- Idempotent. Runner tự ghi schema_migrations.

BEGIN;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS no_show_side TEXT;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS no_show_reported_at TIMESTAMPTZ;
ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_no_show_side_check;
ALTER TABLE matches ADD CONSTRAINT matches_no_show_side_check CHECK (no_show_side IS NULL OR no_show_side IN ('a', 'b', 'both'));

ALTER TABLE tournament_events DROP CONSTRAINT IF EXISTS tournament_events_action_check;
ALTER TABLE tournament_events ADD CONSTRAINT tournament_events_action_check CHECK (action IN
  ('draw', 'redraw', 'disqualify', 'reinstate', 'swap', 'edit_entry', 'schedule',
   'category_create', 'category_update', 'category_delete',
   'call_match', 'uncall_match', 'move_match', 'court_referee', 'athlete_update', 'rules_update',
   'referee_create', 'referee_update', 'referee_remove',
   'rally_fix_server', 'rally_undo', 'score_confirm', 'start_match', 'score_correct', 'assign_referee',
   'entries_add', 'entry_remove', 'knockout_create', 'match_reopen', 'staff_upsert', 'staff_remove',
   'tournament_update', 'tournament_delete', 'tournament_restore', 'group_rename',
   'slot_edit', 'match_place', 'no_show_report'));

COMMIT;
