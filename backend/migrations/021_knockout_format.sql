-- 021_knockout_format.sql — Hình thức thi đấu của nội dung:
--  * 'groups'   (mặc định, như trước): vòng bảng vòng tròn → nhánh loại trực tiếp.
--  * 'knockout' : KHÔNG chia bảng — bốc thăm xếp thẳng mọi đội vào nhánh loại trực tiếp (ví dụ 8 đội đánh từ tứ kết).
BEGIN;

ALTER TABLE categories ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'groups';
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_format_check;
ALTER TABLE categories ADD CONSTRAINT categories_format_check CHECK (format IN ('groups', 'knockout'));

COMMIT;
