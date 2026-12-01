'use strict';
/**
 * Quy trình BTC — các ràng buộc vận hành:
 *  - đặt trận loại trực tiếp trên lưới phải theo thứ tự vòng (BRACKET_ORDER);
 *  - đổi trạng thái giải: không Kết thúc khi còn trận đang đánh / đã gọi, không về Nháp khi đã gọi / nhập điểm;
 *  - giảm số sân: trận chờ ở sân bị bỏ về "Chưa xếp" (không còn khung giờ mà không có sân);
 *  - bốc lại / đổi bảng bị chặn khi còn trận đã gọi vào sân (MATCH_CALLED);
 *  - truất quyền theo đội cùng quy tắc với truất quyền theo VĐV.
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

const ADMIN = { id: '00000000-0000-4000-8000-0000000000e1', full_name: 'Admin', role: 'admin' };
const WIN_A = [[21, 4], [21, 5]];
const MIN = 60_000;

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

describe('quy trình BTC (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  const day = new Date(Date.now() + 7 * 86_400_000);
  const start = new Date(`${day.toISOString().slice(0, 10)}T08:00:00+07:00`);
  let n = 0;

  /** Giải mới (slot_minutes 30) + nội dung + đội. */
  async function setup({ courtsCount = 3, format = 'groups', groupCount = 1, names = ['An', 'Bình', 'Chi', 'Dũng'] } = {}) {
    n += 1;
    const t = await svc.createTournament(pool, ADMIN, { slug: `bto-${n}`, name: `BTC ${n}`, startsAt: start.toISOString(), courts: courtsCount });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount, format });
    await entrySvc.addEntries(pool, ADMIN, cat.id, names.map((x) => ({ player1Name: x })));
    return { t, cat };
  }

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const files = fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort();
    for (const f of files) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ADMIN.id, ADMIN.full_name, ADMIN.role]);
  });
  after(async () => { await pool?.end(); });

  test('lưới lịch sân: không đặt trận vòng sau trước / sát trận dẫn vào, không đặt trận dẫn vào sau trận vòng sau', async () => {
    const { t, cat } = await setup({ format: 'knockout' });
    await svc.drawGroups(pool, ADMIN, cat.id); // loại trực tiếp: bốc thăm = tạo nhánh 4 đội
    const s = await slots.createSlots(pool, ADMIN, t.id, { count: 4, minutes: 30, kind: 'play' });
    const br = await matchSvc.getBracket(pool, cat.id);
    const [sf1, sf2] = br.rounds[0].matches;
    const fin = br.rounds[1].matches[0];
    assert.equal(new Date(s[0].startsAt).getTime(), start.getTime());

    await slots.placeMatch(pool, ADMIN, sf1.id, { slotId: s[0].id, court: 1 });
    await slots.placeMatch(pool, ADMIN, sf2.id, { slotId: s[0].id, court: 2 });
    // Cùng khung với bán kết, hoặc ngay khung sau (chưa nghỉ 1 khung) → chặn.
    await rejectsWith(slots.placeMatch(pool, ADMIN, fin.id, { slotId: s[0].id, court: 3 }), 409, 'BRACKET_ORDER');
    await rejectsWith(slots.placeMatch(pool, ADMIN, fin.id, { slotId: s[1].id, court: 1 }), 409, 'BRACKET_ORDER');
    assert.equal((await matchSvc.getMatch(pool, fin.id)).slotId, null, 'lỗi không để lại ô dở dang');
    await slots.placeMatch(pool, ADMIN, fin.id, { slotId: s[2].id, court: 1 });
    // Bán kết dời ra sau chung kết → chặn.
    await rejectsWith(slots.placeMatch(pool, ADMIN, sf1.id, { slotId: s[3].id, court: 1 }), 409, 'BRACKET_ORDER');
    // Đổi chỗ chung kết với bán kết (ô đã có trận chờ) cũng phải theo thứ tự.
    await rejectsWith(slots.placeMatch(pool, ADMIN, fin.id, { slotId: s[0].id, court: 1 }), 409, 'BRACKET_ORDER');
    const after1 = await matchSvc.getMatch(pool, sf1.id);
    assert.equal(after1.slotId, s[0].id, 'giao dịch bị huỷ → bán kết vẫn ở ô cũ');
  });

  test('trạng thái giải: Kết thúc bị chặn khi còn trận đã gọi / đang đánh; về Nháp bị chặn khi đã gọi / có điểm', async () => {
    const { t, cat } = await setup();
    await svc.drawGroups(pool, ADMIN, cat.id);
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    const [m1, m2] = await matchSvc.listMatches(pool, t.id);
    await courts.callMatch(pool, ADMIN, m1.id, { court: 1 });
    await rejectsWith(svc.updateTournament(pool, ADMIN, t.id, { status: 'completed' }), 409, 'MATCHES_IN_PROGRESS');
    await rejectsWith(svc.updateTournament(pool, ADMIN, t.id, { status: 'draft' }), 409, 'TOURNAMENT_STARTED');
    // Rút về: chưa ai đánh → về Nháp được, rồi công bố lại.
    await courts.uncallMatch(pool, ADMIN, m1.id);
    assert.equal((await svc.updateTournament(pool, ADMIN, t.id, { status: 'draft' })).status, 'draft');
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    // Có trận đang đánh → không Kết thúc; xác nhận xong → Kết thúc được, nhưng không về Nháp nữa.
    const cur = await matchSvc.getMatch(pool, m2.id);
    await matchSvc.recordScore(pool, ADMIN, m2.id, { action: 'save', version: cur.version, games: [[5, 3]] });
    await rejectsWith(svc.updateTournament(pool, ADMIN, t.id, { status: 'completed' }), 409, 'MATCHES_IN_PROGRESS');
    const live = await matchSvc.getMatch(pool, m2.id);
    await matchSvc.recordScore(pool, ADMIN, m2.id, { action: 'finish', version: live.version, games: WIN_A });
    assert.equal((await svc.updateTournament(pool, ADMIN, t.id, { status: 'completed' })).status, 'completed');
    await rejectsWith(svc.updateTournament(pool, ADMIN, t.id, { status: 'draft' }), 409, 'TOURNAMENT_STARTED');
    // Mở lại giải (Đã kết thúc → Đang diễn ra) vẫn được.
    assert.equal((await svc.updateTournament(pool, ADMIN, t.id, { status: 'ongoing' })).status, 'ongoing');
  });

  test('giảm số sân: trận chờ ở sân bị bỏ về "Chưa xếp"; trận ở sân còn lại giữ nguyên', async () => {
    const { t, cat } = await setup({ courtsCount: 3 });
    await svc.drawGroups(pool, ADMIN, cat.id);
    const [s0] = await slots.createSlots(pool, ADMIN, t.id, { count: 1, minutes: 30, kind: 'play' });
    const ms = await matchSvc.listMatches(pool, t.id);
    // Hai trận không chung VĐV cùng khung: An–Bình / Chi–Dũng (vòng 1 của bảng 4 đội).
    const [x, y] = ms.filter((m) => m.round === 1);
    await slots.placeMatch(pool, ADMIN, x.id, { slotId: s0.id, court: 1 });
    await slots.placeMatch(pool, ADMIN, y.id, { slotId: s0.id, court: 3 });
    const out = await svc.updateTournament(pool, ADMIN, t.id, { courts: 2 });
    assert.equal(out.unplacedMatches, 1);
    const gone = await matchSvc.getMatch(pool, y.id);
    assert.deepEqual([gone.slotId, gone.court, gone.scheduledAt, gone.status], [null, null, null, 'pending']);
    const kept = await matchSvc.getMatch(pool, x.id);
    assert.deepEqual([kept.slotId, kept.court, kept.status], [s0.id, 1, 'scheduled']);
    const ev = (await svc.listEvents(pool, ADMIN, t.id)).find((e) => e.action === 'tournament_update');
    assert.equal(ev.details.unplacedMatches, 1);
  });

  test('bốc thăm lại / đổi bảng bị chặn khi còn trận đã gọi vào sân', async () => {
    const { t, cat } = await setup({ groupCount: 2 });
    await svc.drawGroups(pool, ADMIN, cat.id);
    const [m] = await matchSvc.listMatches(pool, t.id);
    await courts.callMatch(pool, ADMIN, m.id, { court: 2 });
    await rejectsWith(svc.drawGroups(pool, ADMIN, cat.id), 409, 'MATCH_CALLED');
    const groups = await svc.groupStandings(pool, cat.id);
    const [a, b] = groups.map((g) => g.standings[0].entryId);
    await rejectsWith(entrySvc.swapEntries(pool, ADMIN, cat.id, a, b), 409, 'MATCH_CALLED');
    assert.ok((await matchSvc.getMatch(pool, m.id)).calledAt, 'trận đã gọi vẫn còn');
    await courts.uncallMatch(pool, ADMIN, m.id);
    assert.equal((await svc.drawGroups(pool, ADMIN, cat.id)).redraw, true);

    // Nhánh (nội dung loại trực tiếp): bốc lại cũng bị chặn.
    const ko = await setup({ format: 'knockout' });
    await svc.drawGroups(pool, ADMIN, ko.cat.id);
    const [sf] = (await matchSvc.getBracket(pool, ko.cat.id)).rounds[0].matches;
    await courts.callMatch(pool, ADMIN, sf.id, { court: 1 });
    await rejectsWith(svc.drawGroups(pool, ADMIN, ko.cat.id), 409, 'MATCH_CALLED');
  });

  test('truất quyền theo đội: được trước bốc thăm (đội ra khỏi bảng); đội đã bị loại khỏi nhánh → ENTRY_ELIMINATED', async () => {
    const { cat } = await setup({ names: ['An', 'Bình', 'Chi', 'Dũng', 'Em'] });
    const entries = await svc.listEntries(pool, cat.id);
    const em = entries.find((e) => e.name === 'Em');
    await entrySvc.disqualifyEntry(pool, ADMIN, em.id, 'Bỏ thi');
    await rejectsWith(entrySvc.disqualifyEntry(pool, ADMIN, em.id, 'Lặp lại'), 409, 'ALREADY_DISQUALIFIED');
    const draw = await svc.drawGroups(pool, ADMIN, cat.id);
    assert.equal(draw.groups[0].size, 4, 'đội bị truất quyền không vào bảng');

    const ko = await setup({ format: 'knockout' });
    await svc.drawGroups(pool, ADMIN, ko.cat.id);
    const [sf] = (await matchSvc.getBracket(pool, ko.cat.id)).rounds[0].matches;
    const m = await matchSvc.getMatch(pool, sf.id);
    await matchSvc.recordScore(pool, ADMIN, sf.id, { action: 'finish', version: m.version, games: WIN_A });
    await rejectsWith(entrySvc.disqualifyEntry(pool, ADMIN, m.b.id, 'Sau khi thua'), 409, 'ENTRY_ELIMINATED');
    // Đội thắng vẫn còn trận ở chung kết → truất quyền được.
    const out = await entrySvc.disqualifyEntry(pool, ADMIN, m.a.id, 'Vi phạm');
    assert.equal(out.entryId, m.a.id);
  });

  test('đặt trận vòng bảng không bị ràng buộc thứ tự nhánh', async () => {
    const { t, cat } = await setup();
    await svc.drawGroups(pool, ADMIN, cat.id);
    const s = await slots.createSlots(pool, ADMIN, t.id, { count: 2, minutes: 30, kind: 'play' });
    const ms = await matchSvc.listMatches(pool, t.id);
    await slots.placeMatch(pool, ADMIN, ms[0].id, { slotId: s[1].id, court: 1 });
    await slots.placeMatch(pool, ADMIN, ms[ms.length - 1].id, { slotId: s[0].id, court: 1 });
    assert.equal(new Date((await matchSvc.getMatch(pool, ms[0].id)).scheduledAt).getTime(), start.getTime() + 30 * MIN);
  });
});
