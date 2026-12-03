'use strict';
/**
 * Lỗi từ đợt rà soát backend 30/11/2026 (docs/AUDIT_BACKEND_2026-11-30.md), PGlite:
 *  #1 BTC không chiếm được tài khoản không do giải của mình tạo (thêm làm trọng tài / hạ BTC xuống trọng tài).
 *  #2 Gỡ trọng tài → bỏ phân công ở các trận chưa xong.
 *  #3 Thao tác BTC còn thiếu được ghi nhật ký.
 *  #4 Mã tài khoản (player1UserId / player2UserId) từ client bị bỏ qua, không còn lỗi 500.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

const svc = require('../src/services/tournamentService');
const refs = require('../src/services/refereeService');
const users = require('../src/services/userService');
const entries = require('../src/services/entryService');
const matches = require('../src/services/matchService');
const categories = require('../src/services/categoryService');
const courts = require('../src/services/courtService');
const { schemas } = require('../src/schemas');
const { verifyPassword } = require('../src/auth');

const ADMIN = { id: '00000000-0000-4000-8000-0000000000a1', full_name: 'Admin', role: 'admin' };
const ORG_A = { id: '00000000-0000-4000-8000-0000000000a2', full_name: 'BTC A', role: 'user' };
const future = (d) => new Date(Date.now() + d * 86_400_000).toISOString();

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

describe('sửa lỗi rà soát backend 30/11/2026 (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let ta;
  const actions = async (tid) => (await pool.query(
    'SELECT action, details FROM tournament_events WHERE tournament_id = $1 ORDER BY id', [tid],
  )).rows;
  const hashOf = async (id) => (await pool.query('SELECT password_hash FROM users WHERE id = $1', [id])).rows[0].password_hash;

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    for (const u of [ADMIN, ORG_A]) {
      await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
    }
    ta = await svc.createTournament(pool, ADMIN, { slug: 'giai-audit', name: 'Giải rà soát', startsAt: future(7) });
    await svc.upsertStaff(pool, ADMIN, ta.id, { userId: ORG_A.id, role: 'organizer' });
  });
  after(async () => { await pool?.end(); });

  test('#1 tài khoản chưa thuộc giải nào: BTC thêm làm trọng tài được nhưng KHÔNG đặt lại mật khẩu được', async () => {
    const u = await users.createUser(pool, { username: 'tk.moi', fullName: 'Tài khoản mới', role: 'user', password: 'admin-dat-1' });
    await svc.upsertStaff(pool, ORG_A, ta.id, { userId: u.id, role: 'referee' });
    await rejectsWith(refs.updateReferee(pool, ORG_A, ta.id, u.id, { password: 'chiem-quyen-1' }), 403);
    assert.ok(await verifyPassword('admin-dat-1', await hashOf(u.id)), 'mật khẩu giữ nguyên');
    const row = (await refs.listReferees(pool, ORG_A, ta.id)).find((r) => r.id === u.id);
    assert.equal(row.can_manage, false);
    // Gỡ khỏi giải vẫn được, nhưng không khoá tài khoản không phải của mình.
    const out = await refs.removeReferee(pool, ORG_A, ta.id, u.id);
    assert.deepEqual(out, { removed: true, disabled: false, unassignedMatches: 0 });
  });

  test('#1 hạ một BTC (tài khoản do quản trị viên tạo) xuống trọng tài → vẫn không đặt lại mật khẩu được', async () => {
    const co = await users.createUser(pool, { username: 'btc.phu', fullName: 'BTC phụ', role: 'user', password: 'admin-dat-2' });
    await svc.upsertStaff(pool, ADMIN, ta.id, { userId: co.id, role: 'organizer' });
    await svc.upsertStaff(pool, ORG_A, ta.id, { userId: co.id, role: 'referee' });
    await rejectsWith(refs.updateReferee(pool, ORG_A, ta.id, co.id, { password: 'chiem-quyen-2' }), 403);
    assert.ok(await verifyPassword('admin-dat-2', await hashOf(co.id)));
  });

  test('#1 trọng tài do BTC tạo cho giải của mình vẫn quản lý được (đổi mật khẩu)', async () => {
    const r = await refs.createReferee(pool, ORG_A, ta.id, { username: 'tt.cuagiai', fullName: 'TT của giải', password: 'matkhau-123' });
    await refs.updateReferee(pool, ORG_A, ta.id, r.id, { password: 'matkhau-moi-1' });
    assert.ok(await verifyPassword('matkhau-moi-1', await hashOf(r.id)));
    assert.equal((await refs.listReferees(pool, ORG_A, ta.id)).find((x) => x.id === r.id).can_manage, true);
  });

  test('#1 + #3 thêm / gỡ nhân sự được ghi nhật ký', async () => {
    const u = await users.createUser(pool, { username: 'tk.nhatky', fullName: 'Người ghi', role: 'user', password: 'matkhau-123' });
    await svc.upsertStaff(pool, ORG_A, ta.id, { userId: u.id, role: 'organizer' });
    await svc.removeStaff(pool, ORG_A, ta.id, u.id);
    const ev = await actions(ta.id);
    const up = ev.find((e) => e.action === 'staff_upsert' && e.details.userId === u.id);
    const rm = ev.find((e) => e.action === 'staff_remove' && e.details.userId === u.id);
    assert.equal(up?.details.role, 'organizer');
    assert.equal(rm?.details.name, 'Người ghi');
  });

  test('#2 gỡ trọng tài → các trận chưa xong của người đó trở về "chưa phân công"', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'giai-go-tt', name: 'Giải gỡ trọng tài', startsAt: future(9) });
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: ORG_A.id, role: 'organizer' });
    const cat = await categories.createCategory(pool, ORG_A, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entries.addEntries(pool, ORG_A, cat.id, [{ player1Name: 'An' }, { player1Name: 'Bình' }, { player1Name: 'Cường' }]);
    await svc.drawGroups(pool, ORG_A, cat.id);
    const r1 = await refs.createReferee(pool, ORG_A, t.id, { username: 'tt.bigo', fullName: 'TT bị gỡ', password: 'matkhau-123' });
    const ms = (await pool.query('SELECT id FROM matches WHERE category_id = $1 ORDER BY id', [cat.id])).rows;
    await matches.assignReferee(pool, ORG_A, ms[0].id, r1.id);
    await matches.assignReferee(pool, ORG_A, ms[1].id, r1.id);
    const out = await refs.removeReferee(pool, ORG_A, t.id, r1.id);
    assert.equal(out.unassignedMatches, 2);
    const left = await pool.query('SELECT count(*)::int AS n FROM matches WHERE tournament_id = $1 AND referee_user_id = $2', [t.id, r1.id]);
    assert.equal(left.rows[0].n, 0);
    const ev = (await actions(t.id)).find((e) => e.action === 'referee_remove');
    assert.equal(ev.details.unassignedMatches, 2);
  });

  test('gỡ nhân sự qua removeStaff cũng dọn phân công sân và trận chưa kết thúc', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'giai-go-ns', name: 'Giải gỡ nhân sự', startsAt: future(9) });
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: ORG_A.id, role: 'organizer' });
    const cat = await categories.createCategory(pool, ORG_A, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entries.addEntries(pool, ORG_A, cat.id, [{ player1Name: 'An' }, { player1Name: 'Bình' }]);
    await svc.drawGroups(pool, ORG_A, cat.id);
    const r1 = await refs.createReferee(pool, ORG_A, t.id, { username: 'tt.staff', fullName: 'TT nhân sự', password: 'matkhau-123' });
    await courts.setCourtReferee(pool, ORG_A, t.id, 1, r1.id);
    const m = (await pool.query('SELECT id FROM matches WHERE category_id = $1 LIMIT 1', [cat.id])).rows[0];
    await matches.assignReferee(pool, ORG_A, m.id, r1.id);
    await svc.removeStaff(pool, ORG_A, t.id, r1.id);
    const leftMatch = await pool.query('SELECT referee_user_id FROM matches WHERE id = $1', [m.id]);
    assert.equal(leftMatch.rows[0].referee_user_id, null);
    const leftCourt = await pool.query('SELECT count(*)::int AS n FROM court_referees WHERE tournament_id = $1 AND user_id = $2', [t.id, r1.id]);
    assert.equal(leftCourt.rows[0].n, 0);
  });

  test('#3 thêm đội, xoá đội, mở lại trận, tạo nhánh, sửa / xoá / khôi phục giải đều có nhật ký (không ghi MSSV / SĐT)', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'giai-nhat-ky', name: 'Giải nhật ký', startsAt: future(10) });
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: ORG_A.id, role: 'organizer' });
    const cat = await categories.createCategory(pool, ORG_A, t.id, { code: 'WS', name: 'Đơn nữ', isDoubles: false, groupCount: 1 });
    const added = await entries.addEntries(pool, ORG_A, cat.id, [
      { player1Name: 'Chi', player1StudentId: '21520001', player1Phone: '0901234567' },
      { player1Name: 'Dung' }, { player1Name: 'Hoa' },
    ]);
    await entries.removeEntry(pool, ORG_A, added[2].id);
    await svc.drawGroups(pool, ORG_A, cat.id);
    await svc.updateTournament(pool, ORG_A, t.id, { status: 'published', venue: 'Nhà thi đấu' });
    const m = (await pool.query('SELECT id, version FROM matches WHERE category_id = $1', [cat.id])).rows[0];
    const fin = await matches.recordScore(pool, ORG_A, m.id, { action: 'finish', version: m.version, games: [[21, 10], [21, 12]] });
    await matches.reopenMatch(pool, ORG_A, m.id, { reason: 'Trọng tài bấm nhầm kết thúc' });
    const v = (await pool.query('SELECT version FROM matches WHERE id = $1', [m.id])).rows[0].version;
    assert.ok(v > fin.version);
    await matches.recordScore(pool, ORG_A, m.id, { action: 'finish', version: v, games: [[21, 10], [21, 12]] });
    await svc.generateKnockout(pool, ORG_A, cat.id);
    await svc.updateTournament(pool, ORG_A, t.id, { status: 'completed' });
    await svc.deleteTournament(pool, ADMIN, t.id, 'giai-nhat-ky');
    await svc.restoreTournament(pool, ADMIN, t.id);

    const ev = await actions(t.id);
    const by = (a) => ev.filter((e) => e.action === a);
    assert.deepEqual(by('entries_add').map((e) => e.details), [{ code: 'WS', count: 3 }]);
    assert.equal(by('entry_remove')[0]?.details.name, 'Hoa');
    assert.equal(by('match_reopen')[0]?.details.matchId, m.id);
    assert.equal(by('match_reopen')[0]?.details.reason, 'Trọng tài bấm nhầm kết thúc');
    assert.equal(by('knockout_create')[0]?.details.qualifiers, 2);
    const manual = by('tournament_update').filter((e) => !e.details.auto);
    assert.deepEqual(manual.map((e) => e.details.fields), [['status', 'venue'], ['status']]);
    assert.equal(manual[1].details.status, 'completed');
    assert.ok(by('tournament_update').some((e) => e.details.auto && e.details.status === 'ongoing'), 'giải tự chuyển "Đang diễn ra" có nhật ký');
    assert.equal(by('tournament_delete').length, 1);
    assert.equal(by('tournament_restore').length, 1);
    const raw = JSON.stringify(ev.map((e) => e.details));
    assert.ok(!raw.includes('21520001') && !raw.includes('0901234567'), 'nhật ký không chứa MSSV / SĐT');
  });

  test('#7 không mở lại trận khi giải đã kết thúc (trận sẽ kẹt "đang đánh" mà không nhập điểm được)', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'giai-da-xong', name: 'Giải đã xong', startsAt: future(11) });
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: ORG_A.id, role: 'organizer' });
    const cat = await categories.createCategory(pool, ORG_A, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 1 });
    await entries.addEntries(pool, ORG_A, cat.id, [{ player1Name: 'Khoa' }, { player1Name: 'Long' }]);
    await svc.drawGroups(pool, ORG_A, cat.id);
    const m = (await pool.query('SELECT id, version FROM matches WHERE category_id = $1', [cat.id])).rows[0];
    await matches.recordScore(pool, ORG_A, m.id, { action: 'finish', version: m.version, games: [[21, 10], [21, 12]] });
    await svc.updateTournament(pool, ORG_A, t.id, { status: 'completed' });
    await rejectsWith(matches.reopenMatch(pool, ORG_A, m.id), 409, 'TOURNAMENT_CLOSED');
    assert.equal((await pool.query('SELECT status FROM matches WHERE id = $1', [m.id])).rows[0].status, 'finished');
  });

  test('#8 luôn còn ít nhất 1 BTC: không gỡ / hạ xuống trọng tài BTC cuối cùng (kể cả quản trị viên)', async () => {
    const t = await svc.createTournament(pool, ADMIN, { slug: 'giai-1-btc', name: 'Giải một BTC', startsAt: future(12) });
    // Người tạo (quản trị viên) tự là BTC → thêm BTC A rồi gỡ quản trị viên, để A là BTC duy nhất.
    await svc.upsertStaff(pool, ADMIN, t.id, { userId: ORG_A.id, role: 'organizer' });
    await svc.removeStaff(pool, ADMIN, t.id, ADMIN.id);
    await rejectsWith(svc.removeStaff(pool, ORG_A, t.id, ORG_A.id), 409, 'LAST_ORGANIZER');
    await rejectsWith(svc.upsertStaff(pool, ORG_A, t.id, { userId: ORG_A.id, role: 'referee' }), 409, 'LAST_ORGANIZER');
    await rejectsWith(svc.removeStaff(pool, ADMIN, t.id, ORG_A.id), 409, 'LAST_ORGANIZER');
    // Có BTC thứ hai thì gỡ được.
    const co = await users.createUser(pool, { username: 'btc.hai', fullName: 'BTC hai', role: 'user', password: 'matkhau-123' });
    await svc.upsertStaff(pool, ORG_A, t.id, { userId: co.id, role: 'organizer' });
    await svc.removeStaff(pool, ORG_A, t.id, ORG_A.id);
    const left = await pool.query(`SELECT user_id FROM tournament_staff WHERE tournament_id = $1 AND role = 'organizer'`, [t.id]);
    assert.deepEqual(left.rows.map((r) => r.user_id), [co.id]);
  });

  test('#9 BTC tìm tài khoản không thấy tài khoản quản trị viên; quản trị viên vẫn thấy', async () => {
    const names = async (viewer) => (await svc.searchUsers(pool, viewer, 'Admin')).map((u) => u.id);
    assert.equal((await names(ORG_A)).includes(ADMIN.id), false);
    assert.equal((await names(ADMIN)).includes(ADMIN.id), true);
    const found = await svc.searchUsers(pool, ORG_A, 'BTC');
    assert.ok(found.length > 0 && found.every((u) => u.role !== 'admin'));
  });

  test('#4 player1UserId / player2UserId từ client bị bỏ qua — không còn lỗi khoá ngoại (500)', async () => {
    const body = schemas.addEntries.parse({ entries: [{ player1Name: 'Lan', player1UserId: '00000000-0000-4000-8000-00000000dead' }] });
    assert.equal('player1UserId' in body.entries[0], false);
    const cat = await categories.createCategory(pool, ORG_A, ta.id, { code: 'XS', name: 'Đơn tự do', isDoubles: false });
    const [e] = await entries.addEntries(pool, ORG_A, cat.id, /** @type {any} */ ([{ player1Name: 'Lan', player1UserId: '00000000-0000-4000-8000-00000000dead' }]));
    assert.equal(e.player1_user_id, null);
  });
});

