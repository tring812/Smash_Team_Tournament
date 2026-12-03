/** usePoll giãn chu kỳ khi lỗi liên tiếp (mất SSE + mất mạng không dội request mỗi 10 s). */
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
const { backoffFactor } = load("../app/lib/usePoll.ts");

test("backoffFactor: 0 lỗi ×1, 1 lỗi ×2, từ 2 lỗi ×4 (10 s → 20 s → 40 s)", () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(backoffFactor), [1, 2, 4, 4, 4]);
});
