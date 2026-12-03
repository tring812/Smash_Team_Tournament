'use strict';
/** Nhà tài trợ của giải: logo hiện trên Màn hình TV. Xem công khai như lịch thi đấu; chỉ BTC của giải thêm / xoá / xếp. */
const { HttpError, conflict, notFound } = require('../errors');
const { withTx, requireOrganizer, assertVisible, logEvent } = require('./tournamentService');

/** Mỗi giải tối đa bấy nhiêu logo (thanh TV xoay vòng 4 logo / lượt). */
const MAX_SPONSORS = 12;

/** @typedef {{ id: string, name: string, logo: string, position: number }} Sponsor */

/** @param {import('pg').Pool} db @param {string} tid @param {any} viewer @returns {Promise<Sponsor[]>} */
async function listSponsors(db, tid, viewer) {
  await assertVisible(db, tid, viewer);
  return listSponsorsTx(db, tid);
}

/** @param {import('pg').Pool} pool @param {any} viewer @param {string} tid @param {{ name: string, logo: string }} input */
async function addSponsor(pool, viewer, tid, input) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    // Khoá giải để hai BTC thêm cùng lúc không vượt giới hạn / trùng vị trí.
    await c.query('SELECT 1 FROM tournaments WHERE id = $1 FOR UPDATE', [tid]);
    const { rows: [n] } = await c.query('SELECT count(*)::int AS n, COALESCE(max(position), -1) AS last FROM tournament_sponsors WHERE tournament_id = $1', [tid]);
    if (n.n >= MAX_SPONSORS) throw conflict('SPONSOR_LIMIT', `Mỗi giải tối đa ${MAX_SPONSORS} nhà tài trợ`);
    const { rows: [s] } = await c.query(
      `INSERT INTO tournament_sponsors (tournament_id, name, logo, position) VALUES ($1, $2, $3, $4)
       RETURNING id, name, logo, position`,
      [tid, input.name, input.logo, n.last + 1],
    );
    await logEvent(c, tid, null, viewer.id, 'sponsor_add', { name: s.name });
    return s;
  });
}

/** @param {import('pg').Pool} pool @param {any} viewer @param {string} sponsorId @returns {Promise<string>} id giải */
async function removeSponsor(pool, viewer, sponsorId) {
  return withTx(pool, async (c) => {
    const s = (await c.query('SELECT id, tournament_id, name FROM tournament_sponsors WHERE id = $1 FOR UPDATE', [sponsorId])).rows[0];
    if (!s) throw notFound('Không tìm thấy nhà tài trợ');
    await requireOrganizer(c, s.tournament_id, viewer);
    await c.query('DELETE FROM tournament_sponsors WHERE id = $1', [s.id]);
    await logEvent(c, s.tournament_id, null, viewer.id, 'sponsor_remove', { name: s.name });
    return s.tournament_id;
  });
}

/** Xếp lại thứ tự: `ids` phải là đúng danh sách nhà tài trợ hiện có của giải. */
async function reorderSponsors(pool, viewer, tid, ids) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    const { rows } = await c.query('SELECT id FROM tournament_sponsors WHERE tournament_id = $1 FOR UPDATE', [tid]);
    const have = new Set(rows.map((r) => r.id));
    if (ids.length !== have.size || new Set(ids).size !== ids.length || !ids.every((x) => have.has(x))) {
      throw new HttpError(422, 'SPONSOR_ORDER_MISMATCH', 'Danh sách nhà tài trợ đã thay đổi — tải lại trang rồi xếp lại');
    }
    await c.query(
      `UPDATE tournament_sponsors s SET position = o.pos - 1
         FROM unnest($2::uuid[]) WITH ORDINALITY AS o(id, pos)
        WHERE s.id = o.id AND s.tournament_id = $1`,
      [tid, ids],
    );
    await logEvent(c, tid, null, viewer.id, 'sponsor_reorder', { count: ids.length });
    return listSponsorsTx(c, tid);
  });
}

/** @param {any} c @param {string} tid */
async function listSponsorsTx(c, tid) {
  return (await c.query('SELECT id, name, logo, position FROM tournament_sponsors WHERE tournament_id = $1 ORDER BY position, created_at', [tid])).rows;
}

module.exports = { MAX_SPONSORS, listSponsors, addSponsor, removeSponsor, reorderSponsors };
