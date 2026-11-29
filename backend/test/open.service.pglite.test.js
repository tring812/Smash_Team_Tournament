'use strict';
/**
 * Test service layer cho giải mở rộng trên PGlite (Postgres WASM trong bộ nhớ) — không cần cài Postgres.
 * Tự skip nếu chưa cài devDependency @electric-sql/pglite.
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
const { beginMatch } = require('./support/match');

const ADMIN = { id: '00000000-0000-4000-8000-0000000000a1', full_name: 'Admin', role: 'admin' };
const REF = { id: '00000000-0000-4000-8000-0000000000a2', full_name: 'Trọng tài', role: 'user' };

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}
const win = (side) => (side === 'a' ? [[21, 10], [21, 10]] : [[10, 21], [10, 21]]);
const future = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

describe('giải mở rộng (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let t;
  /** @type {any} */ let cat;

  before(async () => {
    // eslint-disable-next-line global-require
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    for (const u of [ADMIN, REF]) {
      await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
    }
    t = await svc.createTournament(pool, ADMIN, { slug: 'open-cup', name: 'Smash Open Cup', startsAt: future(7), courts: 4 });
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: REF.id, role: 'referee' });
    cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2, advancePerGroup: 2 });
    const clubs = ['Smash Team', 'Smash Team', 'Cầu Lông Q7', 'Cầu Lông Q7', '', '', '', ''];
    await entrySvc.addEntries(pool, ADMIN, cat.id, clubs.map((club, i) => ({ player1Name: `VĐV ${i + 1}`, club })));
  });
  after(async () => { await pool?.end(); });

  const groupsOf = async () => (await svc.groupStandings(pool, cat.id)).map((g) => g.standings.map((r) => r.entryId));

  test('bốc thăm ngẫu nhiên: 2 bảng × 4, tách CLB, có lot, ghi nhật ký', async () => {
    const r = await svc.drawGroups(pool, ADMIN, cat.id);
    assert.equal(r.redraw, false);
    assert.equal(r.matchCount, 12);
    const entries = await svc.listEntries(pool, cat.id);
    for (const club of ['Smash Team', 'Cầu Lông Q7']) {
      const gs = entries.filter((e) => e.club === club).map((e) => e.group_name);
      assert.notEqual(gs[0], gs[1], `${club} bị xếp chung bảng`);
    }
    assert.ok(entries.every((e) => e.draw_lot >= 1));
    const ev = await svc.listEvents(pool, ADMIN, t.id);
    assert.equal(ev[0].action, 'draw');
  });

  test('bốc lại → cách chia khác lần trước', async () => {
    for (let i = 0; i < 3; i += 1) {
      const before = (await groupsOf()).map((g) => [...g].sort().join()).sort().join('|');
      const r = await svc.drawGroups(pool, ADMIN, cat.id);
      assert.equal(r.redraw, true);
      const now = (await groupsOf()).map((g) => [...g].sort().join()).sort().join('|');
      assert.notEqual(now, before);
    }
  });

  test('đổi chỗ 2 đội giữa 2 bảng → sinh lại vòng tròn', async () => {
    const [ga, gb] = await groupsOf();
    await entrySvc.swapEntries(pool, ADMIN, cat.id, ga[0], gb[0]);
    const [na, nb] = await groupsOf();
    assert.ok(na.includes(gb[0]) && nb.includes(ga[0]));
    const ms = await matchSvc.listMatches(pool, t.id, { categoryId: cat.id });
    assert.equal(ms.length, 12);
    await rejectsWith(entrySvc.swapEntries(pool, ADMIN, cat.id, na[0], na[1]), 422);
  });

  test('sửa VĐV trước khi thi đấu', async () => {
    const [ga] = await groupsOf();
    const e = await entrySvc.updateEntry(pool, ADMIN, ga[0], { player1Name: 'VĐV Thay Thế', club: 'Khách mời' });
    assert.equal(e.name, 'VĐV Thay Thế');
  });

  test('xếp lịch vòng bảng: chặn giờ đã qua; nhánh bắt buộc giờ', async () => {
    await rejectsWith(svc.scheduleTournament(pool, ADMIN, t.id, { stage: 'group', startAt: '2020-01-01T08:00:00+07:00' }), 422);
    await rejectsWith(svc.scheduleTournament(pool, ADMIN, t.id, { stage: 'knockout' }), 422);
    const r = await svc.scheduleTournament(pool, ADMIN, t.id, { stage: 'group' });
    assert.equal(r.scheduled, 12);
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
  });

  test('truất quyền ở vòng bảng: giữ trận đã chốt, huỷ các trận còn lại và khôi phục được', async () => {
    const [ga] = await groupsOf();
    const ms = (await matchSvc.listMatches(pool, t.id, { categoryId: cat.id })).filter((m) => m.groupName === 'A');
    const victim = ga[0];
    const pending = ms.find((m) => m.a.id === victim || m.b.id === victim);
    const played = await beginMatch(pool, ADMIN, REF, pending);
    await matchSvc.recordScore(pool, REF, played.id, { action: 'finish', version: played.version, games: win('a') });

    const r = await entrySvc.disqualifyEntry(pool, ADMIN, victim, 'Sai danh tính VĐV');
    assert.equal(r.cancelledMatches, 2);
    const groupA = (await svc.groupStandings(pool, cat.id))[0];
    const dqRow = groupA.standings.find((s) => s.entryId === victim);
    assert.equal(dqRow.disqualified, true);
    assert.equal(dqRow.rank, null);
    const opponent = played.a.id === victim ? played.b : played.a;
    const row = groupA.standings.find((s) => s.entryId === opponent.id);
    assert.equal(row.played, 1);
    assert.equal(row.won, Number(played.a.id === opponent.id));
    assert.equal((await matchSvc.getMatch(pool, played.id)).status, 'finished');
    const cancelled = (await matchSvc.listMatches(pool, t.id, { categoryId: cat.id })).filter((m) => m.status === 'cancelled');
    assert.equal(cancelled.length, 2);
    await rejectsWith(matchSvc.recordScore(pool, REF, cancelled[0].id, { action: 'save', version: cancelled[0].version, games: [[1, 0]] }), 409, 'MATCH_CANCELLED');

    const back = await entrySvc.reinstateEntry(pool, ADMIN, victim);
    assert.equal(back.restoredMatches, 2);
    const restored = await matchSvc.getMatch(pool, played.id);
    assert.equal(restored.status, 'finished');
    await entrySvc.disqualifyEntry(pool, ADMIN, victim, 'Sai danh tính VĐV');
  });

  test('hết vòng bảng → nhánh; xếp cả nhánh 1 lần; truất quyền ở nhánh → walkover', async () => {
    for (const m of await matchSvc.listMatches(pool, t.id, { categoryId: cat.id })) {
      if (!['scheduled', 'pending'].includes(m.status)) continue;
      const started = await beginMatch(pool, ADMIN, ADMIN, m);
      await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: started.version, games: win('a') });
    }
    const ko = await svc.generateKnockout(pool, ADMIN, cat.id);
    assert.equal(ko.qualifiers, 4);
    const sch = await svc.scheduleTournament(pool, ADMIN, t.id, { stage: 'knockout', startAt: future(14), courts: 2, slotMinutes: 40 });
    assert.equal(sch.scheduled, 3); // 2 bán kết + chung kết (chưa biết đội) xếp luôn
    const br = await matchSvc.getBracket(pool, cat.id);
    const [sf1, sf2] = br.rounds[0].matches;
    const fin = br.rounds[1].matches[0];
    assert.ok(new Date(fin.scheduledAt) - new Date(sf1.scheduledAt) >= 2 * 40 * 60_000);

    await entrySvc.disqualifyEntry(pool, ADMIN, sf1.a.id, 'Vắng mặt');
    const s1 = await matchSvc.getMatch(pool, sf1.id);
    assert.equal(s1.status, 'walkover');
    assert.equal(s1.winner, 'b');
    const f = await matchSvc.getMatch(pool, fin.id);
    assert.equal(f.a.id, sf1.b.id);

    // Truất quyền bán kết 2 → đối thủ đi tiếp; chung kết đủ 2 đội, vẫn giữ lịch đã xếp.
    await entrySvc.disqualifyEntry(pool, ADMIN, sf2.a.id, 'Vi phạm điều lệ');
    const s2 = await matchSvc.getMatch(pool, sf2.id);
    assert.equal(s2.status, 'walkover');
    const f2 = await matchSvc.getMatch(pool, fin.id);
    assert.equal(f2.status, 'scheduled');
    assert.ok(f2.a && f2.b);
  });
});

