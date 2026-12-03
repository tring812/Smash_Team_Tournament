'use strict';
/** Trọng tài báo BTC: VĐV đã được gọi ra sân nhưng chưa có mặt. */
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
const ADMIN = { id: '00000000-0000-4000-8000-0000000000f1', full_name: 'BTC thử', role: 'admin' };
const REF = { id: '00000000-0000-4000-8000-0000000000f2', full_name: 'Trọng tài sân 1', role: 'user' };
const OTHER = { id: '00000000-0000-4000-8000-0000000000f3', full_name: 'Trọng tài khác', role: 'user' };

/** @param {Promise<unknown>} p @param {number} status @param {string} [code] */
async function rejectsWith(p, status, code) {
  await assert.rejects(p, (e) => e.status === status && (!code || e.code === code));
}

describe('Báo VĐV chưa vào sân (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  let sequence = 0;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, REF, OTHER]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  async function fixture() {
    const t = await svc.createTournament(pool, ADMIN, { slug: `no-show-${++sequence}`, name: 'Giải thử vắng mặt', startsAt: new Date(Date.now() - 3600_000).toISOString(), courts: 2 });
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    for (const u of [REF, OTHER]) await svc.upsertStaff(pool, ADMIN, t.id, { userId: u.id, role: 'referee' });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, REF.id);
    const [m] = await matchSvc.listMatches(pool, t.id);
    return { t, m };
  }

  test('chỉ người chấm của trận hoặc BTC báo được; trận phải đã gọi, chưa bắt đầu; có ghi nhật ký', async () => {
    const { t, m } = await fixture();
    await rejectsWith(matchSvc.reportNoShow(pool, ADMIN, m.id, { side: 'a' }), 409, 'NOT_CALLED');
    await courts.callMatch(pool, ADMIN, m.id, { court: 1 });
    await rejectsWith(matchSvc.reportNoShow(pool, OTHER, m.id, { side: 'a' }), 403);
    await matchSvc.reportNoShow(pool, REF, m.id, { side: 'b' });
    const got = await matchSvc.getMatch(pool, m.id);
    assert.equal(got.noShow?.side, 'b');
    assert.ok(got.noShow.at);
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).find((e) => e.action === 'no_show_report');
    assert.equal(ev?.details.side, 'b');
  });

  test('cờ tự xoá khi trận bắt đầu, khi rút về và khi gọi lại', async () => {
    const { m } = await fixture();
    await courts.callMatch(pool, ADMIN, m.id, { court: 1 });
    await matchSvc.reportNoShow(pool, REF, m.id, { side: 'a' });
    await courts.callMatch(pool, ADMIN, m.id, { court: 1 }); // gọi lại
    assert.equal((await matchSvc.getMatch(pool, m.id)).noShow, null);
    await matchSvc.reportNoShow(pool, REF, m.id, { side: 'both' });
    await courts.uncallMatch(pool, ADMIN, m.id);
    assert.equal((await matchSvc.getMatch(pool, m.id)).noShow, null);
    await courts.callMatch(pool, ADMIN, m.id, { court: 1 });
    await matchSvc.reportNoShow(pool, REF, m.id, { side: 'a' });
    await matchSvc.startMatch(pool, REF, m.id, { version: (await matchSvc.getMatch(pool, m.id)).version });
    assert.equal((await matchSvc.getMatch(pool, m.id)).noShow, null);
    await rejectsWith(matchSvc.reportNoShow(pool, REF, m.id, { side: 'a' }), 409, 'MATCH_ALREADY_STARTED');
  });
});
