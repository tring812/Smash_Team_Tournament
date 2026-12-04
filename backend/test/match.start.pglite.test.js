'use strict';
/** Bắt đầu trận nhận sân độc quyền; chỉ giải phóng sân khi xác nhận hoàn thành hoặc bỏ cuộc. */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('../src/services/tournamentService');
const categorySvc = require('../src/services/categoryService');
const entrySvc = require('../src/services/entryService');
const matchSvc = require('../src/services/matchService');
const courts = require('../src/services/courtService');
const rallies = require('../src/services/rallyService');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }
const ADMIN = { id: '00000000-0000-4000-8000-0000000000a1', full_name: 'Admin thử nghiệm', role: 'admin' };
const REF = { id: '00000000-0000-4000-8000-0000000000a2', full_name: 'Trọng tài thử nghiệm', role: 'user' };
const OTHER = { id: '00000000-0000-4000-8000-0000000000a3', full_name: 'Người ngoài', role: 'user' };
async function rejectsWith(promise, code, status = 409) {
  await assert.rejects(promise, (err) => err.status === status && err.code === code);
}

describe('Bắt đầu và hoàn thành trận (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  let sequence = 0;
  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const u of [ADMIN, REF, OTHER]) await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
  });
  after(async () => { await pool?.end(); });

  async function fixture(assignToRef = true) {
    const t = await svc.createTournament(pool, ADMIN, { slug: `start-${++sequence}`, name: 'Giải thử bắt đầu trận', startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), courts: 2 });
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: REF.id, role: 'referee' });
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, ['An', 'Bình', 'Chi', 'Dũng'].map((player1Name) => ({ player1Name })));
    await svc.drawGroups(pool, ADMIN, cat.id);
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'published' });
    const matches = await matchSvc.listMatches(pool, t.id);
    const a = matches[0];
    const b = matches.find((m) => ![a.a.id, a.b.id].includes(m.a.id) && ![a.a.id, a.b.id].includes(m.b.id));
    if (assignToRef) {
      await matchSvc.assignReferee(pool, ADMIN, a.id, REF.id);
      if (b) await matchSvc.assignReferee(pool, ADMIN, b.id, REF.id);
      return { t, cat, a: await matchSvc.getMatch(pool, a.id), b: b ? await matchSvc.getMatch(pool, b.id) : b };
    }
    return { t, cat, a, b };
  }
  async function assign(mid, court) {
    await courts.moveMatch(pool, ADMIN, mid, { court });
    return matchSvc.getMatch(pool, mid);
  }
  async function start(mid, viewer = ADMIN) {
    const m = await matchSvc.getMatch(pool, mid);
    await matchSvc.startMatch(pool, viewer, mid, { version: m.version });
    return matchSvc.getMatch(pool, mid);
  }

  test('chọn người giao trực tiếp tự chuyển trận sang live, không cần API bắt đầu', async () => {
    const { a } = await fixture();
    const m = await assign(a.id, 1);
    await rejectsWith(rallies.undoRally(pool, ADMIN, m.id, 1), 'NOTHING_TO_UNDO');
    const first = await rallies.addRally(pool, ADMIN, m.id, { type: 'start', server: 'a1', expectedSeq: 1 });
    assert.equal(first.tournament_started, true, 'lần chọn giao đầu báo thay đổi trạng thái giải cho SSE');
    const fresh = await matchSvc.getMatch(pool, m.id);
    assert.equal(fresh.status, 'live');
    assert.equal(fresh.version, m.version + 1);
    assert.ok(fresh.courtSince);
    const point = await rallies.addRally(pool, ADMIN, m.id, { type: 'point', side: 'a', expectedSeq: 2 });
    assert.equal(point.tournament_started, false, 'các điểm tiếp theo chỉ cập nhật trận');
    assert.deepEqual((await matchSvc.getMatch(pool, m.id)).games, [[1, 0]]);
  });

  test('nhập tỉ số trực tiếp không có sân vẫn được, giữ cách dùng cũ', async () => {
    const { a } = await fixture();
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'save', version: a.version, games: [[2, 1]] });
    const m = await matchSvc.getMatch(pool, a.id);
    assert.equal(m.status, 'live');
    assert.equal(m.court, null);
    assert.deepEqual(m.games, [[2, 1]]);
  });

  for (const mode of ['score', 'rally']) {
    test(`tự nhận sân qua ${mode}: chặn sân bận, không lưu điểm/biên bản`, async () => {
      const { a, b } = await fixture();
      await assign(b.id, 1);
      await courts.callMatch(pool, ADMIN, a.id, { court: 1 });
      const before = await matchSvc.getMatch(pool, b.id);
      await rejectsWith(mode === 'score'
        ? matchSvc.recordScore(pool, ADMIN, b.id, { action: 'save', version: before.version, games: [[1, 0]] })
        : rallies.addRally(pool, ADMIN, b.id, { type: 'start', server: 'a1', expectedSeq: 1 }), 'COURT_BUSY');
      assert.deepEqual(await matchSvc.getMatch(pool, b.id), before);
      assert.deepEqual(await rallies.listRallies(pool, b.id), []);
    });
  }

  test('tự nhận sân kiểm tra VĐV khác nội dung cả khi chưa có sân', async () => {
    const { t, a } = await fixture();
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'XD', name: 'Đôi nam nữ', isDoubles: true, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, [{ player1Name: 'Hoa', player2Name: a.a.name }, { player1Name: 'Lan', player2Name: 'Mai' }]);
    await svc.drawGroups(pool, ADMIN, cat.id);
    let b = (await matchSvc.listMatches(pool, t.id)).find((m) => m.category.id === cat.id);
    await matchSvc.assignReferee(pool, ADMIN, b.id, REF.id);
    b = await matchSvc.getMatch(pool, b.id);
    await courts.callMatch(pool, ADMIN, a.id, { court: 1 });
    await rejectsWith(matchSvc.recordScore(pool, ADMIN, b.id, { action: 'save', version: b.version, games: [[1, 0]] }), 'PLAYER_BUSY');
    await rejectsWith(rallies.addRally(pool, ADMIN, b.id, { type: 'start', server: 'a1', receiver: 'b1', expectedSeq: 1 }), 'PLAYER_BUSY');
    assert.equal((await matchSvc.getMatch(pool, b.id)).status, 'pending');
  });

  test('tỉ số sai hoặc phiên bản cũ không tự chuyển live hay giữ sân', async () => {
    const { a } = await fixture();
    const before = await assign(a.id, 1);
    await rejectsWith(matchSvc.recordScore(pool, ADMIN, a.id, { action: 'save', version: before.version - 1, games: [[1, 0]] }), 'VERSION_CONFLICT');
    await rejectsWith(matchSvc.recordScore(pool, ADMIN, a.id, { action: 'save', version: before.version, games: [[25, 0]] }), 'VALIDATION_FAILED', 422);
    assert.deepEqual(await matchSvc.getMatch(pool, a.id), before);
  });

  test('hai lượt ghi điểm trực tiếp cùng sân chỉ một lượt được nhận sân', async () => {
    const { a, b } = await fixture();
    const first = await assign(a.id, 1);
    const second = await assign(b.id, 1);
    const results = await Promise.allSettled([first, second].map((m) => matchSvc.recordScore(pool, ADMIN, m.id, { action: 'save', version: m.version, games: [[1, 0]] })));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'COURT_BUSY');
  });

  test('API bắt đầu cũ chỉ giữ tương thích: chưa có sân vẫn báo lỗi', async () => {
    const { a } = await fixture();
    await rejectsWith(start(a.id), 'COURT_REQUIRED');
    assert.equal((await matchSvc.getMatch(pool, a.id)).status, 'pending');
  });

  test('sân rảnh: bắt đầu được dù chưa gọi; giữ giờ dự kiến và chưa tạo pha cầu', async () => {
    const { t, a } = await fixture();
    const before = await assign(a.id, 1);
    const m = await start(a.id);
    assert.equal(m.status, 'live');
    assert.equal(m.version, before.version + 1);
    assert.equal(m.scheduledAt, before.scheduledAt);
    assert.ok(m.courtSince);
    assert.equal(m.referee.id, REF.id);
    assert.deepEqual(m.games, []);
    assert.deepEqual(await rallies.listRallies(pool, a.id), []);
    assert.equal((await svc.getTournament(pool, t.slug, ADMIN)).status, 'ongoing');
    assert.ok((await svc.listEvents(pool, ADMIN, t.id)).some((e) => e.action === 'start_match'));
  });

  test('trận đã được BTC gọi vào sân có thể bắt đầu, giữ thời điểm gọi', async () => {
    const { a } = await fixture();
    await courts.callMatch(pool, ADMIN, a.id, { court: 1 });
    const before = await matchSvc.getMatch(pool, a.id);
    const m = await start(a.id);
    assert.deepEqual(m.courtSince, before.courtSince);
  });

  for (const mode of ['called', 'live']) {
    test(`chặn bắt đầu ở sân có trận ${mode === 'live' ? 'đang đánh' : 'đã gọi'}`, async () => {
      const { a, b } = await fixture();
      await assign(b.id, 1);
      await courts.callMatch(pool, ADMIN, a.id, { court: 1 });
      if (mode === 'live') await start(a.id);
      await rejectsWith(start(b.id), 'COURT_BUSY');
      assert.equal((await matchSvc.getMatch(pool, b.id)).status, 'pending');
    });
  }

  test('chặn VĐV đang ở nội dung khác dù sân mới trống', async () => {
    const { t, a } = await fixture();
    const cat = await categorySvc.createCategory(pool, ADMIN, t.id, { code: 'XD', name: 'Đôi nam nữ', isDoubles: true, groupCount: 1 });
    await entrySvc.addEntries(pool, ADMIN, cat.id, [
      { player1Name: 'Hoa', player2Name: a.a.name }, { player1Name: 'Lan', player2Name: 'Mai' },
    ]);
    await svc.drawGroups(pool, ADMIN, cat.id);
    let b = (await matchSvc.listMatches(pool, t.id)).find((m) => m.category.id === cat.id);
    await matchSvc.assignReferee(pool, ADMIN, b.id, REF.id);
    b = await matchSvc.getMatch(pool, b.id);
    await assign(a.id, 1);
    await assign(b.id, 2);
    await start(a.id);
    await rejectsWith(start(b.id), 'PLAYER_BUSY');
  });

  test('đủ điểm chưa giải phóng sân; hoàn thành hợp lệ mới cho trận khác bắt đầu', async () => {
    const { a, b } = await fixture();
    await assign(a.id, 1);
    await assign(b.id, 1);
    let m = await start(a.id);
    await rejectsWith(matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: m.version, games: [[1, 0]] }), 'VALIDATION_FAILED', 422);
    await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'save', version: m.version, games: [[21, 0], [21, 0]] });
    await rejectsWith(start(b.id), 'COURT_BUSY');
    m = await matchSvc.getMatch(pool, m.id);
    await matchSvc.recordScore(pool, ADMIN, m.id, { action: 'finish', version: m.version, games: m.games });
    assert.equal((await start(b.id)).status, 'live');
  });

  test('hai yêu cầu nhận cùng sân chỉ có một yêu cầu thành công', async () => {
    const { a, b } = await fixture();
    await assign(a.id, 1);
    await assign(b.id, 1);
    const results = await Promise.allSettled([start(a.id), start(b.id)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'COURT_BUSY');
  });

  test('quyền: người ngoài, trọng tài chưa được phân công và trọng tài khác phân công không được bắt đầu', async () => {
    const { t, a } = await fixture(false);
    await courts.callMatch(pool, ADMIN, a.id, { court: 1 });
    await rejectsWith(start(a.id, OTHER), 'FORBIDDEN', 403);
    await rejectsWith(start(a.id, REF), 'FORBIDDEN', 403);
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: OTHER.id, role: 'referee' });
    await matchSvc.assignReferee(pool, ADMIN, a.id, OTHER.id);
    await rejectsWith(start(a.id, REF), 'FORBIDDEN', 403);
    assert.equal((await start(a.id, OTHER)).status, 'live');
  });

  test('trọng tài chỉ điều khiển trận sau khi BTC gọi vào sân; BTC không bị chặn', async () => {
    const { a, b } = await fixture();
    const m = await assign(a.id, 1);
    // Chưa gọi (dù đã có sân dự kiến): mọi thao tác điều khiển trận của trọng tài bị chặn, không đổi gì.
    await rejectsWith(start(a.id, REF), 'MATCH_NOT_CALLED');
    await rejectsWith(rallies.addRally(pool, REF, a.id, { type: 'start', server: 'a1', expectedSeq: 1 }), 'MATCH_NOT_CALLED');
    await rejectsWith(matchSvc.recordScore(pool, REF, a.id, { action: 'save', version: m.version, games: [[1, 0]] }), 'MATCH_NOT_CALLED');
    await rejectsWith(matchSvc.recordScore(pool, REF, a.id, { action: 'walkover', version: m.version, walkoverWinner: 'a' }), 'MATCH_NOT_CALLED');
    assert.deepEqual(await matchSvc.getMatch(pool, a.id), m);
    assert.deepEqual(await rallies.listRallies(pool, a.id), []);
    // BTC gọi vào sân → trọng tài chọn giao cầu, cộng điểm được.
    await courts.callMatch(pool, ADMIN, a.id, { court: 1 });
    await rallies.addRally(pool, REF, a.id, { type: 'start', server: 'a1', expectedSeq: 1 });
    await rallies.addRally(pool, REF, a.id, { type: 'point', side: 'a', expectedSeq: 2 });
    const live = await matchSvc.getMatch(pool, a.id);
    assert.equal(live.status, 'live');
    assert.deepEqual(live.games, [[1, 0]]);
    // Rút về (huỷ gọi) → trọng tài lại bị chặn; BTC vẫn bắt đầu thẳng được trận chưa gọi.
    const other = await assign(b.id, 2);
    await rejectsWith(start(other.id, REF), 'MATCH_NOT_CALLED');
    assert.equal((await start(other.id, ADMIN)).status, 'live');
  });

  test('phiên bản cũ và giải đã kết thúc không được bắt đầu', async () => {
    const { t, a } = await fixture();
    const m = await assign(a.id, 1);
    await rejectsWith(matchSvc.startMatch(pool, ADMIN, a.id, { version: m.version - 1 }), 'VERSION_CONFLICT');
    await svc.updateTournament(pool, ADMIN, t.id, { status: 'completed' });
    await rejectsWith(start(a.id), 'TOURNAMENT_CLOSED');
  });

  test('giữ luồng xử bỏ cuộc trước khi bắt đầu, không nhận sân', async () => {
    const { a } = await fixture();
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'walkover', version: a.version, walkoverWinner: 'a' });
    assert.equal((await matchSvc.getMatch(pool, a.id)).status, 'walkover');
  });

  test('bỏ cuộc bỏ qua tỉ số client gửi kèm, giữ tỉ số đã ghi trên server', async () => {
    const { a } = await fixture();
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'save', version: a.version, games: [[5, 3]] });
    const live = await matchSvc.getMatch(pool, a.id);
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'walkover', version: live.version, walkoverWinner: 'b', games: [[99, 0], [99, 0]] });
    const m = await matchSvc.getMatch(pool, a.id);
    assert.equal(m.status, 'walkover');
    assert.equal(m.winner, 'b');
    assert.deepEqual(m.games, [[5, 3]]);
  });

  test('mở lại W.O. chưa ra sân → về hàng chờ; W.O. đã có điểm → về đang đánh', async () => {
    const { a, b } = await fixture();
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'walkover', version: a.version, walkoverWinner: 'a' });
    const reopened = await matchSvc.reopenMatch(pool, ADMIN, a.id);
    assert.equal(reopened.status, 'pending', 'chưa xếp lịch → chờ xếp, không chiếm VĐV / sân');
    assert.equal(reopened.winner_entry_id, null);
    // VĐV của trận vừa mở lại không bị coi là đang thi đấu.
    const other = await assign(b.id, 1);
    assert.equal((await start(other.id)).status, 'live');

    const fresh = await matchSvc.getMatch(pool, a.id);
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'save', version: fresh.version, games: [[4, 2]] });
    const live = await matchSvc.getMatch(pool, a.id);
    await matchSvc.recordScore(pool, ADMIN, a.id, { action: 'walkover', version: live.version, walkoverWinner: 'b' });
    assert.equal((await matchSvc.reopenMatch(pool, ADMIN, a.id)).status, 'live');
  });
});
