'use strict';
/** Mỗi lượt một trọng tài chỉ cầm một sân (trọng tài sân, trọng tài trận, gọi trận, xếp lịch, chốt người chấm). */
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
const ADMIN = { id: '00000000-0000-4000-8000-0000000000d1', full_name: 'BTC thử', role: 'admin' };
const A = { id: '00000000-0000-4000-8000-0000000000d2', full_name: 'Trọng tài A', role: 'user' };
const B = { id: '00000000-0000-4000-8000-0000000000d3', full_name: 'Trọng tài B', role: 'user' };

/** @param {Promise<unknown>} p @param {number} status @param {string} [code] */
async function rejectsWith(p, status, code) {
  await assert.rejects(p, (e) => e.status === status && (!code || e.code === code));
}

describe('Mỗi lượt một trọng tài một sân (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  let sequence = 0;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, A, B]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  /** Giải 3 sân, 2 trọng tài, 6 đội đơn một bảng → có các cặp trận không chung VĐV. */
  async function fixture() {
    const t = await svc.createTournament(pool, ADMIN, { slug: `ref-clash-${++sequence}`, name: 'Giải thử trọng tài', startsAt: new Date(Date.now() - 3600_000).toISOString(), courts: 3 });
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    for (const u of [A, B]) await svc.upsertStaff(pool, ADMIN, t.id, { userId: u.id, role: 'referee' });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    const all = await matchSvc.listMatches(pool, t.id);
    const ids = (m) => [m.a.id, m.b.id];
    const x = all[0];
    const y = all.find((m) => !ids(m).some((e) => ids(x).includes(e)));
    const z = all.find((m) => ![...ids(x), ...ids(y)].some((e) => ids(m).includes(e)));
    return { t, x, y, z };
  }

  test('trọng tài sân: một người một sân; "chuyển" thì rời sân cũ', async () => {
    const { t } = await fixture();
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, A.id);
    await rejectsWith(courts.setCourtReferee(pool, ADMIN, t.id, 2, A.id), 409, 'REFEREE_BUSY');
    await courts.setCourtReferee(pool, ADMIN, t.id, 2, A.id, true);
    const b = await courts.courtBoard(pool, ADMIN, t.id);
    assert.deepEqual(b.courts.filter((c) => c.referee?.id === A.id).map((c) => c.court), [2]);
    await courts.setCourtReferee(pool, ADMIN, t.id, 2, A.id); // gán lại đúng sân đang phụ trách: không lỗi
  });

  test('gọi trận: trọng tài đang chấm sân khác bị chặn (cả gán riêng lẫn theo trọng tài sân)', async () => {
    const { t, x, y, z } = await fixture();
    await courts.callMatch(pool, ADMIN, x.id, { court: 1, refereeUserId: A.id });
    await rejectsWith(courts.callMatch(pool, ADMIN, y.id, { court: 2, refereeUserId: A.id }), 409, 'REFEREE_BUSY');
    await courts.setCourtReferee(pool, ADMIN, t.id, 3, A.id);
    await rejectsWith(courts.callMatch(pool, ADMIN, z.id, { court: 3 }), 409, 'REFEREE_BUSY');
    await courts.callMatch(pool, ADMIN, y.id, { court: 2, refereeUserId: B.id });
    await rejectsWith(matchSvc.assignReferee(pool, ADMIN, y.id, A.id), 409, 'REFEREE_BUSY');
  });

  test('ra sân thì chốt người chấm: đổi trọng tài sân / chuyển sân không đổi người chấm; rút về thì lại theo sân', async () => {
    const { t, x } = await fixture();
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, A.id);
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee?.id, A.id);
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, B.id);
    await courts.moveMatch(pool, ADMIN, x.id, { court: 2 });
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee?.id, A.id, 'vẫn là người chấm đã chốt');
  });

  test('rút trận về: người chấm được chốt theo trọng tài sân thì trận lại "theo sân"', async () => {
    const { t, x } = await fixture();
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, A.id);
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    await courts.uncallMatch(pool, ADMIN, x.id);
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee, null);
  });

  test('rút trận về sau khi đã đổi trọng tài sân: trận vẫn lại "theo sân" (không giữ người chốt cũ)', async () => {
    const { t, x } = await fixture();
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, A.id);
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, B.id);
    await courts.uncallMatch(pool, ADMIN, x.id);
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee, null);
    // Gán riêng rồi gọi → rút về vẫn giữ người gán riêng.
    await matchSvc.assignReferee(pool, ADMIN, x.id, A.id);
    await courts.callMatch(pool, ADMIN, x.id, { court: 2 });
    await courts.uncallMatch(pool, ADMIN, x.id);
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee?.id, A.id);
  });

  test('BTC bắt đầu trận chưa gọi cũng chốt trọng tài sân (trọng tài thì phải chờ gọi)', async () => {
    const { t, x } = await fixture();
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, A.id);
    await courts.moveMatch(pool, ADMIN, x.id, { court: 1 });
    const m = await matchSvc.getMatch(pool, x.id);
    await rejectsWith(matchSvc.startMatch(pool, A, x.id, { version: m.version }), 409, 'MATCH_NOT_CALLED');
    await matchSvc.startMatch(pool, ADMIN, x.id, { version: m.version });
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, B.id);
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee?.id, A.id);
  });

  test('xếp lịch: cùng khung giờ, khác sân, cùng trọng tài → REFEREE_TAKEN; khác khung thì được', async () => {
    const { t, x, y } = await fixture();
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const [s1, s2] = await slots.createSlots(pool, ADMIN, t.id, { startAt: start, count: 2, minutes: 20, kind: 'play' });
    await matchSvc.assignReferee(pool, ADMIN, x.id, A.id);
    await matchSvc.assignReferee(pool, ADMIN, y.id, A.id);
    await slots.placeMatch(pool, ADMIN, x.id, { slotId: s1.id, court: 1 });
    await rejectsWith(slots.placeMatch(pool, ADMIN, y.id, { slotId: s1.id, court: 2 }), 409, 'REFEREE_TAKEN');
    await slots.placeMatch(pool, ADMIN, y.id, { slotId: s2.id, court: 2 });
    // Gán trọng tài cho trận đã xếp mà người đó đã có trận cùng khung → chặn.
    await matchSvc.assignReferee(pool, ADMIN, y.id, B.id);
    await slots.placeMatch(pool, ADMIN, y.id, { slotId: s1.id, court: 2 });
    await rejectsWith(matchSvc.assignReferee(pool, ADMIN, y.id, A.id), 409, 'REFEREE_TAKEN');
  });

  test('"Chưa có trọng tài": trận không theo trọng tài sân, chỉ BTC nhập điểm; gán người thì bỏ cờ', async () => {
    const { t, x } = await fixture();
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, A.id);
    await matchSvc.assignReferee(pool, ADMIN, x.id, null, { none: true });
    await courts.callMatch(pool, ADMIN, x.id, { court: 1 });
    let m = await matchSvc.getMatch(pool, x.id);
    assert.equal(m.referee, null);
    assert.equal(m.noReferee, true);
    await rejectsWith(matchSvc.startMatch(pool, A, x.id, { version: m.version }), 403);
    assert.ok(!(await matchSvc.refereeQueue(pool, A)).some((q) => q.id === x.id), 'không vào hàng đợi của trọng tài sân');
    // A rảnh (trận này không tính là A chấm) → gán A cho trận khác ở sân khác được.
    await matchSvc.startMatch(pool, ADMIN, x.id, { version: m.version });
    m = await matchSvc.getMatch(pool, x.id);
    assert.equal(m.referee, null, 'BTC bắt đầu cũng không chốt trọng tài sân');
    await rejectsWith(matchSvc.assignReferee(pool, ADMIN, x.id, A.id), 409, 'REFEREE_LOCKED');
    await matchSvc.assignReferee(pool, ADMIN, x.id, A.id, { force: true });
    m = await matchSvc.getMatch(pool, x.id);
    assert.equal(m.referee?.id, A.id);
    assert.equal(m.noReferee, false);
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).filter((e) => e.action === 'assign_referee');
    assert.ok(ev.some((e) => e.details.none === true));
  });

  test('trận đang đánh khoá người chấm: đổi phải xác nhận (force), giữ nguyên người thì không hỏi; có ghi nhật ký', async () => {
    const { t, x } = await fixture();
    await courts.callMatch(pool, ADMIN, x.id, { court: 1, refereeUserId: A.id });
    await matchSvc.startMatch(pool, ADMIN, x.id, { version: (await matchSvc.getMatch(pool, x.id)).version });
    await rejectsWith(matchSvc.assignReferee(pool, ADMIN, x.id, B.id), 409, 'REFEREE_LOCKED');
    await rejectsWith(matchSvc.assignReferee(pool, ADMIN, x.id, null, { none: true }), 409, 'REFEREE_LOCKED');
    await matchSvc.assignReferee(pool, ADMIN, x.id, A.id); // không đổi người → không khoá
    await matchSvc.assignReferee(pool, ADMIN, x.id, B.id, { force: true });
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee?.id, B.id);
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).find((e) => e.action === 'assign_referee' && e.details.duringMatch);
    assert.equal(ev?.details.referee, B.full_name);
  });

  test('BTC giải khác không gán được trọng tài sân', async () => {
    const { t } = await fixture();
    const other = { id: '00000000-0000-4000-8000-0000000000d9', full_name: 'BTC khác', role: 'user' };
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [other.id, other.full_name, other.role]);
    await rejectsWith(courts.setCourtReferee(pool, other, t.id, 1, A.id, true), 403);
  });

  test('migration 023: dữ liệu cũ một người nhiều sân chỉ giữ lần gán mới nhất; trận đang ở sân được chốt trọng tài', async () => {
    const { t, x } = await fixture();
    await pool.query('DROP INDEX court_referees_one_court');
    await pool.query(`INSERT INTO court_referees (tournament_id, court, user_id, assigned_at) VALUES
      ($1, 1, $2, now() - interval '2 hours'), ($1, 2, $2, now() - interval '1 hour')`, [t.id, A.id]);
    await courts.callMatch(pool, ADMIN, x.id, { court: 3, refereeUserId: B.id });
    await pool.query(`UPDATE matches SET referee_user_id = NULL, court = 2 WHERE id = $1`, [x.id]);
    await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', '023_one_court_per_referee.sql'), 'utf8'));
    const rows = (await pool.query('SELECT court FROM court_referees WHERE tournament_id = $1 AND user_id = $2', [t.id, A.id])).rows;
    assert.deepEqual(rows.map((r) => r.court), [2]);
    assert.equal((await matchSvc.getMatch(pool, x.id)).referee?.id, A.id);
    await rejectsWith(pool.query('INSERT INTO court_referees (tournament_id, court, user_id) VALUES ($1, 3, $2)', [t.id, A.id]).catch((e) => { throw Object.assign(e, { status: 409 }); }), 409);
  });
});
