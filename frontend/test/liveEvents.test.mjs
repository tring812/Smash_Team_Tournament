/** Sự kiện SSE: "chỉ tỉ số" được nhận ra để bảng điều phối sân vá tỉ số thay vì tải lại cả bảng. */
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
const { matchEventOf } = load("../app/lib/useLive.ts");

test("matchEventOf: score chỉ true khi máy chủ gửi score: true", () => {
  assert.deepEqual(matchEventOf(JSON.stringify({ kind: "match", matchIds: ["m1"], score: true })), { ids: ["m1"], categoryIds: [], score: true });
  assert.equal(matchEventOf(JSON.stringify({ kind: "match", matchIds: ["m1"] })).score, false);
  assert.equal(matchEventOf(JSON.stringify({ kind: "structure" })), null);
  assert.equal(matchEventOf("1712345678"), null);
});
