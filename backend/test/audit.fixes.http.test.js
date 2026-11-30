'use strict';
/**
 * Rà soát backend 30/11/2026, lỗi #5 (HTTP, PGlite): sửa / xoá nội dung, xoá đội, khôi phục giải phải báo kênh trực tiếp
 * để màn hình khác (khán giả, BTC khác) tải lại ngay, không đợi lượt tự làm mới.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

describe('báo kênh trực tiếp ở các route còn thiếu (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  /** @type {import('node:http').Server} */ let server;
  /** @type {any} */ let pool;
  let base = '';
  const ORIGIN = 'http://localhost:3100';
  const call = (p, { method = 'GET', body, cookie } = {}) => fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-requested-with': 'fetch', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
    }
    const { hashPassword } = require('../src/auth');
    await pool.query(`INSERT INTO users (username, full_name, role, password_hash) VALUES ('boss', 'Boss', 'admin', $1)`,
      [await hashPassword('admin-pass-123')]);
    const { createApp } = require('../src/app');
    server = createApp({ pool, config: {
      nodeEnv: 'test', port: 0, databaseUrl: 'pglite:memory', sessionSecret: 's'.repeat(40),
      publicOrigin: ORIGIN, cookieSecure: false, devLogin: false,
    } }).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  });
  after(async () => { server?.close(); await pool?.end(); });

  test('PATCH / DELETE nội dung, DELETE đội, khôi phục giải → mỗi thao tác báo "structure" một lần', async () => {
    const r = await call('/api/auth/login', { method: 'POST', body: { username: 'boss', password: 'admin-pass-123' } });
    const cookie = /** @type {string} */ (r.headers.get('set-cookie')).split(';')[0];
    const viewer = (await (await call('/api/me', { cookie })).json()).user;
    const svc = require('../src/services/tournamentService');
    const categorySvc = require('../src/services/categoryService');
    const entrySvc = require('../src/services/entryService');
    const live = require('../src/liveBus');
    const t = await svc.createTournament(pool, viewer, { slug: 'live-missing', name: 'Báo trực tiếp', startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString() });
    const cat = await categorySvc.createCategory(pool, viewer, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false });
    const [e1] = await entrySvc.addEntries(pool, viewer, cat.id, [{ player1Name: 'An' }, { player1Name: 'Bình' }]);

    /** @type {any[]} */ const seen = [];
    const onScope = (scope) => seen.push(scope);
    live.bus.on(`t:${t.id}`, onScope);
    const expectOne = async (req, label) => {
      const res = await req;
      assert.ok(res.status < 300, `${label}: ${res.status} ${await res.clone().text()}`);
      await new Promise((ok) => { setTimeout(ok, 20); });
      assert.deepEqual(seen.splice(0), [{ kind: 'structure' }], label);
    };
    try {
      await expectOne(call(`/api/categories/${cat.id}`, { method: 'PATCH', cookie, body: { name: 'Đơn nam mở rộng' } }), 'sửa nội dung');
      await expectOne(call(`/api/entries/${e1.id}`, { method: 'DELETE', cookie }), 'xoá đội');
      await expectOne(call(`/api/categories/${cat.id}`, { method: 'DELETE', cookie }), 'xoá nội dung');
      await svc.deleteTournament(pool, viewer, t.id, 'live-missing');
      await expectOne(call(`/api/tournaments/${t.id}/restore`, { method: 'POST', cookie }), 'khôi phục giải');
    } finally {
      live.bus.off(`t:${t.id}`, onScope);
    }
  });

  test('#9 đăng xuất thu hồi ĐÚNG phiên đó (cookie bị sao chép không dùng lại được); phiên khác vẫn còn', async () => {
    const login = async () => {
      const r = await call('/api/auth/login', { method: 'POST', body: { username: 'boss', password: 'admin-pass-123' } });
      assert.equal(r.status, 200);
      return /** @type {string} */ (r.headers.get('set-cookie')).split(';')[0];
    };
    const phone = await login();
    const laptop = await login();
    const who = async (cookie) => (await (await call('/api/me', { cookie })).json()).user?.username ?? null;
    assert.equal(await who(phone), 'boss');
    assert.equal((await call('/api/auth/logout', { method: 'POST', cookie: phone })).status, 204);
    assert.equal(await who(phone), null, 'cookie cũ của phiên đã đăng xuất không còn hiệu lực');
    assert.equal(await who(laptop), 'boss', 'chỉ thu hồi phiên vừa đăng xuất');
    assert.equal((await call('/api/auth/logout', { method: 'POST', cookie: phone })).status, 204, 'đăng xuất lại vẫn 204');
    assert.equal((await call('/api/auth/logout', { method: 'POST' })).status, 204, 'không có phiên vẫn 204');
  });

  test('#9 trust proxy lấy theo cấu hình (0 = chạy trực tiếp, không tin X-Forwarded-For)', () => {
    const { createApp } = require('../src/app');
    const base = { nodeEnv: 'test', port: 0, databaseUrl: 'pglite:memory', sessionSecret: 's'.repeat(40), publicOrigin: ORIGIN, cookieSecure: false, devLogin: false };
    assert.equal(createApp({ pool, config: { ...base, trustProxy: 0 } }).get('trust proxy'), 0);
    assert.equal(createApp({ pool, config: { ...base, trustProxy: 2 } }).get('trust proxy'), 2);
  });
});
