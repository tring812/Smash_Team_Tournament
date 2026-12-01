'use strict';
/**
 * Luật điểm theo vòng: vòng bảng 11 điểm 1 game, loại trực tiếp 15 điểm 2/3, chung kết 21 BWF.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

const svc = require('../src/services/tournamentService');
const categorySvc = require('../src/services/categoryService');
const entrySvc = require('../src/services/entryService');
const matchSvc = require('../src/services/matchService');
const { beginMatch } = require('./support/match');
const rr = require('../src/domain/roundRules');

const ADMIN = { id: '00000000-0000-4000-8000-0000000000e1', full_name: 'Admin', role: 'admin' };
const future = (d) => new Date(Date.now() + d * 86_400_000).toISOString();
const R = (p, m, g) => ({ pointsToWin: p, maxPoints: m, gamesToWin: g });

async function rejectsWith(p, status, code, re) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    if (re) assert.match(err.message, re);
    return true;
  });
}

test('effectiveRules: vòng riêng → mọi vòng loại → mặc định nội dung', () => {
  const cat = { points_to_win: 21, max_points: 30, games_to_win: 2, round_rules: { group: R(11, 15, 1), knockout: { '*': R(15, 21, 2), 1: R(21, 30, 3) } } };
  assert.deepEqual(rr.effectiveRules(cat, 'group', 3, null), R(11, 15, 1));
  assert.deepEqual(rr.effectiveRules(cat, 'knockout', 3, 3), R(21, 30, 3), 'vòng 3/3 = chung kết');
  assert.deepEqual(rr.effectiveRules(cat, 'knockout', 2, 3), R(15, 21, 2), 'bán kết dùng "*"');
  assert.deepEqual(rr.effectiveRules({ ...cat, round_rules: {} }, 'knockout', 1, 3), R(21, 30, 2), 'không luật riêng → mặc định');
  assert.deepEqual(rr.effectiveRules(cat, 'knockout', 3, 3, true), R(15, 21, 2), 'tranh hạng Ba không đặt riêng → kế thừa bán kết / "*"');
  const catThird = { ...cat, round_rules: { ...cat.round_rules, knockout: { ...cat.round_rules.knockout, 2: R(21, 30, 2), third: R(15, 15, 2) } } };
  assert.deepEqual(rr.effectiveRules(catThird, 'knockout', 2, 3, false), R(21, 30, 2), 'bán kết 21/30');
  assert.deepEqual(rr.effectiveRules(catThird, 'knockout', 3, 3, true), R(15, 15, 2), 'tranh hạng Ba đặt riêng 15/15');
  assert.throws(() => rr.buildRoundRules([{ stage: 'group', ...R(21, 15, 2) }]), RangeError);
  assert.throws(() => rr.buildRoundRules([{ stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) }, { stage: 'knockout', fromEnd: 1, ...R(15, 21, 2) }]), /một luật/);
  assert.deepEqual(rr.buildRoundRules([]), {});
});

describe('Luật điểm theo vòng (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let t;
  /** @type {any} */ let ms;

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ADMIN.id, ADMIN.full_name, ADMIN.role]);
    t = await svc.createTournament(pool, ADMIN, { slug: 'rr-cup', name: 'RR Cup', startsAt: future(7), courts: 4 });
    ms = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2, advancePerGroup: 2 });
    await entrySvc.addEntries(pool, ADMIN, ms.id, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n) => ({ player1Name: `VĐV ${n}` })));
    await svc.drawGroups(pool, ADMIN, ms.id);
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
  });
  after(async () => { await pool?.end(); });

  const groupMatches = async () => (await matchSvc.listMatches(pool, t.id)).filter((m) => m.stage === 'group');

  test('đặt luật theo vòng; trận vòng bảng dùng 11 điểm 1 game', async () => {
    await categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'group', ...R(11, 15, 1) },
      { stage: 'knockout', fromEnd: null, ...R(15, 21, 2) },
      { stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) },
    ]);
    const [pending] = await groupMatches();
    const m = await beginMatch(pool, ADMIN, ADMIN, pending);
    assert.deepEqual(m.rules, R(11, 15, 1));
    // 11-5 một game là đủ thắng — với luật mặc định 21 điểm 2 game thì không hợp lệ.
    await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: m.version, games: [[11, 5]] });
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).find((e) => e.action === 'rules_update');
    assert.ok(ev);
  });

  test('khoá: không đổi luật vòng bảng khi đã có trận bắt đầu; vẫn đổi được luật loại trực tiếp và luật mặc định', async () => {
    await rejectsWith(categorySvc.setRoundRules(pool, ADMIN, ms.id, [{ stage: 'group', ...R(15, 21, 1) }]), 409, 'RULES_LOCKED', /Vòng bảng/);
    await categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'group', ...R(11, 15, 1) },
      { stage: 'knockout', fromEnd: null, ...R(15, 21, 1) },
      { stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) },
    ]);
    // Mặc định không còn trận đã bắt đầu nào dùng → đổi được.
    await categorySvc.updateCategory(pool, ADMIN, ms.id, { pointsToWin: 15, maxPoints: 21 });
    // Bỏ luật riêng vòng bảng = vòng bảng quay về mặc định (15) ≠ 11 đang dùng → khoá.
    await rejectsWith(categorySvc.setRoundRules(pool, ADMIN, ms.id, []), 409, 'RULES_LOCKED');
    await rejectsWith(categorySvc.setRoundRules(pool, ADMIN, ms.id, [{ stage: 'group', ...R(21, 15, 1) }]), 422);
  });

  test('nhánh: bán kết theo "mọi vòng loại", chung kết theo luật riêng; trận bán kết đã đánh khoá luật bán kết', async () => {
    for (const m of await groupMatches()) {
      if (m.status === 'finished') continue;
      const started = await beginMatch(pool, ADMIN, ADMIN, m);
      await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: started.version, games: [[11, 3]] });
    }
    await svc.generateKnockout(pool, ADMIN, ms.id);
    const ko = (await matchSvc.listMatches(pool, t.id)).filter((m) => m.stage === 'knockout');
    const semi = await beginMatch(pool, ADMIN, ADMIN, ko.find((m) => m.roundLabel === 'Bán kết'));
    const final = ko.find((m) => m.roundLabel === 'Chung kết');
    assert.deepEqual(semi.rules, R(15, 21, 1));
    assert.deepEqual(final.rules, R(21, 30, 2));
    await matchSvc.recordScore(pool, ADMIN, semi.id, { action: 'save', version: semi.version, games: [[3, 1]] });
    await rejectsWith(categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'group', ...R(11, 15, 1) }, { stage: 'knockout', fromEnd: 2, ...R(21, 30, 2) }, { stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) },
    ]), 409, 'RULES_LOCKED', /Bán kết/);
    // Chung kết chưa đánh → đổi được (vd 3 game).
    await categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'group', ...R(11, 15, 1) }, { stage: 'knockout', fromEnd: null, ...R(15, 21, 1) }, { stage: 'knockout', fromEnd: 1, ...R(21, 30, 3) },
    ]);
    assert.deepEqual((await matchSvc.getMatch(pool, final.id)).rules, R(21, 30, 3));
  });
});

