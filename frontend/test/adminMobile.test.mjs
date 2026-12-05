/** Quản trị trên điện thoại: lưới giờ × sân chọn được một sân, vùng chạm ≥ 44px. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const load = createRequire(import.meta.url);
Module._extensions[".tsx"] = (mod, filename) => {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } });
  mod._compile(outputText, filename);
};
// CourtFocus.tsx import lib/match.ts (tên sân theo số hiệu).
Module._extensions[".ts"] = Module._extensions[".tsx"];
const { focusCourts } = load("../app/t/[slug]/admin/CourtFocus.tsx");
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("focusCourts: null = tất cả; sân đã chọn → chỉ sân đó; sân không còn → tất cả", () => {
  const all = [1, 2, 3, 4];
  assert.deepEqual(focusCourts(all, (c) => c, null), all);
  assert.deepEqual(focusCourts(all, (c) => c, 3), [3]);
  assert.deepEqual(focusCourts(all, (c) => c, 9), all);
});

test("Điều phối sân và Xếp lịch sân có dải chọn sân cho điện thoại", () => {
  for (const f of ["../app/t/[slug]/admin/courts/page.tsx", "../app/t/[slug]/admin/schedule/ScheduleGrid.tsx"]) {
    assert.match(read(f), /<CourtFocusBar /, f);
  }
});

test("không còn vùng chạm min-h-8 / 9 / 10 (dưới 44px)", () => {
  const root = fileURLToPath(new URL("../app", import.meta.url));
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  const bad = walk(root).filter((f) => f.endsWith(".tsx") && /\bmin-h-(8|9|10)\b/.test(readFileSync(f, "utf8")));
  assert.deepEqual(bad, []);
});
