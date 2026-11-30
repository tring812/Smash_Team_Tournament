'use strict';
/**
 * Nội dung hình thức LOẠI TRỰC TIẾP (format = 'knockout'): không chia bảng, bốc thăm xếp thẳng mọi đội vào nhánh.
 * Ví dụ 8 đội → đánh từ tứ kết; số đội không phải luỹ thừa 2 → có ô miễn đấu; đội cùng CLB gặp nhau muộn nhất có thể.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { knockoutDraw } = require('../src/domain/draw');
const { buildBracket, seedOrder } = require('../src/domain/bracket');
const { schemas } = require('../src/schemas');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

/** RNG có hạt giống (mulberry32) để test lặp lại được. */
function seeded(seed) {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

describe('knockoutDraw (domain)', () => {
  const mk = (clubs) => clubs.map((club, i) => ({ id: `e${i + 1}`, club }));

  test('xếp đủ mọi đội đúng một lần; 8 đội → 4 trận vòng đầu (tứ kết), không miễn đấu', () => {
    const seeds = knockoutDraw(mk(Array(8).fill('')), { rng: seeded(3) });
    assert.equal(seeds.length, 8);
    assert.equal(new Set(seeds).size, 8);
    const b = buildBracket(seeds);
    assert.equal(b.filter((x) => x.round === 1).length, 4);
    assert.ok(b.every((x) => !x.bye));
  });

  test('2 đội cùng CLB ở hai nửa nhánh (chỉ gặp ở chung kết); 4 đội cùng CLB ở 4 phần tư', () => {
    const order = seedOrder(8);
    const pos = (seeds, id) => order.indexOf(seeds.indexOf(id) + 1);
    for (let s = 1; s <= 30; s += 1) {
      const pair = knockoutDraw(mk(['A', 'A', '', '', '', '', '', '']), { rng: seeded(s) });
      assert.notEqual(Math.floor(pos(pair, 'e1') / 4), Math.floor(pos(pair, 'e2') / 4), `hạt ${s}`);
      const four = knockoutDraw(mk(['B', 'B', 'B', 'B', '', '', '', '']), { rng: seeded(s) });
      const quarters = ['e1', 'e2', 'e3', 'e4'].map((id) => Math.floor(pos(four, id) / 2));
      assert.equal(new Set(quarters).size, 4, `hạt ${s}`);
    }
  });

  test('6 đội → nhánh 8 có 2 ô miễn đấu, không trận nào trống cả hai bên; kết quả thay đổi theo rng', () => {
    const b = buildBracket(knockoutDraw(mk(Array(6).fill('')), { rng: seeded(9) }));
    const r1 = b.filter((x) => x.round === 1);
    assert.equal(r1.filter((x) => x.bye).length, 2);
    assert.ok(r1.every((x) => x.a !== null || x.b !== null));
    const runs = new Set(Array.from({ length: 10 }, (_, s) => knockoutDraw(mk(Array(6).fill('')), { rng: seeded(s) }).join()));
    assert.ok(runs.size > 1, 'các lần bốc khác nhau');
  });

  test('dưới 2 đội → lỗi; schema nhận format groups / knockout', () => {
    assert.throws(() => knockoutDraw(mk(['']), { rng: seeded(1) }), RangeError);
    assert.equal(schemas.createCategory.parse({ code: 'XD', name: 'Đôi nam nữ', isDoubles: true, format: 'knockout' }).format, 'knockout');
    assert.throws(() => schemas.updateCategory.parse({ format: 'swiss' }));
  });
});

const ADMIN = { id: '00000000-0000-4000-8000-0000000000d1', role: 'admin', full_name: 'Quản trị' };
const ORG = { id: '00000000-0000-4000-8000-0000000000d2', role: 'user', full_name: 'BTC' };
const OTHER = { id: '00000000-0000-4000-8000-0000000000d3', role: 'user', full_name: 'BTC giải khác' };
const WIN_A = [[21, 4], [21, 5]];
const future = (days) => new Date(Date.now() + days * 86400000).toISOString();

describe('nội dung loại trực tiếp (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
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
    for (const u of [ADMIN, ORG, OTHER]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  async function fixture({ n = 8, thirdPlace = false } = {}) {
    const t = await tournaments.createTournament(pool, ADMIN, { slug: `ko-thang-${++seq}`, name: 'Loại trực tiếp', startsAt: future(5), courts: 4 });
    await tournaments.upsertStaff(pool, ADMIN, t.id, { userId: ORG.id, role: 'organizer' });
    const cat = await categories.createCategory(pool, ORG, t.id, {
      code: 'XDB', name: 'Đôi nam nữ B', isDoubles: false, format: 'knockout', groupCount: 4, advancePerGroup: 1, thirdPlace,
    });
    const list = await entries.addEntries(pool, ORG, cat.id, Array.from({ length: n }, (_, i) => ({ player1Name: `VĐV ${i + 1}` })));
    return { t, cat, ids: list.map((e) => e.id) };
  }

  /** Đánh mọi trận đã đủ hai đội, lặp tới khi hết trận để đánh. */
  async function playAll(tid) {
    for (;;) {
      const ready = (await matches.listMatches(pool, tid)).filter((m) => m.status === 'pending' && m.a && m.b);
      if (!ready.length) return;
      for (const m of ready) {
        const cur = await matches.getMatch(pool, m.id);
        await matches.recordScore(pool, ORG, m.id, { action: 'finish', version: cur.version, games: WIN_A });
      }
    }
  }

  const rejectsWith = (p, status, code) => assert.rejects(p, (err) => {
    assert.equal(err.status, status, `${err.status} ${err.code}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });

  const stageOf = async (t, cid) => (await tournaments.getTournament(pool, t.slug, ORG)).categories.find((c) => c.id === cid).stage;

  test('8 đội: bốc thăm → không có bảng, nhánh tứ kết – bán kết – chung kết (+ tranh 3–4), đánh hết thì kết thúc', async () => {
    const { t, cat, ids } = await fixture({ thirdPlace: true });
    assert.equal(cat.format, 'knockout');
    const out = await tournaments.drawGroups(pool, ORG, cat.id);
    assert.equal(out.qualifiers, 8);
    assert.equal(out.rounds, 3);
    assert.ok(out.thirdPlaceId);
    assert.equal((await pool.query('SELECT 1 FROM groups WHERE category_id = $1', [cat.id])).rows.length, 0);
    const { rounds } = await matches.getBracket(pool, cat.id);
    assert.equal(rounds[0].label, 'Tứ kết');
    assert.deepEqual(rounds[0].matches.flatMap((m) => [m.a.id, m.b.id]).sort(), [...ids].sort());
    assert.equal(await stageOf(t, cat.id), 'knockout');
    await playAll(t.id);
    assert.equal(await stageOf(t, cat.id), 'completed');
  });

  test('bốc lại được khi chưa trận nào có điểm; có điểm rồi thì 409 KNOCKOUT_STARTED', async () => {
    const { t, cat } = await fixture({ n: 6 });
    await tournaments.drawGroups(pool, ORG, cat.id);
    const again = await tournaments.drawGroups(pool, ORG, cat.id);
    assert.equal(again.redraw, true);
    const ko = await pool.query('SELECT count(*)::int AS n FROM matches WHERE category_id = $1', [cat.id]);
    assert.equal(ko.rows[0].n, 7, 'nhánh 8 ô: 4 + 2 + 1 trận, nhánh cũ đã xoá');
    const playable = (await matches.listMatches(pool, t.id)).find((m) => m.status === 'pending' && m.a && m.b);
    const cur = await matches.getMatch(pool, playable.id);
    await matches.recordScore(pool, ORG, playable.id, { action: 'finish', version: cur.version, games: WIN_A });
    await rejectsWith(tournaments.drawGroups(pool, ORG, cat.id), 409, 'KNOCKOUT_STARTED');
  });

  test('nhánh thủ công từ lúc chưa bốc: phải xếp đủ mọi đội; chia bảng thủ công bị từ chối', async () => {
    const { cat, ids } = await fixture({ n: 4 });
    await rejectsWith(tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[1]], [ids[2], null]] }), 422);
    await rejectsWith(tournaments.drawGroups(pool, ORG, cat.id, { manual: [{ name: 'A', entryIds: ids }] }), 422);
    const out = await tournaments.generateKnockout(pool, ORG, cat.id, { pairs: [[ids[0], ids[3]], [ids[1], ids[2]]] });
    assert.equal(out.rounds, 2);
    const { rounds } = await matches.getBracket(pool, cat.id);
    assert.deepEqual(rounds[0].matches.map((m) => [m.a.id, m.b.id]), [[ids[0], ids[3]], [ids[1], ids[2]]]);
  });

  test('quyền: BTC giải khác không bốc / đổi hình thức được; tranh 3–4 cần ≥ 4 đội', async () => {
    const { cat } = await fixture({ n: 3, thirdPlace: true });
    await rejectsWith(tournaments.drawGroups(pool, OTHER, cat.id), 403);
    await rejectsWith(categories.updateCategory(pool, OTHER, cat.id, { format: 'groups' }), 403);
    await rejectsWith(tournaments.drawGroups(pool, ORG, cat.id), 409, 'THIRD_PLACE_NEEDS_SEMIFINALS');
  });

  test('đã chia bảng nhưng chưa trận nào có điểm → đổi sang loại trực tiếp huỷ bảng & lịch, về nhận đăng ký, bốc thẳng vào nhánh', async () => {
    const t = await tournaments.createTournament(pool, ADMIN, { slug: `ko-thang-${++seq}`, name: 'Đổi hình thức', startsAt: future(5), courts: 4 });
    const cat = await categories.createCategory(pool, ADMIN, t.id, { code: 'XDB', name: 'Đôi nam nữ B', isDoubles: false, groupCount: 4, advancePerGroup: 1 });
    await entries.addEntries(pool, ADMIN, cat.id, Array.from({ length: 8 }, (_, i) => ({ player1Name: `VĐV ${i + 1}` })));
    await tournaments.drawGroups(pool, ADMIN, cat.id);
    const row = await categories.updateCategory(pool, ADMIN, cat.id, { format: 'knockout' });
    assert.equal(row.format, 'knockout');
    assert.equal(row.stage, 'setup');
    assert.equal((await pool.query('SELECT 1 FROM groups WHERE category_id = $1', [cat.id])).rows.length, 0);
    assert.equal((await pool.query('SELECT 1 FROM matches WHERE category_id = $1', [cat.id])).rows.length, 0);
    const ev = await pool.query(`SELECT details FROM tournament_events WHERE category_id = $1 AND action = 'category_update'`, [cat.id]);
    assert.equal(ev.rows.at(-1).details.resetDraw, true);
    const out = await tournaments.drawGroups(pool, ADMIN, cat.id);
    assert.equal(out.rounds, 3, 'tứ kết – bán kết – chung kết');
  });

  test('đã có trận nhập điểm → không đổi hình thức (409 CATEGORY_LOCKED), dữ liệu giữ nguyên', async () => {
    const { t, cat } = await fixture({ n: 4 });
    await tournaments.drawGroups(pool, ORG, cat.id);
    const playable = (await matches.listMatches(pool, t.id)).find((m) => m.status === 'pending' && m.a && m.b);
    const cur = await matches.getMatch(pool, playable.id);
    await matches.recordScore(pool, ORG, playable.id, { action: 'finish', version: cur.version, games: WIN_A });
    await rejectsWith(categories.updateCategory(pool, ORG, cat.id, { format: 'groups' }), 409, 'CATEGORY_LOCKED');
    assert.equal(await stageOf(t, cat.id), 'knockout');
  });

  test('nội dung mặc định vẫn như cũ: format = groups, bốc thăm chia bảng', async () => {
    const t = await tournaments.createTournament(pool, ADMIN, { slug: `ko-thang-${++seq}`, name: 'Vòng bảng', startsAt: future(5), courts: 4 });
    const cat = await categories.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2 });
    assert.equal(cat.format, 'groups');
    await entries.addEntries(pool, ADMIN, cat.id, Array.from({ length: 4 }, (_, i) => ({ player1Name: `VĐV ${i + 1}` })));
    const out = await tournaments.drawGroups(pool, ADMIN, cat.id);
    assert.equal(out.groups.length, 2);
  });
});
