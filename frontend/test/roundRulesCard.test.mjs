/** Thẻ Luật điểm theo vòng: tách rõ chế độ chung "Loại trực tiếp" và "Tuỳ chỉnh từng vòng", không chồng chéo và kiểm tra nhập liệu tuỳ chỉnh. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../app/t/[slug]/admin/categories/RoundRulesCard.tsx", import.meta.url), "utf8");

test("RoundRulesCard chỉ hiển thị Tứ kết/Bán kết/Chung kết khi bật Tuỳ chỉnh từng vòng, không chồng chéo với Loại trực tiếp chung", () => {
  assert.match(src, /const \[perRound, setPerRound\] = useState<boolean>\(hasSavedPerRound\);/);
  assert.match(src, /if \(perRound\) \{\s*list\.push\(\.\.\.koRoundRows\);\s*\} else \{\s*list\.push\(\{ scope: "ko:\*"/);
  assert.doesNotMatch(src, /Theo dòng Loại trực tiếp/);
});

test("RoundRulesCard kiểm tra khoá theo luật đã lưu và validate điểm thắng / trần trước khi gửi API", () => {
  assert.match(src, /const rrKo = cat\.round_rules\?\.knockout \?\? \{\};/);
  assert.match(src, /x\.pointsToWin < 5 \|\| x\.pointsToWin > 50/);
  assert.match(src, /x\.maxPoints < x\.pointsToWin \|\| x\.maxPoints > 60/);
  assert.match(src, /cat\.format !== "knockout"/);
});

test("Trigger vòng bảng hỗ trợ bảng 1 đội (0 trận) ở ManualGroups và CategoriesPage", () => {
  const catPage = readFileSync(new URL("../app/t/[slug]/admin/categories/page.tsx", import.meta.url), "utf8");
  const manualGroups = readFileSync(new URL("../app/t/[slug]/admin/categories/ManualGroups.tsx", import.meta.url), "utf8");
  assert.match(catPage, /const groupsDone = matches\.data !== undefined && groupMatches\.every/);
  assert.doesNotMatch(manualGroups, /mới có 1 đội \(cần ≥ 2\)/);
});
