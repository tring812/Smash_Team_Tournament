'use strict';
/**
 * Đổi giờ khai mạc → lưới lịch sân dời theo: chỉ đổi giờ thì dời các khung ngày khai mạc (ngày sau giữ nguyên),
 * đổi sang ngày khác thì dời cả lịch; trận chờ dời theo khung; không đổi giờ thì không dời; tràn sang ngày sau → 409.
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
const slots = require('../src/services/slotService');

const ADMIN = { id: '00000000-0000-4000-8000-0000000000e1', full_name: 'Admin', role: 'admin' };
const MIN = 60_000;
const DAY = 86_400_000;

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

describe('Đổi giờ khai mạc dời lưới lịch (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let t;
  /** @type {any} */ let match;
  // 08:00 giờ Việt Nam, 7 ngày tới; ngày 2 bắt đầu 00:20 (để thử tràn khung sang ngày sau).
  const d = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  const start = new Date(`${d}T08:00:00+07:00`);
  const day2 = new Date(start.getTime() + DAY - (7 * 60 + 40) * MIN); // 00:20 hôm sau
  const msOf = (x) => new Date(x).getTime();
  const times = async () => (await slots.listSlots(pool, t.id)).map((s) => msOf(s.startsAt));

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ADMIN.id, ADMIN.full_name, ADMIN.role]);
    t = await svc.createTournament(pool, ADMIN, { slug: 'shift-cup', name: 'Shift Cup', startsAt: start.toISOString(), courts: 2 });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi'].map((n) => ({ player1Name: n })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    await slots.createSlots(pool, ADMIN, t.id, { count: 3, minutes: 15, kind: 'play' });
    await slots.createSlots(pool, ADMIN, t.id, { count: 2, minutes: 15, kind: 'play', startAt: day2.toISOString() });
    const [s0] = await slots.listSlots(pool, t.id);
    match = (await matchSvc.listMatches(pool, t.id))[0];
    await slots.placeMatch(pool, ADMIN, match.id, { slotId: s0.id, court: 1 });
  });
  after(async () => { await pool?.end(); });

  test('chỉ đổi giờ: khung ngày khai mạc dời cùng khoảng, ngày sau giữ nguyên, trận chờ dời theo', async () => {
    const before = await times();
    const later = new Date(start.getTime() + 90 * MIN);
    const r = await svc.updateTournament(pool, ADMIN, t.id, { startsAt: later.toISOString() });
    assert.equal(r.shiftedSlots, 3);
    const now = await times();
    assert.deepEqual(now.slice(0, 3), before.slice(0, 3).map((x) => x + 90 * MIN));
    assert.deepEqual(now.slice(3), before.slice(3), 'ngày 2 không đổi');
    assert.equal(now[0], later.getTime(), 'khung đầu bắt đầu lúc khai mạc');
    assert.equal(msOf((await matchSvc.getMatch(pool, match.id)).scheduledAt), later.getTime());
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).find((e) => e.action === 'tournament_update' && e.details.shiftedSlots);
    assert.equal(ev.details.shiftedSlots, 3);
  });

  test('lưu lại cùng giờ khai mạc (form gửi kèm startsAt) → không dời gì', async () => {
    const before = await times();
    const cur = (await pool.query('SELECT starts_at FROM tournaments WHERE id = $1', [t.id])).rows[0].starts_at;
    const r = await svc.updateTournament(pool, ADMIN, t.id, { startsAt: new Date(cur).toISOString(), name: 'Shift Cup 2' });
    assert.equal(r.shiftedSlots, 0);
    assert.deepEqual(await times(), before);
  });

  test('dời giờ làm khung ngày khai mạc chồng lên ngày sau → 409 SLOT_OVERLAP, không đổi gì', async () => {
    const before = await times();
    const late = new Date(`${d}T23:50:00+07:00`);
    await rejectsWith(svc.updateTournament(pool, ADMIN, t.id, { startsAt: late.toISOString() }), 409, 'SLOT_OVERLAP');
    assert.deepEqual(await times(), before);
  });

  test('đổi sang ngày khác: dời toàn bộ lịch', async () => {
    const before = await times();
    const cur = msOf(before[0]);
    const r = await svc.updateTournament(pool, ADMIN, t.id, { startsAt: new Date(cur + 2 * DAY).toISOString() });
    assert.equal(r.shiftedSlots, 5);
    assert.deepEqual(await times(), before.map((x) => x + 2 * DAY));
    assert.equal(msOf((await matchSvc.getMatch(pool, match.id)).scheduledAt), cur + 2 * DAY);
  });
});
