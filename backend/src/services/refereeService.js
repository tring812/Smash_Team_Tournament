'use strict';
/**
 * Tài khoản TRỌNG TÀI do BTC quản lý ngay trong trang quản trị giải (không cần nhờ quản trị viên hệ thống).
 *
 * Phạm vi quyền (BTC không được đụng tài khoản của người khác):
 *  - Admin hệ thống: mọi trọng tài của giải.
 *  - BTC của giải: chỉ sửa / khoá / đặt lại mật khẩu cho tài khoản thường (role 'user') KHÔNG là BTC ở đâu và
 *    MỌI giải người đó đang tham gia đều do BTC này quản lý → BTC giải A không chiếm được tài khoản trọng tài
 *    đang làm cho giải B của người khác.
 * Không xoá cứng tài khoản (còn gắn với nhật ký điểm, phân công): "Xoá" = gỡ khỏi giải, và khoá tài khoản nếu
 * người đó không còn làm ở giải nào khác.
 */
const { HttpError } = require('../errors');
const users = require('./userService');
const { USER_COLUMNS } = require('../auth');
const { withTx, requireOrganizer, logEvent } = require('./tournamentService');
const { clearStaffAssignments } = require('./shared');

/** @typedef {import('./tournamentService').Pool} Pool */
/** @typedef {import('./tournamentService').Queryable} Queryable */
/** @typedef {{ id: string, role: string, full_name?: string }} Viewer */

const forbidden = (msg) => new HttpError(403, 'FORBIDDEN', msg);
const conflict = (code, msg) => new HttpError(409, code, msg);

/** Kiểm tra danh sách giải đều tồn tại và chưa bị xoá. @param {Queryable} c @param {string[]} tids */
async function assertTournamentsExist(c, tids) {
  if (!tids.length) return;
  const { rows } = await c.query('SELECT id FROM tournaments WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL', [tids]);
  if (rows.length !== tids.length) throw new HttpError(422, 'TOURNAMENT_NOT_FOUND', 'Có giải không tồn tại hoặc đã bị xoá');
}

/**
 * Điều kiện SQL: tài khoản `u` do một giải mà người xem là BTC tạo ra (createReferee).
 * @param {string} viewerParam tham số chứa id người xem, vd '$3'
 */
const createdByMyTournament = (viewerParam) => `EXISTS (
  SELECT 1 FROM tournament_staff mine WHERE mine.tournament_id = u.created_for_tournament_id
     AND mine.user_id = ${viewerParam} AND mine.role = 'organizer')`;

/**
 * Trọng tài của giải + có được sửa tài khoản hay không (`can_manage`).
 * @param {Pool} db @param {Viewer} viewer @param {string} tid
 */
async function listReferees(db, viewer, tid) {
  await requireOrganizer(db, tid, viewer);
  const isAdmin = viewer.role === 'admin';
  const { rows } = await db.query(
    `SELECT u.id, u.username, u.full_name, u.disabled_at, u.last_login_at, (u.password_hash IS NOT NULL) AS has_password,
            u.role AS account_role,
            (SELECT count(*)::int FROM tournament_staff o WHERE o.user_id = u.id AND o.tournament_id <> $1) AS other_tournaments,
            (SELECT count(*)::int FROM matches m WHERE m.tournament_id = $1 AND m.referee_user_id = u.id) AS matches_assigned,
            (SELECT array_agg(cr.court ORDER BY cr.court) FROM court_referees cr WHERE cr.tournament_id = $1 AND cr.user_id = u.id) AS courts,
            -- BTC sửa được khi tài khoản do giải của BTC này tạo, người đó không là BTC ở đâu
            -- và mọi giải của họ đều do BTC này quản lý.
            ($2::boolean OR (u.role = 'user' AND ${createdByMyTournament('$3')} AND NOT EXISTS (
               SELECT 1 FROM tournament_staff o WHERE o.user_id = u.id
                 AND (o.role = 'organizer' OR NOT EXISTS (
                   SELECT 1 FROM tournament_staff me WHERE me.tournament_id = o.tournament_id AND me.user_id = $3 AND me.role = 'organizer'))
            ))) AS can_manage
       FROM tournament_staff s JOIN users u ON u.id = s.user_id
      WHERE s.tournament_id = $1 AND s.role = 'referee'
      ORDER BY u.disabled_at IS NOT NULL, u.full_name`,
    [tid, isAdmin, viewer.id],
  );
  return rows.map((r) => ({ ...r, courts: r.courts ?? [] }));
}

