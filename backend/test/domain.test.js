'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { BWF_RULES, gameState, evaluateMatch } = require('../src/domain/scoring');
const { snakeDraw, roundRobin, groupName } = require('../src/domain/draw');
const { computeStandings } = require('../src/domain/standings');
const { seedOrder, seedsFromGroups, selectGroupSeeds, buildBracket, roundLabel } = require('../src/domain/bracket');

describe('scoring.gameState (BWF 21/30)', () => {
  const ok = [
    [[21, 0], 'a'], [[21, 19], 'a'], [[19, 21], 'b'], [[22, 20], 'a'], [[28, 30], 'b'],
    [[30, 29], 'a'], [[29, 30], 'b'],
  ];
  for (const [g, want] of ok) {
    test(`accepts finished game ${g.join('-')} as winner ${want}`, () => assert.equal(gameState(g, BWF_RULES), want));
  }
  const live = [[0, 0], [20, 19], [21, 20], [29, 29], [20, 20]];
  for (const g of live) {
    test(`treats ${g.join('-')} as in progress (deuce/unfinished)`, () => assert.equal(gameState(g, BWF_RULES), 'in_progress'));
  }
  const bad = [[25, 15], [31, 29], [30, 30], [23, 20], [-1, 5], [21.5, 3], [30, 27]];
  for (const g of bad) {
    test(`rejects impossible score ${g.join('-')}`, () => assert.equal(gameState(g, BWF_RULES), 'invalid'));
  }
  test('rally to 15 capped at 21 ends 21-20 at the cap', () => {
    assert.equal(gameState([21, 20], { pointsToWin: 15, maxPoints: 21, gamesToWin: 2 }), 'a');
    assert.equal(gameState([16, 14], { pointsToWin: 15, maxPoints: 21, gamesToWin: 2 }), 'a');
  });
  test('no-deuce format (max == target) ends at target regardless of margin', () => {
    assert.equal(gameState([11, 10], { pointsToWin: 11, maxPoints: 11, gamesToWin: 1 }), 'a');
  });
});

describe('scoring.evaluateMatch', () => {
  test('two straight games complete the match for the winner', () => {
    const r = evaluateMatch([[21, 15], [21, 18]], BWF_RULES);
    assert.equal(r.valid, true);
    assert.equal(r.winner, 'a');
    assert.equal(r.complete, true);
    assert.deepEqual([r.pointsA, r.pointsB], [42, 33]);
  });
  test('rubber game decides a 1-1 match', () => {
    const r = evaluateMatch([[21, 15], [18, 21], [19, 21]], BWF_RULES);
    assert.equal(r.winner, 'b');
  });
  test('an in-progress last game leaves the match incomplete', () => {
    const r = evaluateMatch([[21, 15], [10, 8]], BWF_RULES);
    assert.equal(r.valid, true);
    assert.equal(r.complete, false);
  });
  test('rejects a game played after the match was already decided', () => {
    const r = evaluateMatch([[21, 15], [21, 15], [21, 3]], BWF_RULES);
    assert.equal(r.valid, false);
  });
  test('rejects an unfinished game followed by another game', () => {
    assert.equal(evaluateMatch([[15, 10], [21, 5]], BWF_RULES).valid, false);
  });
  test('rejects malformed game tuples', () => {
    // @ts-expect-error intentional bad input
    assert.equal(evaluateMatch([[21]], BWF_RULES).valid, false);
  });
});

describe('draw', () => {
  test('group names continue past Z as AA', () => {
    assert.equal(groupName(0), 'A');
    assert.equal(groupName(25), 'Z');
    assert.equal(groupName(26), 'AA');
  });
  test('snake draw spreads the strongest entries one per group', () => {
    const entries = Array.from({ length: 8 }, (_, i) => ({ id: `e${i + 1}`, rating: 2000 - i * 10 }));
    const g = snakeDraw(entries, 2);
    assert.deepEqual(g[0].entryIds, ['e1', 'e4', 'e5', 'e8']);
    assert.deepEqual(g[1].entryIds, ['e2', 'e3', 'e6', 'e7']);
  });
  test('manual seed outranks rating in the draw', () => {
    const g = snakeDraw([{ id: 'x', rating: 1, seed: 1 }, { id: 'y', rating: 9999 }, { id: 'z', rating: 5 }, { id: 'w', rating: 4 }], 2);
    assert.equal(g[0].entryIds[0], 'x');
  });
  test('refuses a draw that would leave a group with fewer than 2 entries', () => {
    assert.throws(() => snakeDraw([{ id: 'a', rating: 1 }, { id: 'b', rating: 1 }, { id: 'c', rating: 1 }], 2), RangeError);
  });
  for (const n of [2, 3, 4, 5, 6, 7]) {
    test(`round robin of ${n} plays every pair exactly once, never twice in a round`, () => {
      const ids = Array.from({ length: n }, (_, i) => `t${i}`);
      const p = roundRobin(ids);
      assert.equal(p.length, (n * (n - 1)) / 2);
      const pairs = new Set(p.map((x) => [x.a, x.b].sort().join('|')));
      assert.equal(pairs.size, p.length);
      const perRound = new Map();
      for (const x of p) {
        const s = perRound.get(x.round) ?? new Set();
        assert.ok(!s.has(x.a) && !s.has(x.b), 'entry plays twice in one round');
        s.add(x.a); s.add(x.b);
        perRound.set(x.round, s);
      }
    });
  }
});

