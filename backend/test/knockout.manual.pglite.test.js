'use strict';
/**
 * Tạo nhánh loại trực tiếp THỦ CÔNG: BTC nhập cặp nào gặp cặp nào ở vòng đầu (bốc thăm / sắp xếp ở nơi khác).
 * Ô trống = miễn đấu (đội còn lại đi thẳng vòng sau). Nội dung có tranh hạng Ba–Tư → tự tạo trận tranh 3–4.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { bracketFromPairs } = require('../src/domain/bracket');
const { schemas } = require('../src/schemas');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

describe('bracketFromPairs (domain)', () => {
  test('4 cặp vòng đầu → tứ kết, bán kết, chung kết; vị trí và ô vòng sau đúng thứ tự nhập', () => {
    const b = bracketFromPairs([['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']]);
    assert.equal(b.length, 7);
    const r1 = b.filter((x) => x.round === 1);
    assert.deepEqual(r1.map((x) => [x.a, x.b, x.bye]), [['a', 'b', false], ['c', 'd', false], ['e', 'f', false], ['g', 'h', false]]);
    assert.deepEqual(r1.map((x) => x.next), [
      { round: 2, position: 0, slot: 'a' }, { round: 2, position: 0, slot: 'b' },
      { round: 2, position: 1, slot: 'a' }, { round: 2, position: 1, slot: 'b' },
    ]);
    assert.deepEqual(b.filter((x) => x.round === 3).map((x) => x.next), [null]);
  });

  test('ô trống = miễn đấu (cả ở bên A); 1 cặp = chỉ có chung kết', () => {
    const b = bracketFromPairs([['a', null], [null, 'c'], ['d', 'e'], ['f', 'g']]);
    assert.deepEqual(b.filter((x) => x.round === 1).map((x) => x.bye), [true, true, false, false]);
    assert.deepEqual(bracketFromPairs([['a', 'b']]).map((x) => [x.round, x.next]), [[1, null]]);
  });

  test('từ chối: số cặp không phải luỹ thừa của 2, cặp trống cả hai, một đội hai lần, dưới 2 đội', () => {
    assert.throws(() => bracketFromPairs([['a', 'b'], ['c', 'd'], ['e', 'f']]), /luỹ thừa|1, 2, 4/);
    assert.throws(() => bracketFromPairs([['a', 'b'], [null, null]]), /Trận 2/);
    assert.throws(() => bracketFromPairs([['a', 'b'], ['a', 'c']]), /2 lần|hai lần/);
    assert.throws(() => bracketFromPairs([['a', null]]), /ít nhất 2/);
    assert.throws(() => bracketFromPairs([]), RangeError);
  });

  test('schema: tối đa 32 cặp, mỗi ô là id hoặc null', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    assert.deepEqual(schemas.knockout.parse({}), {});
    assert.deepEqual(schemas.knockout.parse({ pairs: [[id, null]] }).pairs, [[id, null]]);
    assert.throws(() => schemas.knockout.parse({ pairs: [['x', null]] }));
    assert.throws(() => schemas.knockout.parse({ pairs: Array.from({ length: 33 }, () => [id, null]) }));
  });
});

const ADMIN = { id: '00000000-0000-4000-8000-0000000000c1', role: 'admin', full_name: 'Quản trị' };
const ORG = { id: '00000000-0000-4000-8000-0000000000c2', role: 'user', full_name: 'BTC' };
const REF = { id: '00000000-0000-4000-8000-0000000000c3', role: 'user', full_name: 'Trọng tài' };
const WIN_A = [[21, 4], [21, 5]];
const future = (days) => new Date(Date.now() + days * 86400000).toISOString();

describe('tạo nhánh thủ công (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  const tournaments = require('../src/services/tournamentService');
  const categories = require('../src/services/categoryService');
  const entries = require('../src/services/entryService');
  const matches = require('../src/services/matchService');
  /** @type {any} */ let pool;
  let seq = 0;

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, ORG, REF]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  /** 2 bảng × `perGroup` đội, đánh xong vòng bảng. */
  async function fixture({ thirdPlace = false, perGroup = 3, finish = true } = {}) {
    const t = await tournaments.createTournament(pool, ADMIN, { slug: `ko-tay-${++seq}`, name: 'Nhánh thủ công', startsAt: future(5), courts: 4 });
    await tournaments.upsertStaff(pool, ADMIN, t.id, { userId: ORG.id, role: 'organizer' });
    await tournaments.upsertStaff(pool, ADMIN, t.id, { userId: REF.id, role: 'referee' });
    const cat = await categories.createCategory(pool, ORG, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2, advancePerGroup: 2, thirdPlace });
    const names = Array.from({ length: perGroup * 2 }, (_, i) => `VĐV ${i + 1}`);
    const list = await entries.addEntries(pool, ORG, cat.id, names.map((player1Name) => ({ player1Name })));
    await tournaments.drawGroups(pool, ORG, cat.id);
    if (finish) {
      for (const m of await matches.listMatches(pool, t.id)) {
        const cur = await matches.getMatch(pool, m.id);
        await matches.recordScore(pool, ORG, m.id, { action: 'finish', version: cur.version, games: WIN_A });
      }
    }
    return { t, cat, ids: list.map((e) => e.id) };
  }

  const rejectsWith = (p, status, code) => assert.rejects(p, (err) => {
    assert.equal(err.status, status, `${err.status} ${err.code}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });

  test('BTC nhập 2 cặp bán kết đúng thứ tự → nhánh theo cặp đã nhập (không xếp theo bảng), có trận tranh 3–4', async () => {
    const { cat, ids } = await fixture({ thirdPlace: true });
    // Cố ý ghép khác cách tự động: đội 1 gặp đội 2, đội 3 gặp đội 4.
    const out = await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[1]], [ids[2], ids[3]]] });
    assert.equal(out.qualifiers, 4);
    assert.ok(out.thirdPlaceId, 'có trận tranh 3–4');
    const { rounds, thirdPlace } = await matches.getBracket(pool, cat.id);
    assert.deepEqual(rounds[0].matches.map((m) => [m.a.id, m.b.id]), [[ids[0], ids[1]], [ids[2], ids[3]]]);
    assert.equal(rounds[1].matches.length, 1, 'chung kết');
    assert.ok(thirdPlace && thirdPlace.a === null && thirdPlace.b === null, 'tranh 3–4 chờ hai đội thua bán kết');
    // Đánh bán kết → đội thua vào trận tranh 3–4.
    for (const m of rounds[0].matches) {
      const cur = await matches.getMatch(pool, m.id);
      await matches.recordScore(pool, ORG, m.id, { action: 'finish', version: cur.version, games: WIN_A });
    }
    const bronze = (await matches.getBracket(pool, cat.id)).thirdPlace;
    assert.deepEqual([bronze.a.id, bronze.b.id].sort(), [ids[1], ids[3]].sort());
    const ev = await pool.query(`SELECT details FROM tournament_events WHERE category_id = $1 AND action = 'knockout_create'`, [cat.id]);
    assert.equal(ev.rows[0].details.manual, true);
  });

  test('ô trống = miễn đấu: đội đi thẳng vòng sau; nội dung không bật tranh hạng thì không tạo trận 3–4', async () => {
    const { cat, ids } = await fixture();
    const out = await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], null], [ids[1], ids[2]], [null, ids[3]], [ids[4], ids[5]]] });
    assert.equal(out.thirdPlaceId, undefined);
    const { rounds, thirdPlace } = await matches.getBracket(pool, cat.id);
    assert.equal(thirdPlace, null);
    assert.deepEqual(rounds[0].matches.map((m) => m.status), ['bye', 'pending', 'bye', 'pending']);
    assert.deepEqual(rounds[1].matches.map((m) => [m.a?.id ?? null, m.b?.id ?? null]), [[ids[0], null], [ids[3], null]]);
    // Vòng đầu có miễn đấu = trận phụ chọn đội vào bán kết.
    assert.deepEqual(rounds.map((r) => r.label), ['Trận phụ', 'Bán kết', 'Chung kết']);
  });

  test('5 đội nhất bảng muốn đánh bán kết: 1 trận phụ, 3 đội vào thẳng; trận mang nhãn "Trận phụ" ở mọi nơi', async () => {
    const { t, cat, ids } = await fixture({ thirdPlace: true });
    const out = await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], null], [ids[1], ids[2]], [ids[3], null], [ids[4], null]] });
    assert.ok(out.thirdPlaceId, 'đủ hai trận bán kết → có tranh 3–4');
    const { rounds } = await matches.getBracket(pool, cat.id);
    assert.deepEqual(rounds.map((r) => r.label), ['Trận phụ', 'Bán kết', 'Chung kết']);
    const ko = (await matches.listMatches(pool, t.id)).filter((m) => m.stage === 'knockout');
    const playIn = ko.find((m) => m.round === 1 && m.status !== 'bye');
    assert.equal(playIn.roundLabel, 'Trận phụ');
    assert.equal((await matches.getMatch(pool, playIn.id)).roundLabel, 'Trận phụ');
    assert.deepEqual([...new Set(ko.filter((m) => m.round === 2 && !m.isThirdPlace).map((m) => m.roundLabel))], ['Bán kết']);
    assert.equal(ko.find((m) => m.isThirdPlace).roundLabel, 'Tranh hạng Ba–Tư');
  });

  test('nhánh đủ đội (không miễn đấu) vẫn gọi vòng đầu theo tên thường', async () => {
    const { cat, ids } = await fixture();
    await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[1]], [ids[2], ids[3]]] });
    assert.deepEqual((await matches.getBracket(pool, cat.id)).rounds.map((r) => r.label), ['Bán kết', 'Chung kết']);
  });

  test('kiểm tra: đội không thuộc nội dung / bị truất quyền / trùng; tranh 3–4 cần đủ 2 trận bán kết', async () => {
    const { cat, ids } = await fixture({ thirdPlace: true });
    const other = await fixture();
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], other.ids[0]]] }), 422);
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[0]]] }), 422);
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[1]], [ids[2], null]] }), 409, 'THIRD_PLACE_NEEDS_SEMIFINALS');
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[1]]] }), 409, 'THIRD_PLACE_NEEDS_SEMIFINALS');
    await entries.disqualifyEntry(pool, ORG, ids[5], 'Bỏ giải');
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[5]], [ids[1], ids[2]]] }), 422);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'groups', 'lỗi thì không tạo gì');
  });

  test('vẫn cần vòng bảng đánh xong; chỉ BTC / quản trị viên', async () => {
    const { cat, ids } = await fixture({ finish: false });
    const pairs = [[ids[0], ids[1]], [ids[2], ids[3]]];
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs }), 409, 'GROUPS_NOT_FINISHED');
    const done = await fixture();
    const p2 = [[done.ids[0], done.ids[1]], [done.ids[2], done.ids[3]]];
    await rejectsWith(tournaments.generateKnockout(pool, REF, done.cat.id, { pairs: p2 }), 403);
    const first = await tournaments.generateKnockout(pool, ORG, done.cat.id, { pairs: p2 });
    assert.equal(first.redraw, false);
    // Tạo lại nhánh cũng chỉ BTC / quản trị viên.
    await rejectsWith(tournaments.generateKnockout(pool, REF, done.cat.id, { pairs: p2 }), 403);
  });

  test('nhánh tạo sai → BTC sửa cặp thủ công hoặc tạo lại tự động; nhánh cũ bị thay, có nhật ký redraw', async () => {
    const { cat, ids } = await fixture({ thirdPlace: true });
    const ko = async () => (await pool.query(
      `SELECT count(*)::int AS n FROM matches WHERE category_id = $1 AND stage = 'knockout'`, [cat.id],
    )).rows[0].n;
    await tournaments.generateKnockout(pool, ORG, cat.id);
    const auto = (await matches.getBracket(pool, cat.id)).rounds[0].matches.map((m) => [m.a.id, m.b.id]);
    assert.equal(await ko(), 4, 'bán kết ×2, chung kết, tranh 3–4');
    // BTC muốn ghép khác: sửa bằng nhánh thủ công.
    const wanted = [[ids[0], ids[1]], [ids[2], ids[3]]];
    const fixed = await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: wanted });
    assert.equal(fixed.redraw, true);
    assert.ok(fixed.thirdPlaceId);
    const after = await matches.getBracket(pool, cat.id);
    assert.deepEqual(after.rounds[0].matches.map((m) => [m.a.id, m.b.id]), wanted);
    assert.equal(await ko(), 4, 'không còn trận của nhánh cũ');
    // Đổi ý: tạo lại tự động theo thứ hạng bảng → về đúng nhánh tự động ban đầu.
    const again = await tournaments.generateKnockout(pool, ORG, cat.id);
    assert.equal(again.redraw, true);
    assert.deepEqual((await matches.getBracket(pool, cat.id)).rounds[0].matches.map((m) => [m.a.id, m.b.id]), auto);
    assert.equal((await categories.loadCategory(pool, cat.id)).stage, 'knockout');
    const ev = await pool.query(
      `SELECT action, details FROM tournament_events WHERE category_id = $1 AND action IN ('knockout_create', 'redraw') ORDER BY id`, [cat.id],
    );
    assert.deepEqual(ev.rows.map((r) => r.action), ['knockout_create', 'redraw', 'redraw']);
    assert.equal(ev.rows[1].details.manual, true);
    assert.equal(ev.rows[1].details.knockout, true);
  });

  test('không sửa nhánh khi đã có trận được gọi ra sân hoặc có điểm; lỗi thì giữ nguyên nhánh', async () => {
    const { cat, ids } = await fixture();
    const wanted = [[ids[0], ids[1]], [ids[2], ids[3]]];
    await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: wanted });
    const [semi] = (await matches.getBracket(pool, cat.id)).rounds[0].matches;
    await pool.query('UPDATE matches SET called_at = now() WHERE id = $1', [semi.id]);
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id), 409, 'MATCH_CALLED');
    await pool.query('UPDATE matches SET called_at = NULL WHERE id = $1', [semi.id]);
    const cur = await matches.getMatch(pool, semi.id);
    await matches.recordScore(pool, ORG, semi.id, { action: 'finish', version: cur.version, games: WIN_A });
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[2]], [ids[1], ids[3]]] }), 409, 'KNOCKOUT_STARTED');
    assert.deepEqual((await matches.getBracket(pool, cat.id)).rounds[0].matches.map((m) => [m.a.id, m.b.id]), wanted);
  });
});
