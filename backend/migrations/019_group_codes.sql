-- Mã đội theo nội dung: vị trí của đội trong bảng (1, 2, 3…) → mã "<mã nội dung>-<bảng><vị trí>", vd MS-A1.
-- BTC tìm cặp đấu theo mã khi xếp sân tay. Thêm hành động 'group_rename' (đổi tên bảng) vào nhật ký.
BEGIN;

ALTER TABLE group_members ADD COLUMN IF NOT EXISTS position INTEGER CHECK (position IS NULL OR position >= 1);

-- Đội đã chia bảng trước migration này: đánh số theo thăm phụ rồi id (cùng thứ tự sinh lịch vòng tròn).
UPDATE group_members gm SET position = x.rn
  FROM (
    SELECT gm2.entry_id, row_number() OVER (PARTITION BY gm2.group_id ORDER BY e.draw_lot NULLS LAST, e.id) AS rn
      FROM group_members gm2 JOIN entries e ON e.id = gm2.entry_id
  ) x
 WHERE gm.entry_id = x.entry_id AND gm.position IS NULL;

ALTER TABLE tournament_events DROP CONSTRAINT IF EXISTS tournament_events_action_check;
ALTER TABLE tournament_events ADD CONSTRAINT tournament_events_action_check CHECK (action IN
  ('draw', 'redraw', 'disqualify', 'reinstate', 'swap', 'edit_entry', 'schedule',
   'category_create', 'category_update', 'category_delete',
   'call_match', 'uncall_match', 'move_match', 'court_referee', 'athlete_update', 'rules_update',
   'referee_create', 'referee_update', 'referee_remove',
   'rally_fix_server', 'rally_undo', 'score_confirm', 'start_match', 'score_correct', 'assign_referee',
   'entries_add', 'entry_remove', 'knockout_create', 'match_reopen', 'staff_upsert', 'staff_remove',
   'tournament_update', 'tournament_delete', 'tournament_restore', 'group_rename'));

COMMIT;