describe('standings', () => {
  const m = (a, b, winner, games) => ({ a, b, winner, games });
  test('ranks primarily by matches won', () => {
    const rows = computeStandings(['A', 'B', 'C'], [
      m('A', 'B', 'a', [[21, 10], [21, 10]]), m('A', 'C', 'a', [[21, 10], [21, 10]]), m('B', 'C', 'a', [[21, 19], [21, 19]]),
    ]);
    assert.deepEqual(rows.map((r) => r.entryId), ['A', 'B', 'C']);
    assert.equal(rows[0].won, 2);
  });
  test('two-way tie is broken by head-to-head, not by point difference', () => {
    // B thua A nhưng hiệu số điểm của B tốt hơn; A thắng đối đầu nên A trên.
    const rows = computeStandings(['A', 'B', 'C', 'D'], [
      m('A', 'B', 'a', [[21, 19], [21, 19]]),
      m('C', 'A', 'a', [[21, 0], [21, 0]]),
      m('B', 'C', 'a', [[21, 0], [21, 0]]),
      m('A', 'D', 'a', [[21, 19], [21, 19]]),
      m('B', 'D', 'a', [[21, 0], [21, 0]]),
      m('D', 'C', 'a', [[21, 19], [21, 19]]),
    ], { A: 1000, B: 2000 }); // rating cao hơn của B không được thắng đối đầu
    const ids = rows.map((r) => r.entryId);
    assert.ok(ids.indexOf('A') < ids.indexOf('B'));
  });
  test('three-way circular tie is broken by point difference among the tied', () => {
    // B có hiệu số game thấp hơn (-1 vs +1) nhưng hiệu số điểm cao nhất (+19) → xếp trên theo Thắng → Đối đầu → Hiệu số → Số điểm thắng.
    const rows = computeStandings(['A', 'B', 'C'], [
      m('A', 'B', 'a', [[21, 19], [10, 21], [21, 19]]), // A +1 game, -7 điểm
      m('B', 'C', 'a', [[21, 5], [21, 5]]),              // B +2 game, +32 điểm (tổng +25)
      m('C', 'A', 'a', [[21, 10], [21, 10]]),            // C +2 game, +22 điểm (tổng -10)
    ]);
    assert.equal(rows[0].entryId, 'B');
    assert.equal(rows[0].pointDiff, 39);
  });
  test('three-way tie with equal game and point difference is broken by total pointsFor', () => {
    // 1 set 25 điểm: A, B, C đều thắng 1 thua 1, hiệu số game = 0, hiệu số điểm = 0; A tổng điểm thắng cao nhất (54 > 52 > 50).
    const rows = computeStandings(['A', 'B', 'C'], [
      m('A', 'B', 'a', [[29, 27]]), // A +2, B -2
      m('B', 'C', 'a', [[25, 23]]), // B +2 (0), C -2
      m('C', 'A', 'a', [[27, 25]]), // C +2 (0), A -2 (0) => A: 54, B: 52, C: 50
    ]);
    assert.deepEqual(rows.map((r) => r.entryId), ['A', 'B', 'C']);
    assert.deepEqual(rows.map((r) => r.pointsFor), [54, 52, 50]);
  });
  test('walkover counts as N-0 win regardless of partial games', () => {
    const rows = computeStandings(['A', 'B'], [
      { a: 'A', b: 'B', winner: 'b', games: [[19, 10]], walkover: true, walkoverPoints: 15 },
    ]);
    assert.equal(rows[0].entryId, 'B');
    assert.equal(rows[0].gamesFor, 1);
    assert.equal(rows[0].gamesAgainst, 0);
    assert.equal(rows[0].pointsFor, 15);
    assert.equal(rows[0].pointsAgainst, 0);
    assert.equal(rows[1].gamesFor, 0);
    assert.equal(rows[1].gamesAgainst, 1);
    assert.equal(rows[1].pointsFor, 0);
    assert.equal(rows[1].pointsAgainst, 15);
  });
  test('entries with no matches yet are ordered by rating', () => {
    const rows = computeStandings(['A', 'B'], [], { A: 900, B: 1500 });
    assert.equal(rows[0].entryId, 'B');
  });
});

