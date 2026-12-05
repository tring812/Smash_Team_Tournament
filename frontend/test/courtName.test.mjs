/** Số hiệu sân: tên BTC đặt, trống thì số sân; trận lấy theo sân đang ở. */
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
const { courtName, matchCourt } = load("../app/lib/match.ts");

test("courtName dùng số hiệu BTC đặt, trống / thiếu thì số sân, không có sân thì ?", () => {
  assert.equal(courtName(["5", "", " VIP "], 1), "5");
  assert.equal(courtName(["5", "", " VIP "], 2), "2");
  assert.equal(courtName(["5", "", " VIP "], 3), "VIP");
  assert.equal(courtName(["5"], 4), "4");
  assert.equal(courtName(undefined, 2), "2");
  assert.equal(courtName(["5"], null), "?");
  assert.equal(matchCourt({ court: 1, courtLabels: ["7"] }), "7");
});

test("courtShort: S + số, số hiệu chữ giữ nguyên", async () => {
  const { courtShort } = load("../app/lib/match.ts");
  assert.equal(courtShort("5"), "S5");
  assert.equal(courtShort("VIP"), "VIP");
});
