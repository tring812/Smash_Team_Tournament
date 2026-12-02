'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tournaments = require('../src/services/tournamentService');
const categories = require('../src/services/categoryService');
const entries = require('../src/services/entryService');
const matches = require('../src/services/matchService');
const courts = require('../src/services/courtService');
let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

const ADMIN = { id: '00000000-0000-4000-8000-0000000000e1', role: 'admin', full_name: 'BTC thử' };
const REF = { id: '00000000-0000-4000-8000-0000000000e2', role: 'user', full_name: 'Trọng tài thử' };
const WIN_A = [[21, 4], [21, 5]];
const WIN_B = [[4, 21], [5, 21]];
const pastCode = (code) => (err) => err.code === code;
const future = (days) => new Date(Date.now() + days * 86400000).toISOString();

describe('Tranh hạng Ba–Tư (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  let seq = 0;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const file of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const u of [ADMIN, REF]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  async function fixture({ thirdPlace, qualifiers = 4 } = {}) {
    const t = await tournaments.createTournament(pool, ADMIN, { slug: `third-place-${++seq}`, name: 'Giải thử hạng Ba', startsAt: future(4), courts: 2 });
    await tournaments.upsertStaff(pool, ADMIN, t.id, { role: 'referee', userId: REF.id });
    const cat = await categories.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1, advancePerGroup: qualifiers, thirdPlace });
    await entries.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng'].map((player1Name) => ({ player1Name })));
    await tournaments.drawGroups(pool, ADMIN, cat.id);
    for (const m of await matches.listMatches(pool, t.id)) await finish(m.id);
    return { t, cat };
  }

  async function finish(id, games = WIN_A) {
    const m = await matches.getMatch(pool, id);
    return matches.recordScore(pool, ADMIN, id, { action: 'finish', version: m.version, games });
  }

  async function bracket(cat) {
    const { rounds, thirdPlace: bronze } = await matches.getBracket(pool, cat.id);
    return { semis: rounds[rounds.length - 2].matches, finals: rounds.at(-1).matches, bronze };
  }

  test('chỉ BTC bật được trước khi tạo nhánh; mặc định không tạo trận và không tự thêm đội để đủ bán kết', async () => {
    const { cat } = await fixture({ qualifiers: 3 });
    assert.equal(cat.third_place, false);
    await assert.rejects(categories.updateCategory(pool, REF, cat.id, { thirdPlace: true }), (e) => e.status === 403);
    await categories.updateCategory(pool, ADMIN, cat.id, { thirdPlace: true });
    await assert.rejects(tournaments.generateKnockout(pool, ADMIN, cat.id), pastCode('THIRD_PLACE_NEEDS_SEMIFINALS'));
    assert.deepEqual(await matches.getBracket(pool, cat.id), { rounds: [], thirdPlace: null });
    await categories.updateCategory(pool, ADMIN, cat.id, { thirdPlace: false });
    const out = await tournaments.generateKnockout(pool, ADMIN, cat.id);
    assert.equal(out.qualifiers, 3);
    assert.equal(out.thirdPlaceId, undefined);
    assert.equal((await matches.getBracket(pool, cat.id)).thirdPlace, null);
    await assert.rejects(categories.updateCategory(pool, ADMIN, cat.id, { thirdPlace: true }), pastCode('CATEGORY_LOCKED'));
  });

  test('xếp cả hai trận lấy hạng sau bán kết; dùng luật bán kết và chỉ hoàn tất sau cùng', async () => {
    const { t, cat } = await fixture({ thirdPlace: true });
    const semiRules = { stage: 'knockout', fromEnd: 2, pointsToWin: 15, maxPoints: 21, gamesToWin: 1 };
    const finalRules = { stage: 'knockout', fromEnd: 1, pointsToWin: 21, maxPoints: 30, gamesToWin: 2 };
    await categories.setRoundRules(pool, ADMIN, cat.id, [semiRules, finalRules]);
    const out = await tournaments.generateKnockout(pool, ADMIN, cat.id);
    const { semis, finals, bronze } = await bracket(cat);
    const [final] = finals;
    assert.equal(finals.length, 1);
    assert.equal(out.matches, 4);
    assert.equal(out.thirdPlaceId, bronze.id);
    assert.equal(bronze.roundLabel, 'Tranh hạng Ba–Tư');
    assert.equal(bronze.isThirdPlace, true);
    assert.equal(final.isThirdPlace, false);
    assert.deepEqual(bronze.rules, semis[0].rules);
    assert.notDeepEqual(bronze.rules, final.rules);
    await assert.rejects(courts.callMatch(pool, ADMIN, bronze.id, { court: 1 }), pastCode('MISSING_ENTRY'));
    const first = await finish(semis[0].id, [[15, 8]]);
    assert.deepEqual(new Set(first.changed_match_ids), new Set([semis[0].id, final.id, bronze.id]));
    assert.equal((await matches.getMatch(pool, bronze.id)).a.id, semis[0].b.id);
    assert.equal((await matches.getMatch(pool, bronze.id)).b, null);
    await finish(semis[1].id, [[8, 15]]);
    assert.equal((await matches.getMatch(pool, bronze.id)).b.id, semis[1].a.id);
    assert.equal((await matches.getMatch(pool, final.id)).b.id, semis[1].b.id);
    await finish(final.id);
    assert.equal((await matches.getMatch(pool, final.id)).winner, 'a');
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'knockout');
    await assert.rejects(finish(bronze.id, WIN_A), (e) => e.status === 422);
    await finish(bronze.id, [[16, 14]]);
    assert.equal((await matches.getBracket(pool, cat.id)).thirdPlace.winner, 'a');
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'completed');
  });

  test('đính chính bán kết đồng bộ chung kết và tranh hạng; chặn khi một trong hai trận không còn chờ', async () => {
    const { cat } = await fixture({ thirdPlace: true });
    await tournaments.generateKnockout(pool, ADMIN, cat.id);
    const { semis, finals: [final], bronze } = await bracket(cat);
    const [semi, second] = semis;
    await finish(semi.id);
    await finish(second.id);
    const correct = async (games) => matches.correctResult(pool, ADMIN, semi.id, {
      action: 'finish', games, reason: 'Đối chiếu lại phiếu điểm', version: (await matches.getMatch(pool, semi.id)).version,
    });
    for (const medal of [final, bronze]) {
      await courts.callMatch(pool, ADMIN, medal.id, { court: 1 });
      await assert.rejects(correct(WIN_B), pastCode('NEXT_STARTED'));
      await assert.rejects(matches.reopenMatch(pool, ADMIN, semi.id), pastCode('NEXT_STARTED'));
      await courts.uncallMatch(pool, ADMIN, medal.id);
    }
    await correct(WIN_B);
    assert.equal((await matches.getMatch(pool, final.id)).a.id, semi.b.id);
    assert.equal((await matches.getMatch(pool, bronze.id)).a.id, semi.a.id);
    await finish(bronze.id);
    await assert.rejects(correct(WIN_A), pastCode('NEXT_STARTED'));
    await correct([[7, 21], [8, 21]]);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'knockout');
    await finish(final.id);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'completed');
  });

  test('đội thua bán kết bị truất quyền không thể đánh trận tranh hạng; đối thủ thắng W.O.', async () => {
    const { cat } = await fixture({ thirdPlace: true });
    await tournaments.generateKnockout(pool, ADMIN, cat.id);
    const { semis: [first, second], finals: [final], bronze } = await bracket(cat);
    await entries.disqualifyEntry(pool, ADMIN, first.a.id, 'Vi phạm điều lệ');
    assert.equal((await matches.getMatch(pool, first.id)).status, 'walkover');
    assert.equal((await matches.getMatch(pool, bronze.id)).status, 'pending');
    await finish(second.id);
    const placed = await matches.getMatch(pool, bronze.id);
    assert.equal(placed.status, 'walkover');
    assert.equal(placed.a.disqualified, true);
    assert.equal(placed[placed.winner].id, second.b.id);
    await finish(final.id);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'completed');
  });

  test('hai đội thua bán kết cùng bị truất quyền thì huỷ tranh hạng và không trao hạng', async () => {
    const { cat } = await fixture({ thirdPlace: true });
    await tournaments.generateKnockout(pool, ADMIN, cat.id);
    const { semis, finals: [final], bronze } = await bracket(cat);
    for (const semi of semis) await entries.disqualifyEntry(pool, ADMIN, semi.a.id, 'Vi phạm điều lệ');
    const cancelled = await matches.getMatch(pool, bronze.id);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.winner, null);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'knockout');
    await finish(final.id);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'completed');
  });

  test('3 bảng · 1 đội/bảng · tranh hạng Ba–Tư: lấy thêm 1 nhì bảng tốt nhất (kể cả khi có bảng 1 đội) và chặn sửa tỉ số làm đổi suất vớt', async () => {
    const t = await tournaments.createTournament(pool, ADMIN, { slug: `tp-wildcard-${++seq}`, name: 'Giải Wildcard', startsAt: future(4), courts: 2 });
    const cat = await categories.createCategory(pool, ADMIN, t.id, {
      code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 3, advancePerGroup: 1, thirdPlace: true,
    });
    await entries.addEntries(pool, ADMIN, cat.id, ['A1', 'A2', 'B1', 'B2', 'C1'].map((player1Name) => ({ player1Name })));
    const byName = new Map((await tournaments.listEntries(pool, cat.id)).map((e) => [e.player1_name, e.id]));
    await tournaments.drawGroups(pool, ADMIN, cat.id, {
      manual: [
        { name: 'A', entryIds: [byName.get('A1'), byName.get('A2')] },
        { name: 'B', entryIds: [byName.get('B1'), byName.get('B2')] },
        { name: 'C', entryIds: [byName.get('C1')] }, // 1 đội/bảng → 0 trận
      ],
    });
    const ms = await matches.listMatches(pool, t.id, { categoryId: cat.id });
    assert.equal(ms.length, 2, 'chỉ bảng A và B có trận vòng tròn; bảng C 1 đội không có trận');
    // Bảng A: A1 thắng A2 với cách biệt sát nút (21-19, 21-19) → A2 có hiệu số tốt hơn B2 (21-4, 21-5).
    const mA = ms.find((m) => m.groupName === 'A');
    const mB = ms.find((m) => m.groupName === 'B');
    const aWinsClose = mA.a.id === byName.get('A1') ? [[21, 19], [21, 19]] : [[19, 21], [19, 21]];
    const bWinsBlowout = mB.a.id === byName.get('B1') ? [[21, 4], [21, 5]] : [[4, 21], [5, 21]];
    await finish(mA.id, aWinsClose);
    await finish(mB.id, bWinsBlowout);

    const out = await tournaments.generateKnockout(pool, ADMIN, cat.id);
    assert.equal(out.qualifiers, 4);
    assert.equal(out.matches, 4);
    assert.ok(out.thirdPlaceId);
    const { semis } = await bracket(cat);
    const semiPairs = semis.map((s) => new Set([s.a.id, s.b.id]));
    assert.ok(semiPairs.some((p) => p.has(byName.get('A2'))), 'A2 được chọn làm suất nhì bảng tốt nhất');
    assert.ok(!semiPairs.some((p) => p.has(byName.get('A1')) && p.has(byName.get('A2'))), 'nhất bảng A và nhì bảng A không gặp nhau ngay bán kết');

    // Sửa tỉ số mA thành thắng đậm để B2 vượt lên thành nhì bảng tốt nhất → phải chặn QUALIFIERS_CHANGED.
    const latestMa = await matches.getMatch(pool, mA.id);
    const aWinsBlowout = mA.a.id === byName.get('A1') ? [[21, 2], [21, 3]] : [[2, 21], [3, 21]];
    await assert.rejects(matches.correctResult(pool, ADMIN, mA.id, {
      action: 'finish', version: latestMa.version, reason: 'Đổi hiệu số', games: aWinsBlowout,
    }), pastCode('QUALIFIERS_CHANGED'));

    // Trường hợp toàn bộ 3 bảng chỉ có 1 đội/bảng (0 trận) và tắt tranh 3–4 → vẫn tạo nhánh được.
    const cat1 = await categories.createCategory(pool, ADMIN, t.id, {
      code: 'WS', name: 'Đơn nữ', isDoubles: false, groupCount: 3, advancePerGroup: 1, thirdPlace: false,
    });
    await entries.addEntries(pool, ADMIN, cat1.id, ['N1', 'N2', 'N3'].map((player1Name) => ({ player1Name })));
    const wsIds = (await tournaments.listEntries(pool, cat1.id)).map((e) => e.id);
    await tournaments.drawGroups(pool, ADMIN, cat1.id, {
      manual: wsIds.map((eid, i) => ({ name: String.fromCharCode(65 + i), entryIds: [eid] })),
    });
    const wsOut = await tournaments.generateKnockout(pool, ADMIN, cat1.id);
    assert.equal(wsOut.qualifiers, 3);
  });
});
