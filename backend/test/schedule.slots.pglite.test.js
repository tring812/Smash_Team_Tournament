'use strict';
/**
 * Lưới lịch sân trên PGlite: thêm khung, đặt trận vào ô (chặn trùng VĐV, đổi chỗ), sửa giờ / độ dài khung dời
 * các khung sau trong ngày, xoá khung kéo lên, trận đã gọi không bị dời, quyền, nhật ký, migration lịch cũ.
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
const courts = require('../src/services/courtService');
const slots = require('../src/services/slotService');

const ADMIN = { id: '00000000-0000-4000-8000-0000000000d1', full_name: 'Admin', role: 'admin' };
const OUTSIDER = { id: '00000000-0000-4000-8000-0000000000d2', full_name: 'Khách', role: 'user' };
const MIN = 60_000;

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

describe('Lưới lịch sân (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let t;
  /** @type {any[]} */ let ms;
  // 08:00 giờ Việt Nam, 7 ngày tới (cố định phút để giờ khung dễ đọc).
  const day = new Date(Date.now() + 7 * 86_400_000);
  const start = new Date(`${day.toISOString().slice(0, 10)}T08:00:00+07:00`);
  const at = (min) => new Date(start.getTime() + min * MIN).getTime();
  const msOf = (d) => new Date(d).getTime();
  /** Trận giữa hai VĐV (đơn) theo tên. */
  const pair = (x, y) => ms.find((m) => [m.a.name, m.b.name].sort().join() === [x, y].sort().join());

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const files = fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort();
    for (const f of files) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    for (const u of [ADMIN, OUTSIDER]) {
      await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
    }
    t = await svc.createTournament(pool, ADMIN, { slug: 'grid-cup', name: 'Grid Cup', startsAt: start.toISOString(), courts: 3 });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng'].map((n) => ({ player1Name: n })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    ms = await matchSvc.listMatches(pool, t.id);
  });
  after(async () => { await pool?.end(); });

  test('thêm khung: nối từ giờ khai mạc, khung nghỉ; người ngoài BTC bị chặn', async () => {
    await rejectsWith(slots.createSlots(pool, OUTSIDER, t.id, { count: 1, minutes: 15, kind: 'play' }), 403);
    const four = await slots.createSlots(pool, ADMIN, t.id, { count: 3, minutes: 15, kind: 'play' });
    assert.deepEqual(four.map((s) => msOf(s.startsAt)), [at(0), at(15), at(30)]);
    const withBreak = await slots.createSlots(pool, ADMIN, t.id, { count: 1, minutes: 30, kind: 'break', label: 'Nghỉ trưa' });
    const last = withBreak[withBreak.length - 1];
    assert.equal(last.kind, 'break');
    assert.equal(last.label, 'Nghỉ trưa');
    assert.equal(msOf(last.startsAt), at(45));
    const all = await slots.createSlots(pool, ADMIN, t.id, { count: 1, minutes: 20, kind: 'play' });
    assert.equal(all.length, 5);
    assert.equal(msOf(all[4].startsAt), at(75));
    assert.deepEqual(await slots.listSlots(pool, t.id), all);
  });

  test('đặt trận vào ô: giờ theo khung; chặn VĐV ở hai sân cùng khung, khung nghỉ, sân vượt số sân', async () => {
    const [s0, s1, , brk] = await slots.listSlots(pool, t.id);
    await rejectsWith(slots.placeMatch(pool, OUTSIDER, pair('An', 'Bình').id, { slotId: s0.id, court: 1 }), 403);
    await slots.placeMatch(pool, ADMIN, pair('An', 'Bình').id, { slotId: s0.id, court: 1 });
    const placed = await matchSvc.getMatch(pool, pair('An', 'Bình').id);
    assert.equal(placed.slotId, s0.id);
    assert.equal(placed.court, 1);
    assert.equal(placed.status, 'scheduled');
    assert.equal(msOf(placed.scheduledAt), at(0));
    assert.equal(placed.slotMinutes, 15);
    await rejectsWith(slots.placeMatch(pool, ADMIN, pair('An', 'Chi').id, { slotId: s0.id, court: 2 }), 409, 'PLAYER_TAKEN');
    await rejectsWith(slots.placeMatch(pool, ADMIN, pair('An', 'Chi').id, { slotId: brk.id, court: 2 }), 422);
    await rejectsWith(slots.placeMatch(pool, ADMIN, pair('An', 'Chi').id, { slotId: s0.id, court: 4 }), 422);
    await slots.placeMatch(pool, ADMIN, pair('Chi', 'Dũng').id, { slotId: s0.id, court: 2 });
    await slots.placeMatch(pool, ADMIN, pair('An', 'Chi').id, { slotId: s1.id, court: 1 });
  });

  test('đặt vào ô đã có trận chờ → hai trận đổi chỗ; gỡ khỏi lưới về "Chưa xếp"', async () => {
    const [s0, , s2] = await slots.listSlots(pool, t.id);
    // An–Bình (khung 0, sân 1) vào ô của Chi–Dũng (khung 0, sân 2) → hai trận đổi sân.
    const out = await slots.placeMatch(pool, ADMIN, pair('An', 'Bình').id, { slotId: s0.id, court: 2 });
    assert.equal(out.matchIds.length, 2);
    const ab = await matchSvc.getMatch(pool, pair('An', 'Bình').id);
    const cd = await matchSvc.getMatch(pool, pair('Chi', 'Dũng').id);
    assert.deepEqual([ab.slotId, ab.court], [s0.id, 2]);
    assert.deepEqual([cd.slotId, cd.court, msOf(cd.scheduledAt)], [s0.id, 1, at(0)]);
    // Bình–Chi (chưa có ô) vào ô của Chi–Dũng → Bình đang ở sân 2 cùng khung → bị chặn, không đổi gì.
    await rejectsWith(slots.placeMatch(pool, ADMIN, pair('Bình', 'Chi').id, { slotId: s0.id, court: 1 }), 409, 'PLAYER_TAKEN');
    await slots.placeMatch(pool, ADMIN, pair('Bình', 'Dũng').id, { slotId: s2.id, court: 3 });
    await slots.placeMatch(pool, ADMIN, pair('An', 'Dũng').id, { slotId: s2.id, court: 3 });
    assert.equal((await matchSvc.getMatch(pool, pair('Bình', 'Dũng').id)).slotId, null);
    await slots.placeMatch(pool, ADMIN, pair('An', 'Dũng').id, { slotId: null });
    const off = await matchSvc.getMatch(pool, pair('An', 'Dũng').id);
    assert.deepEqual([off.slotId, off.court, off.scheduledAt, off.status], [null, null, null, 'pending']);
    await slots.placeMatch(pool, ADMIN, pair('Bình', 'Dũng').id, { slotId: s2.id, court: 3 });
  });

  test('sửa giờ bắt đầu: khung này và các khung sau trong ngày dời cùng khoảng, trận dời theo', async () => {
    const [, s1] = await slots.listSlots(pool, t.id);
    await rejectsWith(slots.updateSlot(pool, OUTSIDER, s1.id, { minutes: 20 }), 403);
    const after = (await slots.updateSlot(pool, ADMIN, s1.id, { startAt: new Date(at(25)).toISOString() })).slots;
    assert.deepEqual(after.map((s) => msOf(s.startsAt)), [at(0), at(25), at(40), at(55), at(85)]);
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('An', 'Chi').id)).scheduledAt), at(25));
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('Bình', 'Dũng').id)).scheduledAt), at(40));
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('An', 'Bình').id)).scheduledAt), at(0), 'khung trước không đổi');
    assert.equal((await matchSvc.getMatch(pool, pair('Chi', 'Dũng').id)).court, 1);
    // Kéo khung 1 về trước khi khung 0 kết thúc → chồng giờ.
    await rejectsWith(slots.updateSlot(pool, ADMIN, s1.id, { startAt: new Date(at(10)).toISOString() }), 409, 'SLOT_OVERLAP');
    // Kéo lên sát khung 0 → mọi khung sau lên theo.
    const back = (await slots.updateSlot(pool, ADMIN, s1.id, { startAt: new Date(at(15)).toISOString() })).slots;
    assert.deepEqual(back.map((s) => msOf(s.startsAt)), [at(0), at(15), at(30), at(45), at(75)]);
  });

  test('sửa độ dài: các khung sau dời theo phần chênh; thời lượng trận theo khung', async () => {
    const [s0] = await slots.listSlots(pool, t.id);
    const out = (await slots.updateSlot(pool, ADMIN, s0.id, { minutes: 20 })).slots;
    assert.deepEqual(out.map((s) => msOf(s.startsAt)), [at(0), at(20), at(35), at(50), at(80)]);
    assert.equal((await matchSvc.getMatch(pool, pair('An', 'Bình').id)).slotMinutes, 20);
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('An', 'Chi').id)).scheduledAt), at(20));
    await slots.updateSlot(pool, ADMIN, s0.id, { minutes: 15 });
  });

  test('chèn khung sau một khung → các khung sau lùi; xoá khung trống → kéo lên; khung có trận không xoá được', async () => {
    const [s0, s1] = await slots.listSlots(pool, t.id);
    const ins = await slots.createSlots(pool, ADMIN, t.id, { afterSlotId: s1.id, count: 1, minutes: 10, kind: 'play' });
    assert.deepEqual(ins.map((s) => msOf(s.startsAt)), [at(0), at(15), at(30), at(40), at(55), at(85)]);
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('Bình', 'Dũng').id)).scheduledAt), at(40));
    await rejectsWith(slots.deleteSlot(pool, ADMIN, s0.id), 409, 'SLOT_NOT_EMPTY');
    await rejectsWith(slots.deleteSlot(pool, OUTSIDER, ins[2].id), 403);
    const del = (await slots.deleteSlot(pool, ADMIN, ins[2].id)).slots;
    assert.deepEqual(del.map((s) => msOf(s.startsAt)), [at(0), at(15), at(30), at(45), at(75)]);
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('Bình', 'Dũng').id)).scheduledAt), at(30));
    // Đổi khung có trận thành khung nghỉ → chặn.
    await rejectsWith(slots.updateSlot(pool, ADMIN, s0.id, { kind: 'break' }), 409, 'SLOT_NOT_EMPTY');
  });

  test('trận đã gọi vào sân: giữ giờ khi khung dời, không đổi ô được; vẫn ở ô cũ dù gọi sang sân khác', async () => {
    const [s0, s1] = await slots.listSlots(pool, t.id);
    const cd = pair('Chi', 'Dũng');
    await courts.callMatch(pool, ADMIN, cd.id, { court: 3 });
    await slots.updateSlot(pool, ADMIN, s0.id, { startAt: new Date(at(5)).toISOString() });
    const called = await matchSvc.getMatch(pool, cd.id);
    assert.equal(msOf(called.scheduledAt), at(0), 'trận đã gọi giữ giờ đã ghi');
    assert.equal(called.court, 3);
    assert.equal(called.plannedCourt, 1, 'ô trên lưới vẫn là sân 1');
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('An', 'Bình').id)).scheduledAt), at(5), 'trận chờ cùng khung dời theo');
    assert.equal(msOf((await matchSvc.getMatch(pool, pair('An', 'Chi').id)).scheduledAt), at(20), 'khung sau dời theo');
    await rejectsWith(slots.placeMatch(pool, ADMIN, cd.id, { slotId: s1.id, court: 2 }), 409, 'MATCH_NOT_WAITING');
    // Ô (khung 0, sân 1) vẫn thuộc trận đã gọi → không đặt trận khác đè lên.
    await rejectsWith(slots.placeMatch(pool, ADMIN, pair('An', 'Dũng').id, { slotId: s0.id, court: 1 }), 409, 'CELL_TAKEN');
    await courts.uncallMatch(pool, ADMIN, cd.id);
  });

  test('nhật ký ghi slot_edit và match_place', async () => {
    const { rows } = await pool.query(
      `SELECT action, count(*)::int AS n FROM tournament_events WHERE tournament_id = $1 AND action IN ('slot_edit', 'match_place') GROUP BY action`,
      [t.id],
    );
    const n = Object.fromEntries(rows.map((r) => [r.action, r.n]));
    assert.ok(n.slot_edit >= 8);
    assert.ok(n.match_place >= 7);
  });

  test('migration 020 chạy lại được và chuyển lịch cũ (giờ không thuộc khung nào) thành khung', async () => {
    const legacy = await svc.createTournament(pool, ADMIN, { slug: 'legacy-cup', name: 'Legacy Cup', startsAt: start.toISOString(), courts: 2 });
    const cat = await categorySvc.createCategory(pool, ADMIN, legacy.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi'].map((n) => ({ player1Name: n })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    const [m1, m2] = await matchSvc.listMatches(pool, legacy.id);
    await courts.moveMatch(pool, ADMIN, m1.id, { court: 1, scheduledAt: new Date(at(0)).toISOString() });
    await courts.moveMatch(pool, ADMIN, m2.id, { court: 1, scheduledAt: new Date(at(40)).toISOString() });
    assert.equal((await matchSvc.getMatch(pool, m1.id)).slotId, null, 'chưa có khung trùng giờ → ngoài lưới');
    await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', '020_schedule_slots.sql'), 'utf8'));
    const made = await slots.listSlots(pool, legacy.id);
    assert.deepEqual(made.map((s) => [msOf(s.startsAt), s.minutes]), [[at(0), 30], [at(40), 30]]);
    assert.equal((await matchSvc.getMatch(pool, m1.id)).slotId, made[0].id);
    assert.equal((await matchSvc.getMatch(pool, m2.id)).slotId, made[1].id);
    // Dời bằng API cũ: bỏ giờ → ra khỏi lưới; vào đúng giờ một khung → trận vào khung đó.
    await courts.moveMatch(pool, ADMIN, m2.id, { court: null, scheduledAt: null });
    assert.equal((await matchSvc.getMatch(pool, m2.id)).slotId, null);
    await courts.moveMatch(pool, ADMIN, m1.id, { court: 2, scheduledAt: new Date(at(40)).toISOString() });
    assert.equal((await matchSvc.getMatch(pool, m1.id)).slotId, made[1].id);
    // Giảm số sân xuống 1 → trận chờ ở sân 2 được gỡ khỏi khung (xoá khung được, không mồ côi).
    await svc.updateTournament(pool, ADMIN, legacy.id, { courts: 1 });
    const afterReduce = await matchSvc.getMatch(pool, m1.id);
    assert.equal(afterReduce.status, 'pending');
    assert.equal(afterReduce.court, null);
    assert.equal(afterReduce.slotId, null);
    assert.equal(afterReduce.scheduledAt, null);
    await slots.deleteSlot(pool, ADMIN, made[1].id);
  });

  test('moveMatch cập nhật slot_minutes theo khung mới và deleteSlot xoá được khung chỉ còn trận đã huỷ', async () => {
    const t2 = await svc.createTournament(pool, ADMIN, { slug: 'slot-sync-cup', name: 'Slot Sync', startsAt: start.toISOString(), courts: 2 });
    const cat2 = await categorySvc.createCategory(pool, ADMIN, t2.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    const entries = await entrySvc.addEntries(pool, ADMIN, cat2.id, ['An', 'Bình', 'Chi'].map((n) => ({ player1Name: n })));
    await svc.drawGroups(pool, ADMIN, cat2.id);
    const [m1] = await matchSvc.listMatches(pool, t2.id);
    await slots.createSlots(pool, ADMIN, t2.id, { startAt: new Date(at(0)).toISOString(), count: 1, minutes: 45, kind: 'play' });
    await slots.createSlots(pool, ADMIN, t2.id, { startAt: new Date(at(60)).toISOString(), count: 1, minutes: 20, kind: 'play' });
    const [longSlot, shortSlot] = await slots.listSlots(pool, t2.id);
    await slots.placeMatch(pool, ADMIN, m1.id, { slotId: longSlot.id, court: 1 });
    assert.equal((await pool.query('SELECT slot_minutes FROM matches WHERE id = $1', [m1.id])).rows[0].slot_minutes, 45);
    await courts.moveMatch(pool, ADMIN, m1.id, { court: 1, scheduledAt: shortSlot.startsAt });
    const moved = (await pool.query('SELECT slot_id, slot_minutes FROM matches WHERE id = $1', [m1.id])).rows[0];
    assert.equal(moved.slot_id, shortSlot.id);
    assert.equal(moved.slot_minutes, 20);
    await courts.moveMatch(pool, ADMIN, m1.id, { court: 1, scheduledAt: new Date(at(120)).toISOString() });
    const offGrid = (await pool.query('SELECT slot_id, slot_minutes FROM matches WHERE id = $1', [m1.id])).rows[0];
    assert.equal(offGrid.slot_id, null);
    assert.equal(offGrid.slot_minutes, null);
    // Đặt lại vào shortSlot rồi truất quyền 1 VĐV của trận → trận bị huỷ, vẫn xoá được khung trống.
    await courts.moveMatch(pool, ADMIN, m1.id, { court: 1, scheduledAt: shortSlot.startsAt });
    const dqId = entries.find((e) => e.id === m1.a?.id || e.id === m1.b?.id)?.id ?? entries[0].id;
    await entrySvc.disqualifyEntry(pool, ADMIN, dqId, 'Test huỷ');
    await slots.deleteSlot(pool, ADMIN, shortSlot.id);
  });
});
