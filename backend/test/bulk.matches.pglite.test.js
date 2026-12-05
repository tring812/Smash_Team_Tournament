'use strict';
/** Chọn nhiều trận trên lưới: gỡ khỏi lịch / rút về hàng chờ — cả lô một giao dịch, đúng quyền. */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('../src/services/tournamentService');
const categorySvc = require('../src/services/categoryService');
const entrySvc = require('../src/services/entryService');
const matchSvc = require('../src/services/matchService');
const courts = require('../src/services/courtService');
const slots = require('../src/services/slotService');
let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }
const ADMIN = { id: '00000000-0000-4000-8000-0000000000b1', full_name: 'BTC thử', role: 'admin' };
const OTHER = { id: '00000000-0000-4000-8000-0000000000b2', full_name: 'BTC giải khác', role: 'user' };

/** @param {Promise<unknown>} p @param {number} status @param {string} [code] */
async function rejectsWith(p, status, code) {
  await assert.rejects(p, (e) => e.status === status && (!code || e.code === code));
}

describe('Thao tác hàng loạt trên lưới (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  let sequence = 0;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, OTHER]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  async function fixture() {
    const t = await svc.createTournament(pool, ADMIN, { slug: `bulk-${++sequence}`, name: 'Giải thử hàng loạt', startsAt: new Date(Date.now() - 3600_000).toISOString(), courts: 3 });
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    const all = await matchSvc.listMatches(pool, t.id);
    const ids = (m) => [m.a.id, m.b.id];
    const x = all[0];
    const y = all.find((m) => !ids(m).some((e) => ids(x).includes(e)));
    return { t, x, y };
  }

  test('gỡ nhiều trận khỏi lịch; một trận đã gọi thì cả lô không đổi và lỗi nêu trận đó', async () => {
    const { t, x, y } = await fixture();
    const [s1] = await slots.createSlots(pool, ADMIN, t.id, { startAt: new Date(Date.now() + 86_400_000).toISOString(), count: 1, minutes: 20, kind: 'play' });
    await slots.placeMatch(pool, ADMIN, x.id, { slotId: s1.id, court: 1 });
    await slots.placeMatch(pool, ADMIN, y.id, { slotId: s1.id, court: 2 });
    await courts.callMatch(pool, ADMIN, y.id, { court: 2 });
    await assert.rejects(slots.bulkMatches(pool, ADMIN, t.id, { action: 'unplace', matchIds: [x.id, y.id] }),
      (e) => e.code === 'MATCH_NOT_WAITING' && e.details.matchId === y.id && /Trận /.test(e.message));
    assert.equal((await matchSvc.getMatch(pool, x.id)).slotId, s1.id, 'rollback: trận đầu vẫn trên lưới');
    await courts.uncallMatch(pool, ADMIN, y.id);
    await slots.bulkMatches(pool, ADMIN, t.id, { action: 'unplace', matchIds: [x.id, y.id] });
    for (const id of [x.id, y.id]) {
      const m = await matchSvc.getMatch(pool, id);
      assert.equal(m.slotId, null);
      assert.equal(m.scheduledAt, null);
    }
  });

  test('rút nhiều trận đã gọi về hàng chờ, kể cả trận đã bắt đầu còn 0-0; trận đã có điểm thì chặn', async () => {
    const { t, x, y } = await fixture();
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    await courts.callMatch(pool, ADMIN, y.id, { court: 2 });
    await slots.bulkMatches(pool, ADMIN, t.id, { action: 'uncall', matchIds: [x.id, y.id] });
    assert.equal((await matchSvc.getMatch(pool, x.id)).calledAt, null);
    assert.equal((await matchSvc.getMatch(pool, y.id)).calledAt, null);
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    await matchSvc.startMatch(pool, ADMIN, x.id, { version: (await matchSvc.getMatch(pool, x.id)).version });
    await slots.bulkMatches(pool, ADMIN, t.id, { action: 'uncall', matchIds: [x.id] });
    const back = await matchSvc.getMatch(pool, x.id);
    assert.equal(back.calledAt, null);
    assert.notEqual(back.status, 'live', 'trận 0-0 về lại trạng thái chờ');
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    await matchSvc.startMatch(pool, ADMIN, x.id, { version: (await matchSvc.getMatch(pool, x.id)).version });
    await matchSvc.recordScore(pool, ADMIN, x.id, { action: 'save', version: (await matchSvc.getMatch(pool, x.id)).version, games: [[1, 0]] });
    await rejectsWith(slots.bulkMatches(pool, ADMIN, t.id, { action: 'uncall', matchIds: [x.id] }), 409, 'NOT_CALLED');
  });

  test('giải đã kết thúc: xếp lịch, chuyển sân, phân công trọng tài, thao tác hàng loạt đều bị chặn (TOURNAMENT_CLOSED)', async () => {
    const { t, x } = await fixture();
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'completed' });
    await rejectsWith(slots.bulkMatches(pool, ADMIN, t.id, { action: 'unplace', matchIds: [x.id] }), 409, 'TOURNAMENT_CLOSED');
    await rejectsWith(courts.moveMatch(pool, ADMIN, x.id, { court: 2 }), 409, 'TOURNAMENT_CLOSED');
    await rejectsWith(matchSvc.assignReferee(pool, ADMIN, x.id, null), 409, 'TOURNAMENT_CLOSED');
    await rejectsWith(slots.createSlots(pool, ADMIN, t.id, { startAt: new Date().toISOString(), count: 1, minutes: 20, kind: 'play' }), 409, 'TOURNAMENT_CLOSED');
  });

  test('BTC giải khác bị chặn; trận của giải khác bị từ chối', async () => {
    const { t, x } = await fixture();
    const other = await fixture();
    await rejectsWith(slots.bulkMatches(pool, OTHER, t.id, { action: 'unplace', matchIds: [x.id] }), 403);
    await rejectsWith(slots.bulkMatches(pool, ADMIN, t.id, { action: 'unplace', matchIds: [other.x.id] }), 404);
  });
});
