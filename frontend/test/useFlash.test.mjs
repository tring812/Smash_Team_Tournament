/** Thông báo kết quả thao tác phải tự tắt, hẹn giờ lại khi có thông báo mới và dọn khi unmount. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/useFlash.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function harness() {
  let timerId = 0;
  const timers = new Map();
  const state = { cells: [], effects: [], index: 0 };
  const changed = (before, after) => !before || before.length !== after.length || before.some((v, i) => !Object.is(v, after[i]));
  const cell = (init) => state.cells[state.index++] ??= init();
  const react = {
    useState(initial) {
      const s = cell(() => ({ value: initial }));
      return [s.value, (next) => { s.value = typeof next === "function" ? next(s.value) : next; }];
    },
    useCallback(fn, deps) {
      const s = cell(() => ({}));
      if (changed(s.deps, deps)) { s.value = fn; s.deps = deps; }
      return s.value;
    },
    useEffect(fn, deps) {
      const s = cell(() => ({}));
      if (changed(s.deps, deps)) {
        s.deps = deps;
        state.effects.push(() => { s.cleanup?.(); s.cleanup = fn(); });
      }
    },
  };
  const mod = { exports: {} };
  vm.runInNewContext(source, {
    exports: mod.exports, module: mod,
    require: (name) => { assert.equal(name, "react"); return react; },
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
  });
  const render = () => {
    state.index = 0;
    state.effects = [];
    const out = mod.exports.useFlash();
    state.effects.forEach((e) => e());
    return out;
  };
  const fire = () => { const [[id, t]] = timers; timers.delete(id); t.fn(); };
  const dispose = () => state.cells.forEach((s) => s.cleanup?.());
  return { FLASH_MS: mod.exports.FLASH_MS, timers, render, fire, dispose };
}

test("thông báo thành công tự tắt sau FLASH_MS.ok", () => {
  const h = harness();
  h.render()[1]({ kind: "ok", text: "Đã lưu" });
  assert.equal(h.render()[0].text, "Đã lưu");
  assert.equal(h.timers.size, 1);
  assert.equal([...h.timers.values()][0].ms, h.FLASH_MS.ok);
  h.fire();
  assert.equal(h.render()[0], null);
  assert.equal(h.timers.size, 0);
});

test("lỗi được giữ lâu hơn thông báo thành công", () => {
  const h = harness();
  h.render()[1]({ kind: "error", text: "Hỏng" });
  h.render();
  assert.equal([...h.timers.values()][0].ms, h.FLASH_MS.error);
  assert.ok(h.FLASH_MS.error > h.FLASH_MS.ok);
});

test("thông báo mới huỷ hẹn giờ cũ và đếm lại từ đầu", () => {
  const h = harness();
  h.render()[1]({ kind: "ok", text: "Lần 1" });
  h.render()[1]({ kind: "ok", text: "Lần 1" });
  h.render();
  assert.equal(h.timers.size, 1, "chỉ còn một hẹn giờ");
});

test("đóng tay và unmount đều dọn hẹn giờ", () => {
  const h = harness();
  h.render()[1]({ kind: "ok", text: "A" });
  h.render()[2]();
  assert.equal(h.render()[0], null);
  assert.equal(h.timers.size, 0);
  h.render()[1]({ kind: "ok", text: "B" });
  h.render();
  h.dispose();
  assert.equal(h.timers.size, 0);
});