describe('xếp lịch giữa vòng bảng và loại trực tiếp (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;

  before(async () => {
    // eslint-disable-next-line global-require
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ADMIN.id, ADMIN.full_name, ADMIN.role]);
  });
  after(async () => { await pool?.end(); });

  /** Kiểm tra mọi cặp trận đã xếp không trùng sân cùng khung giờ và không trùng VĐV trong ±slotMinutes. */
  function assertNoScheduleOverlap(matches, slotMinutes) {
    const slotMs = slotMinutes * 60_000;
    const scheduled = matches.filter((m) => m.scheduledAt && !['cancelled', 'bye'].includes(m.status));
    const namesOf = (m) => [m.a, m.b].filter(Boolean).flatMap((side) => side.players.map((p) => p.athleteId ?? p.name));
    for (let i = 0; i < scheduled.length; i += 1) {
      for (let j = i + 1; j < scheduled.length; j += 1) {
        const x = scheduled[i];
        const y = scheduled[j];
        const diff = Math.abs(new Date(x.scheduledAt).getTime() - new Date(y.scheduledAt).getTime());
        if (diff >= slotMs) continue;
        assert.notEqual(x.court, y.court, `Trùng sân ${x.court} lúc ${x.scheduledAt} giữa ${x.stage} và ${y.stage}`);
        const px = new Set(namesOf(x));
        for (const p of namesOf(y)) {
          assert.ok(!px.has(p), `VĐV ${p} trùng lịch lúc ${x.scheduledAt} và ${y.scheduledAt}`);
        }
      }
    }
  }

  test('không trùng sân, giờ và VĐV khi một nội dung đã sang nhánh còn nội dung khác đang vòng bảng', async () => {
    const t = await svc.createTournament(pool, ADMIN, {
      slug: 'cross-stage', name: 'Giải Chéo Giai Đoạn', startsAt: future(7), courts: 1, slotMinutes: 20,
    });
    const ms = await categorySvc.createCategory(pool, ADMIN, t.id, {
      code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1, advancePerGroup: 2,
    });
    const xd = await categorySvc.createCategory(pool, ADMIN, t.id, {
      code: 'XD', name: 'Đơn mở rộng', isDoubles: false, groupCount: 1, advancePerGroup: 2,
    });
    await entrySvc.addEntries(pool, ADMIN, ms.id, [
      { player1Name: 'VĐV Chung' }, { player1Name: 'Nam 2' }, { player1Name: 'Nam 3' },
    ]);
    await entrySvc.addEntries(pool, ADMIN, xd.id, [
      { player1Name: 'VĐV Chung' }, { player1Name: 'Mở 2' }, { player1Name: 'Mở 3' },
    ]);
    await svc.drawGroups(pool, ADMIN, ms.id);
    await svc.drawGroups(pool, ADMIN, xd.id);

    // Hoàn tất vòng bảng MS và tạo nhánh; XD vẫn đang ở vòng bảng.
    for (const m of await matchSvc.listMatches(pool, t.id, { categoryId: ms.id })) {
      const started = await beginMatch(pool, ADMIN, ADMIN, m);
      await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: started.version, games: win('a') });
    }
    await svc.generateKnockout(pool, ADMIN, ms.id);

    const sameStart = future(10);
    // 1) Xếp nhánh trước rồi xếp vòng bảng cùng giờ bắt đầu trên giải 1 sân.
    await svc.scheduleTournament(pool, ADMIN, t.id, { stage: 'knockout', startAt: sameStart });
    await svc.scheduleTournament(pool, ADMIN, t.id, { stage: 'group', startAt: sameStart });
    assertNoScheduleOverlap(await matchSvc.listMatches(pool, t.id), 20);

    // 2) Xếp lại theo chiều ngược lại (vòng bảng trước rồi nhánh cùng giờ) trên giải 2 sân cũng không trùng sân hay VĐV Chung.
    const t2 = await svc.createTournament(pool, ADMIN, {
      slug: 'cross-stage-2', name: 'Giải 2 Sân', startsAt: future(7), courts: 2, slotMinutes: 20,
    });
    const c1 = await categorySvc.createCategory(pool, ADMIN, t2.id, {
      code: 'C1', name: 'Nội dung 1', isDoubles: false, groupCount: 1, advancePerGroup: 2,
    });
    const c2 = await categorySvc.createCategory(pool, ADMIN, t2.id, {
      code: 'C2', name: 'Nội dung 2', isDoubles: false, groupCount: 1, advancePerGroup: 2,
    });
    await entrySvc.addEntries(pool, ADMIN, c1.id, [
      { player1Name: 'VĐV Chung' }, { player1Name: 'A2' }, { player1Name: 'A3' },
    ]);
    await entrySvc.addEntries(pool, ADMIN, c2.id, [
      { player1Name: 'VĐV Chung' }, { player1Name: 'B2' }, { player1Name: 'B3' },
    ]);
    await svc.drawGroups(pool, ADMIN, c1.id);
    await svc.drawGroups(pool, ADMIN, c2.id);
    for (const m of await matchSvc.listMatches(pool, t2.id, { categoryId: c1.id })) {
      const started = await beginMatch(pool, ADMIN, ADMIN, m);
      await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: started.version, games: win('a') });
    }
    await svc.generateKnockout(pool, ADMIN, c1.id);

    await svc.scheduleTournament(pool, ADMIN, t2.id, { stage: 'group', startAt: sameStart });
    await svc.scheduleTournament(pool, ADMIN, t2.id, { stage: 'knockout', startAt: sameStart });
    assertNoScheduleOverlap(await matchSvc.listMatches(pool, t2.id), 20);
  });
});
