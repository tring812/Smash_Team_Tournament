'use strict';
/** Người vừa là VĐV vừa là trọng tài: gắn hồ sơ VĐV ↔ tài khoản, kiểm tra "người bận" xét cả hai vai. */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('../src/services/tournamentService');
const categorySvc = require('../src/services/categoryService');
const entrySvc = require('../src/services/entryService');
const matchSvc = require('../src/services/matchService');
const athleteSvc = require('../src/services/athleteService');
const courts = require('../src/services/courtService');
const slots = require('../src/services/slotService');
let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }
const ADMIN = { id: '00000000-0000-4000-8000-0000000000e1', full_name: 'BTC thử', role: 'admin' };
const U = { id: '00000000-0000-4000-8000-0000000000e2', full_name: 'An (trọng tài)', role: 'user' };
const R = { id: '00000000-0000-4000-8000-0000000000e3', full_name: 'Trọng tài khác', role: 'user' };
const OUT = { id: '00000000-0000-4000-8000-0000000000e4', full_name: 'Người ngoài', role: 'user' };

/** @param {Promise<unknown>} p @param {number} status @param {string} [code] */
async function rejectsWith(p, status, code) {
  await assert.rejects(p, (e) => e.status === status && (!code || e.code === code));
}

describe('VĐV kiêm trọng tài (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  let sequence = 0;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, U, R, OUT]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  /**
   * Giải 3 sân, 6 đội đơn một bảng. `an` = hồ sơ VĐV "An" (gắn với tài khoản U), `withAn` = một trận của An,
   * `other` = trận không có An, `other2` = trận khác không chung VĐV với `other` và không có An.
   */
  async function fixture() {
    const t = await svc.createTournament(pool, ADMIN, { slug: `ath-ref-${++sequence}`, name: 'Giải thử kiêm nhiệm', startsAt: new Date(Date.now() - 3600_000).toISOString(), courts: 3 });
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    for (const u of [U, R]) await svc.upsertStaff(pool, ADMIN, t.id, { userId: u.id, role: 'referee' });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    const an = (await pool.query(`SELECT id FROM athletes WHERE tournament_id = $1 AND full_name = 'An'`, [t.id])).rows[0].id;
    const all = await matchSvc.listMatches(pool, t.id);
    const hasAn = (m) => [m.a.name, m.b.name].includes('An');
    const ids = (m) => [m.a.id, m.b.id];
    const withAn = all.find(hasAn);
    const other = all.find((m) => !hasAn(m) && !ids(m).some((e) => ids(withAn).includes(e)));
    const other2 = all.find((m) => !hasAn(m) && ![...ids(withAn), ...ids(other)].some((e) => ids(m).includes(e)));
    return { t, an, withAn, other, other2 };
  }

  test('gắn VĐV ↔ tài khoản: chỉ tài khoản của giải, mỗi tài khoản một VĐV, BTC giải khác bị chặn', async () => {
    const { t, an } = await fixture();
    await rejectsWith(athleteSvc.updateAthlete(pool, ADMIN, an, { userId: OUT.id }), 422);
    await rejectsWith(athleteSvc.updateAthlete(pool, OUT, an, { userId: U.id }), 403);
    await athleteSvc.updateAthlete(pool, ADMIN, an, { userId: U.id });
    const listed = (await athleteSvc.listAthletes(pool, ADMIN, t.id)).find((a) => a.id === an);
    assert.equal(listed.user_id, U.id);
    assert.equal(listed.user_name, U.full_name);
    const binh = (await pool.query(`SELECT id FROM athletes WHERE tournament_id = $1 AND full_name = 'Bình'`, [t.id])).rows[0].id;
    await rejectsWith(athleteSvc.updateAthlete(pool, ADMIN, binh, { userId: U.id }), 409, 'ATHLETE_DUPLICATE');
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).find((e) => e.action === 'athlete_update');
    assert.deepEqual(ev.details.fields, ['userId']);
  });

  test('gọi trận của VĐV đang cầm còi sân khác → PLAYER_BUSY', async () => {
    const { an, withAn, other } = await fixture();
    await athleteSvc.updateAthlete(pool, ADMIN, an, { userId: U.id });
    await courts.callMatch(pool, ADMIN, other.id, { court: 1, refereeUserId: U.id });
    await rejectsWith(courts.callMatch(pool, ADMIN, withAn.id, { court: 2 }), 409, 'PLAYER_BUSY');
  });

  test('gán trọng tài đang thi đấu / là VĐV của chính trận → REFEREE_BUSY', async () => {
    const { an, withAn, other } = await fixture();
    await athleteSvc.updateAthlete(pool, ADMIN, an, { userId: U.id });
    await rejectsWith(courts.callMatch(pool, ADMIN, withAn.id, { court: 1, refereeUserId: U.id }), 409, 'REFEREE_BUSY');
    await courts.callMatch(pool, ADMIN, withAn.id, { court: 1, refereeUserId: R.id });
    await rejectsWith(courts.callMatch(pool, ADMIN, other.id, { court: 2, refereeUserId: U.id }), 409, 'REFEREE_BUSY');
  });

  test('xếp lịch: VĐV thi đấu và cầm còi cùng khung giờ bị chặn ở cả hai chiều', async () => {
    const { t, an, withAn, other, other2 } = await fixture();
    await athleteSvc.updateAthlete(pool, ADMIN, an, { userId: U.id });
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const [s1, s2] = await slots.createSlots(pool, ADMIN, t.id, { startAt: start, count: 2, minutes: 20, kind: 'play' });
    await matchSvc.assignReferee(pool, ADMIN, other.id, U.id);
    await slots.placeMatch(pool, ADMIN, other.id, { slotId: s1.id, court: 1 });
    await rejectsWith(slots.placeMatch(pool, ADMIN, withAn.id, { slotId: s1.id, court: 2 }), 409, 'PLAYER_TAKEN');
    await slots.placeMatch(pool, ADMIN, withAn.id, { slotId: s2.id, court: 2 });
    await matchSvc.assignReferee(pool, ADMIN, other2.id, U.id);
    await rejectsWith(slots.placeMatch(pool, ADMIN, other2.id, { slotId: s2.id, court: 3 }), 409, 'REFEREE_TAKEN');
  });

  test('điều phối sân: không gợi ý trận của chính trọng tài sân; VĐV đang cầm còi hiện là bận', async () => {
    const { t, an, withAn, other } = await fixture();
    await athleteSvc.updateAthlete(pool, ADMIN, an, { userId: U.id });
    await courts.setCourtReferee(pool, ADMIN, t.id, 1, U.id);
    let b = await courts.courtBoard(pool, ADMIN, t.id);
    const suggested = b.queue.find((q) => q.match.id === b.courts[0].suggestionId)?.match;
    assert.ok(suggested && ![suggested.a?.name, suggested.b?.name].includes('An'), 'sân 1 (An cầm còi) không gợi ý trận của An');
    await courts.callMatch(pool, ADMIN, other.id, { court: 1 });
    b = await courts.courtBoard(pool, ADMIN, t.id);
    const q = b.queue.find((x) => x.match.id === withAn.id);
    assert.deepEqual(q.busyWith, [{ name: 'An', court: 1 }]);
  });
});
