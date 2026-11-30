-- 017_audit_fixes.sql — Sửa lỗi rà soát backend 30/11/2026 (docs/AUDIT_BACKEND_2026-11-30.md).
--  #1 users.created_for_tournament_id: giải mà BTC đã tạo tài khoản trọng tài này. BTC chỉ quản lý (đổi tên, đặt lại
--     mật khẩu, khoá) tài khoản do giải mình tạo — không chiếm được tài khoản khác bằng cách thêm vào giải làm trọng tài.
--  #3 Thêm hành động nhật ký còn thiếu.
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS created_for_tournament_id UUID REFERENCES tournaments(id) ON DELETE SET NULL;

-- Tài khoản BTC đã tạo trước bản này: lấy từ nhật ký 'referee_create' do BTC (không phải quản trị viên) ghi.
UPDATE users u SET created_for_tournament_id = src.tournament_id
  FROM (
    SELECT DISTINCT ON ((ev.details->>'userId')) (ev.details->>'userId')::uuid AS user_id, ev.tournament_id
      FROM tournament_events ev JOIN users actor ON actor.id = ev.actor_user_id
     WHERE ev.action = 'referee_create' AND actor.role <> 'admin'
       AND ev.details->>'userId' ~ '^[0-9a-f-]{36}$'
     ORDER BY (ev.details->>'userId'), ev.id
  ) src
 WHERE u.id = src.user_id AND u.created_for_tournament_id IS NULL AND u.role = 'user';

ALTER TABLE tournament_events DROP CONSTRAINT IF EXISTS tournament_events_action_check;
ALTER TABLE tournament_events ADD CONSTRAINT tournament_events_action_check CHECK (action IN
  ('draw', 'redraw', 'disqualify', 'reinstate', 'swap', 'edit_entry', 'schedule',
   'category_create', 'category_update', 'category_delete',
   'call_match', 'uncall_match', 'move_match', 'court_referee', 'athlete_update', 'rules_update',
   'referee_create', 'referee_update', 'referee_remove',
   'rally_fix_server', 'rally_undo', 'score_confirm', 'start_match', 'score_correct', 'assign_referee',
   'entries_add', 'entry_remove', 'knockout_create', 'match_reopen', 'staff_upsert', 'staff_remove',
   'tournament_update', 'tournament_delete', 'tournament_restore'));

COMMIT;
