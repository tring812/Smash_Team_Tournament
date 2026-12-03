/** Giao diện tối Atlas: nút / link không dùng nền đen (gần trùng nền trang, gần như vô hình). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("không còn <button> / <Link> / <a> nền bg-black", () => {
  const root = fileURLToPath(new URL("../app", import.meta.url));
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  const bad = walk(root).filter((f) => f.endsWith(".tsx") && /<(button|Link|a)\b[^>]*\bbg-black(?![/\w-])/s.test(readFileSync(f, "utf8")));
  assert.deepEqual(bad, []);
});

test("bàn điểm: người đang giao hiện bằng viền màu nhấn, không còn nền slate-300 sáng hơn nút chọn được", () => {
  const src = readFileSync(new URL("../app/ref/[matchId]/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /disabled:bg-slate-300/);
  assert.match(src, /disabled:border-primary disabled:bg-transparent disabled:text-primary/);
});
