/** Luật tính điểm / giao cầu có 2 bản (máy chủ JS và Bàn điểm TS): chạy cùng bộ ca trên cả hai, kết quả phải giống hệt. */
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
const beScore = load("../../backend/src/domain/scoring.js");
const beRally = load("../../backend/src/domain/rally.js");
const feScore = load("../app/lib/scoring.ts");
const feRally = load("../app/lib/rally.ts");
const feServe = load("../app/lib/serve.ts");

const RULES = [
  { pointsToWin: 21, maxPoints: 30, gamesToWin: 2 },
  { pointsToWin: 15, maxPoints: 15, gamesToWin: 1 },
  { pointsToWin: 11, maxPoints: 15, gamesToWin: 3 },
  { pointsToWin: 31, maxPoints: 31, gamesToWin: 2 },
];

test("gameState giống nhau trên mọi tỉ số 0..max+1 (và số âm / lẻ)", () => {
  for (const r of RULES) {
    for (let a = -1; a <= r.maxPoints + 1; a += 1) {
      for (let b = -1; b <= r.maxPoints + 1; b += 1) assert.equal(feScore.gameState([a, b], r), beScore.gameState([a, b], r), `${a}-${b} ${JSON.stringify(r)}`);
    }
    assert.equal(feScore.gameState([1.5, 0], r), beScore.gameState([1.5, 0], r));
  }
});

test("người thắng trận / quãng nghỉ / game quyết định giống nhau", () => {
  for (const r of RULES) {
    assert.equal(feRally.intervalAt(r.pointsToWin), beRally.intervalAt(r.pointsToWin));
    assert.equal(feServe.intervalAt(r.pointsToWin), beRally.intervalAt(r.pointsToWin));
    for (let i = 0; i < 5; i += 1) {
      assert.equal(feRally.isDecidingGame(i, r.gamesToWin), beRally.isDecidingGame(i, r.gamesToWin));
      assert.equal(feServe.isDecidingGame(i, r.gamesToWin), beRally.isDecidingGame(i, r.gamesToWin));
    }
  }
  const r = RULES[0];
  for (const games of [[], [[21, 10]], [[21, 10], [10, 21]], [[21, 10], [22, 20]], [[30, 29], [5, 3]]]) {
    const be = beScore.evaluateMatch(games, r);
    const fe = feScore.matchProgress(games, r);
    assert.deepEqual([fe.gamesA, fe.gamesB, fe.winner], [be.gamesA, be.gamesB, be.winner], JSON.stringify(games));
  }
});

/** Bộ sinh số giả ngẫu nhiên có hạt giống — ca lỗi luôn tái lập được. */
const prng = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

/** Áp một sự kiện; trả trạng thái hoặc "lỗi" (thông điệp có thể khác nhau, chỉ cần cùng từ chối). */
const step = (rally, st, ev, r, doubles) => {
  try {
    return rally.applyEvent(st, ev, r, doubles);
  } catch (e) {
    if (!(e instanceof rally.RallyError)) throw e;
    return "lỗi";
  }
};

test("máy trạng thái pha cầu (giao / nhận / ô đứng / biên bản) giống nhau trên 400 trận ngẫu nhiên", () => {
  const slots = ["a1", "a2", "b1", "b2"];
  for (let seed = 1; seed <= 400; seed += 1) {
    const rand = prng(seed);
    const r = RULES[seed % RULES.length];
    const doubles = seed % 2 === 0;
    let be = beRally.emptyState();
    let fe = feRally.emptyState();
    for (let seq = 1; seq <= 160 && !be.matchOver; seq += 1) {
      const x = rand();
      const pick = () => slots[Math.floor(rand() * 4)];
      const ev = !be.active || x < 0.02 ? { seq, type: "start", server: pick(), receiver: pick() }
        : x < 0.05 ? { seq, type: "fix_server", server: pick() }
        : x < 0.06 ? { seq, type: "override", games: be.games.map((g) => [g[0], Math.min(g[1] + 1, r.maxPoints)]) }
        : { seq, type: "point", side: rand() < 0.5 ? "a" : "b" };
      const nb = step(beRally, be, ev, r, doubles);
      const nf = step(feRally, fe, ev, r, doubles);
      assert.deepEqual(nf, nb, `seed ${seed} seq ${seq} ${JSON.stringify(ev)}`);
      if (nb !== "lỗi") [be, fe] = [nb, nf];
    }
  }
});