/** Người xem có được sửa tài khoản trọng tài `userId` của giải `tid` không; ném lỗi nếu không. */
async function assertManageable(c, viewer, tid, userId) {
  const { rows } = await c.query(
    `SELECT u.id, u.role, u.full_name, s.role AS staff_role FROM users u
       LEFT JOIN tournament_staff s ON s.user_id = u.id AND s.tournament_id = $1
      WHERE u.id = $2`, [tid, userId],
  );
  const u = rows[0];
  if (!u || u.staff_role !== 'referee') throw new HttpError(404, 'NOT_FOUND', 'Không có trọng tài này trong giải');
  if (viewer.role === 'admin') return u;
  if (u.role !== 'user') throw forbidden('Đây là tài khoản quản trị viên — chỉ quản trị viên hệ thống sửa được');
  // Chỉ tài khoản do giải của BTC này tạo: thêm một tài khoản có sẵn vào giải làm trọng tài không cho quyền đổi mật khẩu.
  const { rows: own } = await c.query(
    `SELECT 1 FROM users u WHERE u.id = $1 AND ${createdByMyTournament('$2')}`, [userId, viewer.id],
  );
  if (!own[0]) throw forbidden('Tài khoản này không do giải của bạn tạo — nhờ quản trị viên hệ thống sửa');
  const { rows: foreign } = await c.query(
    `SELECT 1 FROM tournament_staff o WHERE o.user_id = $1
        AND (o.role = 'organizer' OR NOT EXISTS (
          SELECT 1 FROM tournament_staff me WHERE me.tournament_id = o.tournament_id AND me.user_id = $2 AND me.role = 'organizer'))
      LIMIT 1`, [userId, viewer.id],
  );
  if (foreign[0]) throw forbidden('Tài khoản này còn làm ở giải khác mà bạn không quản lý — nhờ quản trị viên hệ thống sửa');
  return u;
}

/**
 * Tạo tài khoản trọng tài mới và thêm ngay vào giải (một giao dịch: lỗi thì không để lại tài khoản mồ côi).
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid
 * @param {{ username: string, fullName: string, password: string }} input
 */
async function createReferee(pool, viewer, tid, input) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    const u = await users.createUser(c, { ...input, role: 'user' });
    await c.query('UPDATE users SET created_for_tournament_id = $2 WHERE id = $1', [u.id, tid]);
    await c.query(`INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, 'referee')`, [tid, u.id]);
    await logEvent(c, tid, null, viewer.id, 'referee_create', { userId: u.id, username: u.username, name: u.full_name });
    return u;
  });
}

/**
 * Quản trị viên tạo tài khoản ở trang Tài khoản, tuỳ chọn thêm ngay làm TRỌNG TÀI của một số giải.
 * Một giao dịch: giải không tồn tại / đã xoá → huỷ cả việc tạo tài khoản (không để tài khoản nửa vời).
 * Chỉ admin (route đã chặn bằng requireAdmin; kiểm lại ở đây vì service có thể được gọi từ nơi khác).
 * @param {Pool} pool @param {Viewer} viewer
 * @param {{ username: string, fullName: string, password: string, role: 'admin'|'user', refereeTournamentIds?: string[] }} input
 */
async function createAccount(pool, viewer, input) {
  if (viewer.role !== 'admin') throw forbidden('Chỉ quản trị viên hệ thống tạo được tài khoản');
  const { refereeTournamentIds = [], ...user } = input;
  const tids = [...new Set(refereeTournamentIds)];
  return withTx(pool, async (c) => {
    const u = await users.createUser(c, user);
    if (tids.length) {
      await assertTournamentsExist(c, tids);
      for (const tid of tids) {
        await c.query(`INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, 'referee')`, [tid, u.id]);
        await logEvent(c, tid, null, viewer.id, 'referee_create', { userId: u.id, username: u.username, name: u.full_name });
      }
    }
    return { ...u, refereeTournamentIds: tids };
  });
}

