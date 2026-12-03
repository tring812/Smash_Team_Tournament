'use strict';
/** Migration 027: trận lơ lửng (có giờ, không gắn ô) được gắn vào ô trùng giờ, không thì về "Chưa xếp". */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('../src/services/tournamentService');
const categorySvc = require('../src/services/categoryService');
const entrySvc = require('../src/services/entryService');
const matchSvc = require('../src/services/matchService');
const slots = require('../src/services/slotService');
let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }
const ADMIN = { id: '00000000-0000-4000-8000-0000000000c1', full_name: 'BTC thử', role: 'admin' };

describe('Migration 027 trận lơ lửng (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  let pool;
  const file = path.join(__dirname, '..', 'migrations', '027_floating_matches.sql');
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ADMIN.id, ADMIN.full_name, ADMIN.role]);
  });
  after(async () => { await pool?.end(); });

  test('gắn vào ô trùng giờ; không có ô thì về Chưa xếp; trận đã gọi / đã xếp không đổi', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'floating-1', name: 'Giải thử lơ lửng', startsAt: new Date(Date.now() - 3600_000).toISOString(), courts: 3 });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    const [a, b, c] = await matchSvc.listMatches(pool, t.id);
    const at = new Date(Date.now() + 86_400_000);
    at.setUTCSeconds(0, 0);
    const [s1] = await slots.createSlots(pool, ADMIN, t.id, { startAt: at.toISOString(), count: 1, minutes: 20, kind: 'play' });
    await slots.placeMatch(pool, ADMIN, c.id, { slotId: s1.id, court: 3 });
    const floatAt = async (id, when, court) => pool.query(`UPDATE matches SET slot_id = NULL, scheduled_at = $2, court = $3, status = 'scheduled' WHERE id = $1`, [id, when, court]);
    await floatAt(a.id, s1.startsAt ?? s1.starts_at, 1);
    await floatAt(b.id, new Date(at.getTime() + 7 * 60_000).toISOString(), 2);
    await pool.query(fs.readFileSync(file, 'utf8'));
    const ma = await matchSvc.getMatch(pool, a.id);
    assert.equal(ma.slotId, s1.id);
    assert.equal(ma.court, 1);
    const mb = await matchSvc.getMatch(pool, b.id);
    assert.equal(mb.slotId, null);
    assert.equal(mb.scheduledAt, null);
    assert.equal(mb.court, null);
    assert.equal(mb.status, 'pending');
    assert.equal((await matchSvc.getMatch(pool, c.id)).slotId, s1.id, 'trận đã xếp giữ nguyên');
    await pool.query(fs.readFileSync(file, 'utf8')); // chạy lại không đổi gì
    assert.equal((await matchSvc.getMatch(pool, a.id)).slotId, s1.id);
  });
});
