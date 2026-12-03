/** Ghi chú "đang chấm / phụ trách sân N" ở trang Trận đấu & trọng tài, tính từ danh sách trận. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import ts from "typescript";

const load = createRequire(import.meta.url);
for (const ext of [".ts", ".tsx"]) {
  Module._extensions[ext] = (mod, filename) => {
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } });
    mod._compile(outputText, filename);
  };
}
const { matchListNotes, matchRefValue, followsCourtRef } = load("../app/t/[slug]/admin/RefereeOptions.tsx");
const A = { id: "a", name: "A" }, B = { id: "b", name: "B" }, C = { id: "c", name: "C" };
const m = (id, court, patch = {}) => ({ id, court, status: "scheduled", calledAt: null, referee: null, courtReferee: null, noReferee: false, ...patch });

test("người chấm trận đang ở sân khác = đang chấm; trọng tài sân khác = phụ trách; trận đang chọn không tính", () => {
  const list = [
    m("x", 1, { status: "live", courtReferee: A }),
    m("y", 2, { calledAt: "2026-12-03T08:00:00Z", referee: B, courtReferee: C }),
    m("z", 3, { status: "live", courtReferee: C, noReferee: true }),
  ];
  const notes = matchListNotes(list, m("me", 4));
  assert.deepEqual(notes.get("a"), { label: "đang chấm sân 1", scoring: true });
  assert.deepEqual(notes.get("b"), { label: "đang chấm sân 2", scoring: true });
  assert.equal(notes.get("c")?.scoring, false, "C chỉ phụ trách sân (trận sân 3 chọn Chưa có trọng tài)");
  assert.equal(matchListNotes(list, list[0]).has("a"), false, "người chấm chính trận này không tính là bận");
});

test("trọng tài trận: người chốt lúc gọi trùng trọng tài sân vẫn tính là theo sân", () => {
  const ref = (id) => ({ id, name: id });
  assert.equal(followsCourtRef({ referee: null, noReferee: false }, "c"), true);
  assert.equal(followsCourtRef({ referee: ref("c"), noReferee: false }, "c"), true);
  assert.equal(followsCourtRef({ referee: ref("x"), noReferee: false }, "c"), false);
  assert.equal(matchRefValue({ referee: ref("c"), noReferee: false }, "c"), "");
  assert.equal(matchRefValue({ referee: ref("x"), noReferee: false }, "c"), "x");
  assert.equal(matchRefValue({ referee: null, noReferee: true }, "c"), "none");
  assert.equal(matchRefValue({ referee: ref("x"), noReferee: false }, null), "x");
});
