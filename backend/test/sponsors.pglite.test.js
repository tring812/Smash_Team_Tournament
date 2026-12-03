'use strict';
/**
 * Nhà tài trợ (PGlite): BTC thêm / xếp / xoá logo; BTC giải khác và trọng tài bị chặn; khách xem được giải đã công bố,
 * không thấy giải nháp; dữ liệu logo sai định dạng bị DB chặn; tối đa 12 logo; mỗi thao tác ghi nhật ký.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

const svc = require('../src/services/tournamentService');
const sponsors = require('../src/services/sponsorService');
const { schemas } = require('../src/schemas');

const ADMIN = { id: '00000000-0000-4000-8000-0000000005f1', full_name: 'Admin', role: 'admin' };
const ORG = { id: '00000000-0000-4000-8000-0000000005f2', full_name: 'BTC', role: 'user' };
const OTHER_ORG = { id: '00000000-0000-4000-8000-0000000005f3', full_name: 'BTC khác', role: 'user' };
const REF = { id: '00000000-0000-4000-8000-0000000005f4', full_name: 'Trọng tài', role: 'user' };
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const future = (d) => new Date(Date.now() + d * 86_400_000).toISOString();

async function rejectsWith(p, status, code) {
  await assert.rejects(p, (err) => {
    assert.equal(err.status, status, `expected ${status}, got ${err.status}: ${err.message}`);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

describe('Nhà tài trợ (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {any} */ let pool;
  /** @type {any} */ let pub;
  /** @type {any} */ let draft;

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    for (const u of [ADMIN, ORG, OTHER_ORG, REF]) {
      await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [u.id, u.full_name, u.role]);
    }
    pub = await svc.createTournament(pool, ADMIN, { slug: 'sp-pub', name: 'Giải công bố', startsAt: future(7) });
    draft = await svc.createTournament(pool, ADMIN, { slug: 'sp-draft', name: 'Giải nháp', startsAt: future(7) });
    const other = await svc.createTournament(pool, ADMIN, { slug: 'sp-other', name: 'Giải khác', startsAt: future(7) });
    for (const t of [pub, draft]) {
      await svc.upsertStaff(pool, ADMIN, t.id, { userId: ORG.id, role: 'organizer' });
      await svc.upsertStaff(pool, ADMIN, t.id, { userId: REF.id, role: 'referee' });
    }
    await svc.upsertStaff(pool, ADMIN, other.id, { userId: OTHER_ORG.id, role: 'organizer' });
    await svc.updateTournament(pool, ADMIN, pub.id, { status: 'published' });
  });
  after(async () => { await pool?.end(); });

  test('BTC thêm, xếp lại, xoá; khách đọc được theo thứ tự; nhật ký ghi tên, không ghi logo', async () => {
    const a = await sponsors.addSponsor(pool, ORG, pub.id, { name: 'Nhà tài trợ A', logo: LOGO });
    const b = await sponsors.addSponsor(pool, ORG, pub.id, { name: 'Nhà tài trợ B', logo: LOGO });
    assert.deepEqual((await sponsors.listSponsors(pool, pub.id, null)).map((s) => s.name), ['Nhà tài trợ A', 'Nhà tài trợ B']);
    const re = await sponsors.reorderSponsors(pool, ORG, pub.id, [b.id, a.id]);
    assert.deepEqual(re.map((s) => s.id), [b.id, a.id]);
    await rejectsWith(sponsors.reorderSponsors(pool, ORG, pub.id, [b.id]), 422, 'SPONSOR_ORDER_MISMATCH');
    await rejectsWith(sponsors.reorderSponsors(pool, ORG, pub.id, [b.id, b.id]), 422, 'SPONSOR_ORDER_MISMATCH');
    assert.equal(await sponsors.removeSponsor(pool, ORG, b.id), pub.id);
    assert.deepEqual((await sponsors.listSponsors(pool, pub.id, null)).map((s) => s.id), [a.id]);
    const { rows } = await pool.query(
      "SELECT action, details::text AS d FROM tournament_events WHERE tournament_id = $1 AND action LIKE 'sponsor_%' ORDER BY id", [pub.id]);
    assert.deepEqual(rows.map((r) => r.action), ['sponsor_add', 'sponsor_add', 'sponsor_reorder', 'sponsor_remove']);
    assert.ok(rows.every((r) => !r.d.includes('base64')));
    await sponsors.removeSponsor(pool, ORG, a.id);
  });

  test('BTC giải khác, trọng tài, khách không sửa được; giải nháp ẩn với khách', async () => {
    const s = await sponsors.addSponsor(pool, ORG, draft.id, { name: 'Ẩn', logo: LOGO });
    for (const v of [OTHER_ORG, REF]) {
      await rejectsWith(sponsors.addSponsor(pool, v, pub.id, { name: 'X', logo: LOGO }), 403);
      await rejectsWith(sponsors.removeSponsor(pool, v, s.id), 403);
      await rejectsWith(sponsors.reorderSponsors(pool, v, draft.id, [s.id]), 403);
    }
    await rejectsWith(sponsors.listSponsors(pool, draft.id, null), 404);
    await rejectsWith(sponsors.listSponsors(pool, draft.id, OTHER_ORG), 404);
    assert.equal((await sponsors.listSponsors(pool, draft.id, ORG)).length, 1);
    await rejectsWith(sponsors.removeSponsor(pool, ORG, '00000000-0000-4000-8000-00000000dead'), 404);
  });

  test('logo phải là data URL ảnh raster: schema và ràng buộc DB đều chặn', async () => {
    for (const logo of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://x.test/a.png', `data:image/png;base64,${'A'.repeat(60001)}`]) {
      assert.equal(schemas.sponsor.safeParse({ name: 'X', logo }).success, false, logo.slice(0, 30));
    }
    assert.equal(schemas.sponsor.safeParse({ name: '  ', logo: LOGO }).success, false);
    assert.equal(schemas.sponsor.safeParse({ name: 'A', logo: LOGO }).success, true);
    await assert.rejects(sponsors.addSponsor(pool, ORG, pub.id, { name: 'SVG', logo: 'data:image/svg+xml;base64,PHN2Zz4=' }));
  });

  test(`tối đa ${sponsors.MAX_SPONSORS} nhà tài trợ mỗi giải`, async () => {
    for (let i = 0; i < sponsors.MAX_SPONSORS; i++) await sponsors.addSponsor(pool, ADMIN, pub.id, { name: `NTT ${i}`, logo: LOGO });
    await rejectsWith(sponsors.addSponsor(pool, ORG, pub.id, { name: 'Thừa', logo: LOGO }), 409, 'SPONSOR_LIMIT');
  });
});