/**
 * Quản trị viên sửa tài khoản ở trang Tài khoản và/hoặc đồng bộ danh sách giải làm trọng tài.
 * Không gỡ vai trò BTC nếu người đó đang là organizer ở giải; gỡ trọng tài thì xoá phân công sân/trận như removeReferee.
 * @param {Pool} pool @param {Viewer} viewer @param {string} userId
 * @param {{ username?: string, fullName?: string, role?: 'admin'|'user', password?: string, disabled?: boolean, refereeTournamentIds?: string[] }} patch
 */
async function updateAccount(pool, viewer, userId, patch) {
  if (viewer.role !== 'admin') throw forbidden('Chỉ quản trị viên hệ thống sửa được tài khoản');
  const { refereeTournamentIds, ...userPatch } = patch;
  return withTx(pool, async (c) => {
    let u;
    if (Object.values(userPatch).some((v) => v !== undefined)) {
      u = await users.updateUser(c, viewer, userId, userPatch);
    } else {
      const { rows } = await c.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [userId]);
      if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy tài khoản');
      u = rows[0];
    }
    if (refereeTournamentIds !== undefined) {
      const tids = [...new Set(refereeTournamentIds)];
      await assertTournamentsExist(c, tids);
      const { rows: curStaff } = await c.query(
        `SELECT s.tournament_id, s.role FROM tournament_staff s
           JOIN tournaments t ON t.id = s.tournament_id
          WHERE s.user_id = $1 AND t.deleted_at IS NULL`,
        [userId],
      );
      const want = new Set(tids);
      for (const row of curStaff) {
        if (row.role === 'referee' && !want.has(row.tournament_id)) {
          await c.query(`DELETE FROM tournament_staff WHERE tournament_id = $1 AND user_id = $2 AND role = 'referee'`, [row.tournament_id, userId]);
          const unassignedMatches = await clearStaffAssignments(c, row.tournament_id, userId, viewer.id);
          await logEvent(c, row.tournament_id, null, viewer.id, 'referee_remove', {
            userId, name: u.full_name, disabled: false, unassignedMatches,
          });
        }
      }
      const existingIds = new Set(curStaff.map((r) => r.tournament_id));
      for (const tid of tids) {
        if (!existingIds.has(tid)) {
          await c.query(`INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, 'referee')`, [tid, userId]);
          await logEvent(c, tid, null, viewer.id, 'referee_create', { userId: u.id, username: u.username, name: u.full_name });
        }
      }
    }
    const { rows: refRows } = await c.query(
      `SELECT s.tournament_id FROM tournament_staff s JOIN tournaments t ON t.id = s.tournament_id
        WHERE s.user_id = $1 AND s.role = 'referee' AND t.deleted_at IS NULL ORDER BY s.tournament_id`,
      [userId],
    );
    return { ...u, refereeTournamentIds: refRows.map((r) => r.tournament_id) };
  });
}

/**
 * Quản trị viên xoá tài khoản thường (không phải admin, không tự xoá, không xoá người tạo giải).
 * Dọn phân công sân/trận hiện tại trước khi xoá; nhật ký cũ giữ lại với actor_user_id = NULL.
 * @param {Pool} pool @param {Viewer} viewer @param {string} userId
 */
