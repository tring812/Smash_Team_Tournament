'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');

const good = {
  NODE_ENV: 'production', DATABASE_URL: 'postgres://u@h/db', SESSION_SECRET: 'x'.repeat(48),
  PUBLIC_ORIGIN: 'https://giai.example.com',
};

test('accepts a complete production config', () => {
  const c = loadConfig(good);
  assert.equal(c.cookieSecure, true);
  assert.equal(c.devLogin, false);
});
test('fails closed on a short session secret', () => {
  assert.throws(() => loadConfig({ ...good, SESSION_SECRET: 'short' }), /SESSION_SECRET/);
});
test('requires https origin in production and rejects origins with a path', () => {
  assert.throws(() => loadConfig({ ...good, PUBLIC_ORIGIN: 'http://giai.example.com' }), /https/);
  assert.throws(() => loadConfig({ ...good, PUBLIC_ORIGIN: 'https://giai.example.com/x' }), /path/);
});
test('rejects non-postgres database URLs, pglite and DEV_LOGIN in production', () => {
  assert.throws(() => loadConfig({ ...good, DATABASE_URL: 'mysql://x' }), /DATABASE_URL/);
  assert.throws(() => loadConfig({ ...good, DATABASE_URL: 'pglite:.pgdata' }), /pglite/);
  assert.throws(() => loadConfig({ ...good, DEV_LOGIN: '1' }), /DEV_LOGIN/);
});
test('TRUST_PROXY: số reverse proxy phía trước (mặc định 1, 0 = chạy trực tiếp), sai định dạng thì từ chối', () => {
  assert.equal(loadConfig(good).trustProxy, 1);
  assert.equal(loadConfig({ ...good, TRUST_PROXY: '0' }).trustProxy, 0);
  assert.equal(loadConfig({ ...good, TRUST_PROXY: '2' }).trustProxy, 2);
  assert.throws(() => loadConfig({ ...good, TRUST_PROXY: 'yes' }), /TRUST_PROXY/);
  assert.throws(() => loadConfig({ ...good, TRUST_PROXY: '-1' }), /TRUST_PROXY/);
});

test('DEBUG_CLIENT_IP: mặc định tắt, chỉ bật khi đúng "1"', () => {
  assert.equal(loadConfig(good).debugClientIp, false);
  assert.equal(loadConfig({ ...good, DEBUG_CLIENT_IP: 'true' }).debugClientIp, false);
  assert.equal(loadConfig({ ...good, DEBUG_CLIENT_IP: '1' }).debugClientIp, true);
});

test('EXTRA_ORIGINS: danh sách origin chính xác, từ chối path, * và http ở production', () => {
  assert.deepEqual(loadConfig(good).extraOrigins, []);
  assert.deepEqual(loadConfig({ ...good, EXTRA_ORIGINS: 'https://a.example.com, https://b.example.com' }).extraOrigins,
    ['https://a.example.com', 'https://b.example.com']);
  for (const bad of ['https://a.example.com/', 'https://*.example.com', 'http://a.example.com', 'abc']) {
    assert.throws(() => loadConfig({ ...good, EXTRA_ORIGINS: bad }), /EXTRA_ORIGINS/);
  }
});
test('csrfGuard: nhận origin chính và dự phòng, chặn origin lạ', () => {
  const { csrfGuard } = require('../src/auth');
  const guard = csrfGuard('https://giai.example.com', ['https://du-phong.example.com']);
  const run = (origin) => { let err; guard({ method: 'POST', headers: { origin, 'x-requested-with': 'fetch' } }, null, (e) => { err = e; }); return err; };
  assert.equal(run('https://giai.example.com'), undefined);
  assert.equal(run('https://du-phong.example.com'), undefined);
  assert.equal(run('https://la.example.com').status, 403);
});
