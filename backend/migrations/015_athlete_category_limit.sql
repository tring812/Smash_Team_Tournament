-- Cho phép cấu hình giới hạn số nội dung tối đa mỗi VĐV được đăng ký trong giải (NULL = không giới hạn).
BEGIN;

ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS max_categories_per_athlete INT;
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_max_categories_per_athlete_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_max_categories_per_athlete_check
  CHECK (max_categories_per_athlete IS NULL OR max_categories_per_athlete BETWEEN 1 AND 20);

COMMIT;