describe('migration 017: tài khoản trọng tài BTC tạo trước bản sửa vẫn quản lý được (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  after(async () => { await pool?.end(); });

  test('backfill created_for_tournament_id từ nhật ký referee_create của BTC (không lấy của quản trị viên), chạy lại an toàn', async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    const files = fs.readdirSync(dir).sort();
    const run = async (list) => { for (const f of list) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8')); };
    await run(files.filter((f) => f < '017'));
    for (const u of [ADMIN, ORG_A]) {
      await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
    }
    const t = (await pool.query(
      `INSERT INTO tournaments (slug, name, starts_at, created_by) VALUES ('giai-cu', 'Giải cũ', now() + interval '7 days', $1) RETURNING id`, [ADMIN.id],
    )).rows[0];
    await pool.query(`INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, 'organizer')`, [t.id, ORG_A.id]);
    // Trạng thái trước bản sửa: 1 tài khoản BTC tạo, 1 tài khoản quản trị viên tạo — cả hai là trọng tài của giải.
    const mk = async (username, actor) => {
      const u = (await pool.query(`INSERT INTO users (username, full_name, role) VALUES ($1, $1, 'user') RETURNING id`, [username])).rows[0];
      await pool.query(`INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, 'referee')`, [t.id, u.id]);
      await pool.query(
        `INSERT INTO tournament_events (tournament_id, actor_user_id, action, details) VALUES ($1, $2, 'referee_create', $3::jsonb)`,
        [t.id, actor.id, JSON.stringify({ userId: u.id, username, name: username })],
      );
      return u.id;
    };
    const byOrg = await mk('tt.cu.btc', ORG_A);
    const byAdmin = await mk('tt.cu.admin', ADMIN);
    await run(files.filter((f) => f >= '017'));
    await run(files.filter((f) => f >= '017')); // chạy lại không lỗi, không đổi kết quả
    const list = await refs.listReferees(pool, ORG_A, t.id);
    assert.equal(list.find((r) => r.id === byOrg).can_manage, true);
    assert.equal(list.find((r) => r.id === byAdmin).can_manage, false);
  });
});
