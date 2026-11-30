-- 020_schedule_slots.sql — Lưới lịch sân: BTC tự xếp từng trận vào ô (khung giờ × sân), bỏ xếp lịch tự động.
--  * schedule_slots: các khung giờ của giải, mỗi khung có độ dài riêng; 'break' = khung nghỉ (Khai mạc, Nghỉ trưa…).
--    Ngày thi đấu = ngày (giờ Việt Nam) của starts_at. Khung trong cùng ngày không chồng lên nhau.
--  * matches.slot_id: trận nằm ở khung nào (NULL = chưa xếp). matches.scheduled_at / slot_minutes luôn được
--    đồng bộ theo khung để các kiểm tra trùng giờ, sắp xếp và màn chiếu hiện có vẫn đúng.
--  * Lịch cũ: mỗi giờ bắt đầu khác nhau thành một khung; độ dài = thời lượng trận, cắt bớt nếu đè lên khung sau.
--  * Nhật ký thêm 'slot_edit' (thêm / sửa / xoá khung) và 'match_place' (đặt / đổi chỗ / gỡ trận khỏi ô).
BEGIN;

CREATE TABLE IF NOT EXISTS schedule_slots (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  starts_at     TIMESTAMPTZ NOT NULL,
  minutes       INTEGER NOT NULL CHECK (minutes BETWEEN 5 AND 240),
  kind          TEXT NOT NULL DEFAULT 'play' CHECK (kind IN ('play', 'break')),
  label         TEXT CHECK (label IS NULL OR char_length(label) <= 60),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- DEFERRABLE: dời cả dãy khung trong một câu UPDATE không vấp trùng giờ tạm thời giữa chừng.
  CONSTRAINT schedule_slots_tournament_start_key UNIQUE (tournament_id, starts_at) DEFERRABLE INITIALLY IMMEDIATE
);

ALTER TABLE matches ADD COLUMN IF NOT EXISTS slot_id UUID REFERENCES schedule_slots(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS matches_slot_idx ON matches (slot_id) WHERE slot_id IS NOT NULL;

-- Lịch đã có (xếp tự động / dời tay trước đây) → khung giờ.
INSERT INTO schedule_slots (tournament_id, starts_at, minutes)
SELECT x.tournament_id, x.scheduled_at,
       GREATEST(5, LEAST(x.dur, COALESCE(
         (EXTRACT(EPOCH FROM (x.next_at - x.scheduled_at)) / 60)::int, x.dur)))
  FROM (
    SELECT d.tournament_id, d.scheduled_at, d.dur,
           lead(d.scheduled_at) OVER (PARTITION BY d.tournament_id ORDER BY d.scheduled_at) AS next_at
      FROM (
        SELECT m.tournament_id, m.scheduled_at, LEAST(240, max(COALESCE(m.slot_minutes, t.slot_minutes))) AS dur
          FROM matches m JOIN tournaments t ON t.id = m.tournament_id
         WHERE m.scheduled_at IS NOT NULL AND m.slot_id IS NULL
         GROUP BY m.tournament_id, m.scheduled_at
      ) d
  ) x
 WHERE NOT EXISTS (SELECT 1 FROM schedule_slots s WHERE s.tournament_id = x.tournament_id AND s.starts_at = x.scheduled_at);

UPDATE matches m SET slot_id = s.id
  FROM schedule_slots s
 WHERE m.slot_id IS NULL AND s.tournament_id = m.tournament_id AND s.starts_at = m.scheduled_at;

ALTER TABLE tournament_events DROP CONSTRAINT IF EXISTS tournament_events_action_check;
ALTER TABLE tournament_events ADD CONSTRAINT tournament_events_action_check CHECK (action IN
  ('draw', 'redraw', 'disqualify', 'reinstate', 'swap', 'edit_entry', 'schedule',
   'category_create', 'category_update', 'category_delete',
   'call_match', 'uncall_match', 'move_match', 'court_referee', 'athlete_update', 'rules_update',
   'referee_create', 'referee_update', 'referee_remove',
   'rally_fix_server', 'rally_undo', 'score_confirm', 'start_match', 'score_correct', 'assign_referee',
   'entries_add', 'entry_remove', 'knockout_create', 'match_reopen', 'staff_upsert', 'staff_remove',
   'tournament_update', 'tournament_delete', 'tournament_restore', 'group_rename',
   'slot_edit', 'match_place'));

COMMIT;
