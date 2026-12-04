/** Logo nhà tài trợ: thu nhỏ vừa khung 320×128, giữ tỉ lệ, không phóng to; giới hạn khớp máy chủ. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const load = createRequire(import.meta.url);
Module._extensions[".ts"] = (mod, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  mod._compile(outputText, filename);
};
const { fitBox, fillSponsors, MAX_LOGO_CHARS } = load("../app/lib/sponsorLogo.ts");

test("fitBox giữ tỉ lệ trong khung 480×192, không phóng to ảnh raster nhỏ, phóng vừa khung ảnh vector", () => {
  assert.deepEqual(fitBox(1600, 400), { width: 480, height: 120 });
  assert.deepEqual(fitBox(500, 500), { width: 192, height: 192 });
  assert.deepEqual(fitBox(100, 40), { width: 100, height: 40 });
  assert.deepEqual(fitBox(5000, 1), { width: 480, height: 1 });
  assert.deepEqual(fitBox(100, 40, 480, 192, true), { width: 480, height: 192 });
  assert.deepEqual(fitBox(50, 50, 480, 192, true), { width: 192, height: 192 });
});

test("giới hạn logo khớp schema máy chủ", () => {
  const schemas = fs.readFileSync(new URL("../../backend/src/schemas.js", import.meta.url), "utf8");
  assert.ok(schemas.includes(`logo: z.string().max(${MAX_LOGO_CHARS}, `));
});

test("fillSponsors lặp đủ 8 logo cho dải chạy, giữ thứ tự; danh sách rỗng thì rỗng", () => {
  assert.deepEqual(fillSponsors([]), []);
  assert.deepEqual(fillSponsors(["a", "b", "c"]), ["a", "b", "c", "a", "b", "c", "a", "b", "c"]);
  assert.equal(fillSponsors(Array.from({ length: 10 }, (_, i) => i)).length, 10);
});

test("dải logo dừng hẳn khi người xem bật giảm chuyển động", () => {
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.sponsor-marquee \{ animation: none; \} \}/);
});
