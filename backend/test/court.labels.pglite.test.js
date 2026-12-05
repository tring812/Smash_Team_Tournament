'use strict';
/** Số hiệu sân do BTC đặt: lưu theo giải, trận trả kèm, thông báo lỗi dùng số hiệu, không trùng, đúng quyền. */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('../src/services/tournamentService');
const categorySvc = require('../src/services/categoryService');
const entrySvc = require('../src/services/entryService');
const matchSvc = require('../src/services/matchService');
const courts = require('../src/services/courtService');
let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }
const ADMIN = { id: '00000000-0000-4000-8000-0000000000c1', full_name: 'BTC thử', role: 'admin' };
const OTHER = { id: '00000000-0000-4000-8000-0000000000c2', full_name: 'BTC giải khác', role: 'user' };

describe('Số hiệu sân (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, OTHER]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  test('đặt số hiệu → trận trả courtLabels, thông báo lỗi dùng số hiệu; trùng thì từ chối; BTC giải khác bị chặn', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'court-labels', name: 'Giải số hiệu sân', startsAt: new Date(Date.now() - 3600_000).toISOString(), courts: 3 });
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);

    const saved = await svc.updateTournament(pool, ADMIN, t.id, { courtLabels: ['5', '', 'VIP'] });
    assert.deepEqual(saved.court_labels, ['5', '', 'VIP']);

    const [x, y] = await matchSvc.listMatches(pool, t.id);
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    assert.deepEqual((await matchSvc.getMatch(pool, x.id)).courtLabels, ['5', '', 'VIP']);
    await assert.rejects(courts.callMatch(pool, ADMIN, y.id, { court: 1 }), (e) => e.code === 'COURT_BUSY' && /Sân 5 /.test(e.message));

    await assert.rejects(svc.updateTournament(pool, ADMIN, t.id, { courtLabels: ['2', '', ''] }), (e) => e.status === 422, 'sân 1 tên "2" trùng sân 2');
    await assert.rejects(svc.updateTournament(pool, ADMIN, t.id, { courts: 6 }), (e) => e.status === 422, 'thêm sân 5 trùng số hiệu "5" của sân 1');
    await assert.rejects(svc.updateTournament(pool, OTHER, t.id, { courtLabels: ['9'] }), (e) => e.status === 403 || e.status === 404);
    assert.deepEqual((await matchSvc.getMatch(pool, x.id)).courtLabels, ['5', '', 'VIP'], 'lần đổi lỗi không ghi gì');
  });
});
