'use strict';
/**
 * Mã đội theo nội dung (MS-A1…) và đổi tên bảng trên PGlite: mã theo thứ tự BTC xếp, đổi bảng giữ vị trí,
 * đổi tên bảng đổi mã nhưng giữ trận, quyền.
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

const ADMIN = { id: '00000000-0000-4000-8000-0000000000c1', full_name: 'Admin', role: 'admin' };
const OUTSIDER = { id: '00000000-0000-4000-8000-0000000000c2', full_name: 'Khách', role: 'user' };

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

describe('Mã đội & đổi tên bảng (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let t;
  /** @type {any} */ let cat;
  /** @type {Record<string, string>} */ const ids = {};

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    for (const u of [ADMIN, OUTSIDER]) {
      await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
    }
    t = await svc.createTournament(pool, ADMIN, {
      slug: 'code-cup', name: 'Code Cup', startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng'].map((n) => ({ player1Name: n })));
    for (const e of await svc.listEntries(pool, cat.id)) ids[e.player1_name] = e.id;
  });
  after(async () => { await pool?.end(); });

  const codes = async () => Object.fromEntries((await svc.listEntries(pool, cat.id)).map((e) => [e.player1_name, e.code]));

  test('chưa chia bảng → chưa có mã; chia tay → mã theo thứ tự xếp trong bảng', async () => {
    assert.deepEqual(Object.values(await codes()), [null, null, null, null]);
    await svc.drawGroups(pool, ADMIN, cat.id, {
      manual: [{ name: 'A', entryIds: [ids['Chi'], ids['An']] }, { name: 'B', entryIds: [ids['Dũng'], ids['Bình']] }],
    });
    assert.deepEqual(await codes(), { Chi: 'MS-A1', An: 'MS-A2', Dũng: 'MS-B1', Bình: 'MS-B2' });
    const ms = await matchSvc.listMatches(pool, t.id, { categoryId: cat.id });
    const m = ms.find((x) => x.groupName === 'A');
    assert.deepEqual([m.a.code, m.b.code].sort(), ['MS-A1', 'MS-A2']);
  });

  test('đổi chỗ 2 đội → mỗi đội nhận vị trí (mã) của đội kia', async () => {
    await entrySvc.swapEntries(pool, ADMIN, cat.id, ids['An'], ids['Dũng']);
    assert.deepEqual(await codes(), { Chi: 'MS-A1', Dũng: 'MS-A2', An: 'MS-B1', Bình: 'MS-B2' });
  });

  test('đổi tên bảng: mã đổi theo, trận giữ nguyên; trùng tên → 409; tên sai → 422; người ngoài → 403', async () => {
    const before = (await matchSvc.listMatches(pool, t.id, { categoryId: cat.id })).map((m) => m.id).sort();
    const { rows: [g] } = await pool.query(`SELECT id FROM groups WHERE category_id = $1 AND name = 'A'`, [cat.id]);
    const out = await categorySvc.renameGroup(pool, ADMIN, cat.id, g.id, 'Bảng 1');
    assert.equal(out.name, '1');
    assert.equal((await codes())['Chi'], 'MS-11');
    const after = (await matchSvc.listMatches(pool, t.id, { categoryId: cat.id })).map((m) => m.id).sort();
    assert.deepEqual(after, before);
    await rejectsWith(categorySvc.renameGroup(pool, ADMIN, cat.id, g.id, 'b'), 409, 'GROUP_NAME_TAKEN');
    await rejectsWith(categorySvc.renameGroup(pool, ADMIN, cat.id, g.id, 'QUÁ DÀI'), 422);
    await rejectsWith(categorySvc.renameGroup(pool, OUTSIDER, cat.id, g.id, 'Z'), 403);
    const ev = await svc.listEvents(pool, ADMIN, t.id);
    assert.ok(ev.some((e) => e.action === 'group_rename'));
  });

  test('bảng của nội dung khác → 404', async () => {
    const other = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'WS', name: 'Đơn nữ', isDoubles: false, groupCount: 1 });
    const { rows: [g] } = await pool.query(`SELECT id FROM groups WHERE category_id = $1 LIMIT 1`, [cat.id]);
    await rejectsWith(categorySvc.renameGroup(pool, ADMIN, other.id, g.id, 'Z'), 404);
  });
});
