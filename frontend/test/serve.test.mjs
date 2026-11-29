import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const load = createRequire(import.meta.url);
Module._extensions[".ts"] = (mod, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  mod._compile(outputText, filename);
};
const { intervalAt, isDecidingGame, reminderAfterPoint } = load("../app/lib/serve.ts");

test("trận 1 set 25 điểm chạm 31: nhắc nghỉ và đổi sân ở mốc 13 điểm", () => {
  const rules = { pointsToWin: 25, maxPoints: 31, gamesToWin: 1 };
  assert.equal(intervalAt(25), 13);
  assert.equal(isDecidingGame(0, 1), true);
  const r = reminderAfterPoint([[12, 10]], [[13, 10]], rules);
  assert.ok(r);
  assert.equal(r.kind, "interval");
  assert.equal(r.seconds, 60);
  assert.equal(r.changeEnds, true);
  assert.match(r.title, /13 điểm.*đổi sân/);
});

test("trận 3 set 15 điểm: game 1 không đổi sân tại 8, game 3 (quyết định) đổi sân tại 8", () => {
  const rules = { pointsToWin: 15, maxPoints: 15, gamesToWin: 2 };
  const g1 = reminderAfterPoint([[7, 6]], [[8, 6]], rules);
  assert.equal(g1?.changeEnds, false);
  const g3 = reminderAfterPoint([[15, 10], [10, 15], [7, 5]], [[15, 10], [10, 15], [8, 5]], rules);
  assert.equal(g3?.changeEnds, true);
});
