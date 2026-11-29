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
const { currentTournamentLookup, desktopNavHighlight, tournamentLookupHref } = load("../app/lib/desktopNav.ts");
const { postLoginTarget } = load("../app/lib/tournamentOrder.ts");

test("nền bám mục hiện tại hoặc mục đang rê chuột trên cùng trang", () => {
  assert.equal(desktopNavHighlight("/t/demo/groups", "standings", null, null), "standings");
  assert.equal(desktopNavHighlight("/t/demo/groups", "standings", null, { pathname: "/t/demo/groups", item: "schedule" }), "schedule");
  assert.equal(desktopNavHighlight("/login", null, null, { pathname: "/t/demo/groups", item: "schedule" }), null);
});

test("nền ưu tiên đúng bộ chọn giải đang mở, kể cả khi rê vào nút còn lại", () => {
  assert.equal(desktopNavHighlight("/", null, "standings", { pathname: "/", item: "schedule" }), "standings");
  assert.equal(desktopNavHighlight("/", null, "schedule", { pathname: "/", item: "standings" }), "schedule");
});

test("hai nút tra cứu chuyển đến hai trang khác nhau của cùng giải", () => {
  assert.equal(tournamentLookupHref("smash-open", "schedule"), "/t/smash-open");
  assert.equal(tournamentLookupHref("smash-open", "standings"), "/t/smash-open/groups");
});

test("chỉ đánh dấu mục tra cứu tương ứng trên trang lịch và bảng xếp hạng", () => {
  assert.deepEqual(currentTournamentLookup("/t/smash-open"), { slug: "smash-open", item: "schedule" });
  assert.deepEqual(currentTournamentLookup("/t/smash-open/schedule"), { slug: "smash-open", item: "schedule" });
  assert.deepEqual(currentTournamentLookup("/t/smash-open/groups"), { slug: "smash-open", item: "standings" });
  for (const path of ["/", "/ref", "/t/smash-open/bracket", "/t/smash-open/admin"]) {
    assert.equal(currentTournamentLookup(path), null);
  }
});

test("trọng tài đăng nhập xong được đưa thẳng vào /ref trừ khi có next cụ thể", () => {
  const refUser = { id: "u1", full_name: "Trọng tài", role: "user" };
  const adminUser = { id: "a1", full_name: "Admin", role: "admin" };
  const refTournaments = [{ id: "t1", slug: "s", name: "S", venue: "", starts_at: "", status: "ongoing", my_role: "referee", is_referee: true }];
  const orgTournaments = [{ id: "t1", slug: "s", name: "S", venue: "", starts_at: "", status: "ongoing", my_role: "organizer", is_referee: true }];
  assert.equal(postLoginTarget("/", refUser, refTournaments), "/ref");
  assert.equal(postLoginTarget("/t/s/admin", refUser, refTournaments), "/t/s/admin");
  assert.equal(postLoginTarget("/", refUser, orgTournaments), "/");
  assert.equal(postLoginTarget("/", adminUser, refTournaments), "/");
});