describe('bracket', () => {
  test('standard seed order keeps seeds 1 and 2 apart until the final', () => {
    assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  });
  test('two groups: A1 meets B2 and B1 meets A2 in the first round', () => {
    const seeds = seedsFromGroups([['A1', 'A2'], ['B1', 'B2']], 2);
    const r1 = buildBracket(seeds).filter((x) => x.round === 1);
    assert.deepEqual(r1.map((x) => [x.a, x.b]), [['A1', 'B2'], ['B1', 'A2']]);
  });
  test('four groups: no first-round rematch and group-mates sit in opposite halves', () => {
    const groups = ['A', 'B', 'C', 'D'].map((g) => [`${g}1`, `${g}2`]);
    const r1 = buildBracket(seedsFromGroups(groups, 2)).filter((x) => x.round === 1);
    for (const x of r1) assert.notEqual(x.a?.[0], x.b?.[0]);
    const top = r1.slice(0, 2).flatMap((x) => [x.a, x.b]);
    for (const g of ['A', 'B', 'C', 'D']) {
      assert.notEqual(top.includes(`${g}1`), top.includes(`${g}2`), `group ${g} both in same half`);
    }
  });
  test('odd group counts with byes (3 and 5 groups): no first-round rematch and group-mates sit in opposite halves', () => {
    for (const names of [['A', 'B', 'C'], ['A', 'B', 'C', 'D', 'E']]) {
      const groups = names.map((g) => [`${g}1`, `${g}2`]);
      const r1 = buildBracket(seedsFromGroups(groups, 2)).filter((x) => x.round === 1);
      for (const x of r1) {
        if (x.a && x.b) assert.notEqual(x.a[0], x.b[0]);
      }
      const top = r1.slice(0, r1.length / 2).flatMap((x) => [x.a, x.b]);
      for (const g of names) {
        assert.notEqual(top.includes(`${g}1`), top.includes(`${g}2`), `${names.length} groups: ${g}1 and ${g}2 in same half`);
      }
    }
  });
  test('non power-of-two field gives byes to the top seeds', () => {
    const b = buildBracket(['s1', 's2', 's3', 's4', 's5', 's6']);
    const byes = b.filter((x) => x.bye);
    assert.equal(byes.length, 2);
    assert.deepEqual(byes.map((x) => x.a).sort(), ['s1', 's2']);
  });
  test('each match links to the correct slot of the next round; final links nowhere', () => {
    const b = buildBracket(['1', '2', '3', '4']);
    assert.deepEqual(b[0].next, { round: 2, position: 0, slot: 'a' });
    assert.deepEqual(b[1].next, { round: 2, position: 0, slot: 'b' });
    assert.equal(b[2].next, null);
  });
  test('round labels use Vietnamese names', () => {
    assert.equal(roundLabel(3, 3), 'Chung kết');
    assert.equal(roundLabel(2, 3), 'Bán kết');
    assert.equal(roundLabel(1, 4), 'Vòng 1/8');
  });
  test('round 1 with byes is a play-in round ("Trận phụ"); later rounds keep their names', () => {
    assert.equal(roundLabel(1, 3, true), 'Trận phụ');
    assert.equal(roundLabel(2, 3, true), 'Bán kết');
    assert.equal(roundLabel(3, 3, true), 'Chung kết');
    assert.equal(roundLabel(1, 1, true), 'Chung kết', 'chỉ có chung kết thì không có trận phụ');
    assert.equal(roundLabel(1, 3), 'Tứ kết');
  });
  test('selectGroupSeeds picks best runner-up for 3 groups x 1 qualifier with thirdPlace and avoids same-group semi', () => {
    const groups = [
      {
        standings: [
          { entryId: 'A1', rank: 1, played: 2, won: 2, gamesFor: 4, gamesAgainst: 0, pointsFor: 84, pointDiff: 40 },
          { entryId: 'A2', rank: 2, played: 2, won: 1, gamesFor: 3, gamesAgainst: 2, pointsFor: 90, pointDiff: 10 },
          { entryId: 'A3', rank: 3, played: 2, won: 0, gamesFor: 0, gamesAgainst: 4, pointsFor: 40, pointDiff: -44 },
        ],
      },
      {
        standings: [
          { entryId: 'B1', rank: 1, played: 1, won: 1, gamesFor: 2, gamesAgainst: 0, pointsFor: 42, pointDiff: 12 },
          { entryId: 'B2', rank: 2, played: 1, won: 0, gamesFor: 0, gamesAgainst: 2, pointsFor: 30, pointDiff: -12 },
        ],
      },
      {
        standings: [{ entryId: 'C1', rank: 1, played: 0, won: 0, gamesFor: 0, gamesAgainst: 0, pointsFor: 0, pointDiff: 0 }],
      },
    ];
    assert.deepEqual(selectGroupSeeds(groups, { advancePerGroup: 1, thirdPlace: false }), ['A1', 'B1', 'C1']);
    const withWildcard = selectGroupSeeds(groups, { advancePerGroup: 1, thirdPlace: true });
    assert.deepEqual(withWildcard, ['B1', 'A1', 'C1', 'A2']);
    assert.notEqual(withWildcard[0], 'A1', 'nhất bảng A không gặp lại nhì bảng A ngay bán kết');
    // Một bảng duy nhất (advance=3) không tự thêm đội thứ 4.
    const single = [{ standings: groups[0].standings.concat([{ entryId: 'A4', rank: 4, played: 2, won: 0, gamesFor: 0, gamesAgainst: 4, pointsFor: 20, pointDiff: -60 }]) }];
    assert.deepEqual(selectGroupSeeds(single, { advancePerGroup: 3, thirdPlace: true }), ['A1', 'A2', 'A3']);
  });
});