async function deleteAccount(pool, viewer, userId) {
  if (viewer.role !== 'admin') throw forbidden('Chỉ quản trị viên hệ thống xoá được tài khoản');
  if (userId === viewer.id) throw conflict('SELF_DELETE', 'Không thể tự xoá tài khoản của mình');
  return withTx(pool, async (c) => {
    const { rows } = await c.query('SELECT id, username, full_name, role FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const u = rows[0];
    if (!u) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy tài khoản');
    if (u.role === 'admin') throw conflict('CANNOT_DELETE_ADMIN', 'Không thể xoá tài khoản quản trị viên');
    const owned = await c.query('SELECT 1 FROM tournaments WHERE created_by = $1 LIMIT 1', [userId]);
    if (owned.rows[0]) throw conflict('USER_OWNS_TOURNAMENT', 'Tài khoản này từng tạo giải đấu — chỉ khoá được, không xoá được');
    const { rows: staffRows } = await c.query(
      `SELECT s.tournament_id, s.role FROM tournament_staff s
         JOIN tournaments t ON t.id = s.tournament_id
        WHERE s.user_id = $1 AND t.deleted_at IS NULL`,
      [userId],
    );
    for (const row of staffRows) {
      const unassignedMatches = await clearStaffAssignments(c, row.tournament_id, userId, viewer.id);
      await logEvent(c, row.tournament_id, null, viewer.id, row.role === 'referee' ? 'referee_remove' : 'staff_remove', {
        userId, ...(row.role !== 'referee' ? { role: row.role } : {}), name: u.full_name,
        ...(row.role === 'referee' ? { disabled: false } : {}), deleted: true, unassignedMatches,
      });
    }
    await c.query('DELETE FROM users WHERE id = $1', [userId]);
    return { deleted: userId };
  });
}

/**
 * Sửa tên / đặt lại mật khẩu / khoá – mở khoá. Đổi mật khẩu hoặc khoá → đăng xuất mọi phiên của người đó.
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid @param {string} userId
 * @param {{ fullName?: string, password?: string, disabled?: boolean }} patch
 */
async function updateReferee(pool, viewer, tid, userId, patch) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    await assertManageable(c, viewer, tid, userId);
    const u = await users.updateUser(c, viewer, userId, patch);
    const fields = Object.keys(patch).filter((k) => patch[k] !== undefined);
    // Không ghi mật khẩu vào nhật ký — chỉ ghi là đã đặt lại.
    await logEvent(c, tid, null, viewer.id, 'referee_update', {
      userId, name: u.full_name, fields, ...(patch.disabled !== undefined ? { disabled: patch.disabled } : {}),
    });
    return u;
  });
}

/**
 * "Xoá" trọng tài: gỡ khỏi giải (bỏ phụ trách sân của họ ở giải này) và khoá tài khoản nếu không còn làm ở giải
 * nào khác và người xem có quyền với tài khoản. Trận đã chấm giữ nguyên tên trọng tài (nhật ký điểm);
 * trận CHƯA xong đang phân công cho người này trở về "chưa phân công" (không chặn trọng tài khác).
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid @param {string} userId
 * @returns {Promise<{ removed: true, disabled: boolean, unassignedMatches: number }>}
 */
async function removeReferee(pool, viewer, tid, userId) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    let manageable = true;
    try { await assertManageable(c, viewer, tid, userId); } catch (err) {
      if (/** @type {any} */ (err).status !== 403) throw err;
      manageable = false; // vẫn gỡ khỏi giải được, chỉ không khoá tài khoản của người khác
    }
    const { rows: u } = await c.query('SELECT full_name FROM users WHERE id = $1', [userId]);
    await c.query(`DELETE FROM tournament_staff WHERE tournament_id = $1 AND user_id = $2 AND role = 'referee'`, [tid, userId]);
    const unassignedMatches = await clearStaffAssignments(c, tid, userId, viewer.id);
    const { rows: rest } = await c.query('SELECT 1 FROM tournament_staff WHERE user_id = $1 LIMIT 1', [userId]);
    const disable = manageable && !rest[0];
    if (disable) await users.updateUser(c, viewer, userId, { disabled: true });
    await logEvent(c, tid, null, viewer.id, 'referee_remove', {
      userId, name: u[0]?.full_name, disabled: disable, unassignedMatches,
    });
    return { removed: true, disabled: disable, unassignedMatches };
  });
}

module.exports = { listReferees, createReferee, createAccount, updateAccount, deleteAccount, updateReferee, removeReferee };
