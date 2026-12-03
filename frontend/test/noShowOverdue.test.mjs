/** Nhắc BTC khi VĐV vắng quá 5′ sau báo của trọng tài; trận đã bắt đầu thì thôi nhắc. */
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
const { noShowMinutes, NO_SHOW_WARN_MINUTES } = load("../app/lib/match.ts");

test("noShowMinutes tính từ lúc trọng tài báo, mốc nhắc 5′", () => {
  const at = "2026-12-04T08:00:00Z", t0 = Date.parse(at);
  assert.equal(NO_SHOW_WARN_MINUTES, 5);
  assert.equal(noShowMinutes({ status: "scheduled", noShow: { side: "a", at } }, t0 + 4 * 60_000 + 59_000), 4);
  assert.equal(noShowMinutes({ status: "scheduled", noShow: { side: "both", at } }, t0 + 5 * 60_000), 5);
  assert.equal(noShowMinutes({ status: "scheduled", noShow: { side: "a", at } }, t0 - 30_000), 0);
  assert.equal(noShowMinutes({ status: "live", noShow: { side: "a", at } }, t0 + 9 * 60_000), null);
  assert.equal(noShowMinutes({ status: "scheduled", noShow: null }, t0), null);
});