describe('Luật riêng Tranh hạng Ba–Tư (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ADMIN.id, ADMIN.full_name, ADMIN.role]);
  });
  after(async () => { await pool?.end(); });

  test('bán kết 21 điểm 2/3, tranh hạng Ba–Tư 15 điểm (tối đa 15) 2/3, khoá độc lập', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'rr-third', name: 'Third Place Rules', startsAt: future(7), courts: 2 });
    const ms = await categorySvc.createCategory(pool, ADMIN, t.id, {
      code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2, advancePerGroup: 2, thirdPlace: true,
      pointsToWin: 25, maxPoints: 31, gamesToWin: 1,
    });
    await entrySvc.addEntries(pool, ADMIN, ms.id, ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => ({ player1Name: `VĐV ${n}` })));
    await svc.drawGroups(pool, ADMIN, ms.id);
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });

    await categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'knockout', fromEnd: 2, ...R(21, 30, 2) },
      { stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) },
      { stage: 'knockout', fromEnd: 'third', ...R(15, 15, 2) },
    ]);

    for (const m of (await matchSvc.listMatches(pool, t.id)).filter((x) => x.stage === 'group')) {
      const s = await beginMatch(pool, ADMIN, ADMIN, m);
      assert.deepEqual(s.rules, R(25, 31, 1));
      await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: s.version, games: [[25, 20]] });
    }
    await svc.generateKnockout(pool, ADMIN, ms.id);
    const br = await matchSvc.getBracket(pool, ms.id);
    const [sf1, sf2] = br.rounds[0].matches;
    assert.deepEqual(sf1.rules, R(21, 30, 2));
    assert.deepEqual(br.thirdPlace.rules, R(15, 15, 2));

    // Hoàn tất 2 bán kết → khoá luật Bán kết nhưng Tranh hạng Ba chưa đánh vẫn sửa được.
    for (const sf of [sf1, sf2]) {
      const s = await beginMatch(pool, ADMIN, ADMIN, sf);
      await matchSvc.recordScore(pool, ADMIN, sf.id, { action: 'finish', version: s.version, games: [[21, 10], [21, 10]] });
    }
    await categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'knockout', fromEnd: 2, ...R(21, 30, 2) },
      { stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) },
      { stage: 'knockout', fromEnd: 'third', ...R(15, 21, 2) },
    ]);
    const tpStarted = await beginMatch(pool, ADMIN, ADMIN, await matchSvc.getMatch(pool, br.thirdPlace.id));
    await matchSvc.recordScore(pool, ADMIN, br.thirdPlace.id, { action: 'save', version: tpStarted.version, games: [[15, 14]] });
    await rejectsWith(categorySvc.setRoundRules(pool, ADMIN, ms.id, [
      { stage: 'knockout', fromEnd: 2, ...R(21, 30, 2) },
      { stage: 'knockout', fromEnd: 1, ...R(21, 30, 2) },
      { stage: 'knockout', fromEnd: 'third', ...R(11, 15, 1) },
    ]), 409, 'RULES_LOCKED', /Tranh hạng Ba–Tư/);
  });

  test('bỏ cuộc vòng bảng tính N–0 theo số điểm thắng của vòng bảng dù đang có tỉ số dở', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'wo-group-pts', name: 'Walkover N-0', startsAt: future(8), courts: 2 });
    const ms = await categorySvc.createCategory(pool, ADMIN, t.id, {
      code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1, advancePerGroup: 1,
      pointsToWin: 21, maxPoints: 30, gamesToWin: 2,
    });
    await entrySvc.addEntries(pool, ADMIN, ms.id, ['An', 'Bình'].map((n) => ({ player1Name: n })));
    await svc.drawGroups(pool, ADMIN, ms.id);
    await categorySvc.setRoundRules(pool, ADMIN, ms.id, [{ stage: 'group', ...R(15, 21, 2) }]);
    const [m] = await matchSvc.listMatches(pool, t.id);
    const s = await beginMatch(pool, ADMIN, ADMIN, m);
    await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'save', version: s.version, games: [[15, 10], [4, 9]] });
    const live = await matchSvc.getMatch(pool, m.id);
    await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'walkover', version: live.version, walkoverWinner: 'b' });
    const [grp] = await svc.groupStandings(pool, ms.id);
    assert.equal(grp.standings[0].entryId, m.b.id);
    assert.equal(grp.standings[0].gamesFor, 1);
    assert.equal(grp.standings[0].pointsFor, 15);
    assert.equal(grp.standings[0].pointsAgainst, 0);
    assert.equal(grp.standings[1].entryId, m.a.id);
    assert.equal(grp.standings[1].gamesAgainst, 1);
    assert.equal(grp.standings[1].pointsFor, 0);
    assert.equal(grp.standings[1].pointsAgainst, 15);
  });
});
