/** Lưới Điều phối sân: cột sân chia đều (table-fixed + colgroup) và mỗi ô hiển thị mã + tên cặp đấu gọn ở dưới. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../app/t/[slug]/admin/courts/page.tsx", import.meta.url), "utf8");

test("Bảng Điều phối sân dùng Card + table-fixed + colgroup để các cột sân bằng nhau", () => {
  assert.match(src, /<Card className="overflow-hidden">/);
  assert.match(src, /className="w-full table-fixed border-separate border-spacing-0 text-sm"/);
  assert.match(src, /<colgroup>\s*<col className="w-24 sm:w-28" \/>\s*\{courts\.map\(\(c\) => <col key=\{c\.court\} \/>\)\}\s*<\/colgroup>/);
});

test("Ô điều phối sân dùng CompactCell hiển thị mã trên, tên cặp đấu sans + vs giữa, và badge trạng thái dưới", () => {
  assert.match(src, /const pairNames = \(m: Match\) => `\$\{shortTeamName\(m\.a\)\} vs \$\{shortTeamName\(m\.b\)\}`;/);
  assert.doesNotMatch(src, /\bfont-mono\b/);
  assert.match(src, /function CompactCell\(/);
  assert.match(src, /TONE\[tone\]\.badge/);
  assert.match(src, /<CompactCell m=\{first\} tone=\{st\.tone\} statusLabel=\{st\.label\} extra=\{here\.length - 1\} \/>/);
  assert.match(src, /<CompactCell m=\{m\} tone=\{tone\} statusLabel=\{statusLabel\} \/>/);
});
