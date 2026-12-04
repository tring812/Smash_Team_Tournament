'use strict';
/**
 * Đọc & kiểm tra cấu hình từ biến môi trường một lần lúc khởi động — thiếu/sai thì fail ngay
 * (fail closed) thay vì chạy với giá trị mặc định nguy hiểm.
 * Giá trị bí mật lấy từ secret manager (Render/Vercel env, 1Password `op run`…), KHÔNG commit.
 */

/**
 * @typedef {Object} AppConfig
 * @property {'development'|'test'|'production'} nodeEnv
 * @property {number} port
 * @property {string} databaseUrl
 * @property {string} sessionSecret        HS256 cho cookie phiên của app giải (>= 32 ký tự)
 * @property {string} publicOrigin         vd https://giai.example.com (CSRF origin check)
 * @property {string[]} [extraOrigins]   origin dự phòng cũng được qua CSRF check (EXTRA_ORIGINS, cách nhau dấu phẩy)
 * @property {boolean} cookieSecure
 * @property {boolean} devLogin           bật /api/auth/dev-login (chỉ dev, DEV_LOGIN=1)
 * @property {number} [trustProxy]        số reverse proxy phía trước (TRUST_PROXY, mặc định 1; 0 = chạy trực tiếp)
 * @property {boolean} [debugClientIp]    TẠM: ghi IP + X-Forwarded-For vào log mỗi request (DEBUG_CLIENT_IP=1) để chọn TRUST_PROXY
 */

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {AppConfig}
 */
function loadConfig(env = process.env) {
  const errors = [];
  const nodeEnv = /** @type {AppConfig['nodeEnv']} */ (env.NODE_ENV ?? 'development');
  if (!['development', 'test', 'production'].includes(nodeEnv)) errors.push('NODE_ENV không hợp lệ');

  const port = Number(env.PORT ?? 5100);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('PORT không hợp lệ');

  const databaseUrl = env.DATABASE_URL ?? '';
  const isPglite = databaseUrl.startsWith('pglite:');
  if (!/^postgres(ql)?:\/\//.test(databaseUrl) && !isPglite) errors.push('DATABASE_URL phải là postgres://... (hoặc pglite:<thư mục> khi dev)');
  if (isPglite && nodeEnv === 'production') errors.push('DATABASE_URL pglite: chỉ dùng khi dev');

  const sessionSecret = env.SESSION_SECRET ?? '';
  if (sessionSecret.length < 32) errors.push('SESSION_SECRET phải >= 32 ký tự (tạo bằng: openssl rand -base64 48)');

  const publicOrigin = env.PUBLIC_ORIGIN ?? 'http://localhost:3100';
  try {
    const u = new URL(publicOrigin);
    if (u.origin !== publicOrigin) errors.push('PUBLIC_ORIGIN chỉ gồm scheme://host[:port], không có path');
    if (nodeEnv === 'production' && u.protocol !== 'https:') errors.push('PUBLIC_ORIGIN phải https ở production');
  } catch {
    errors.push('PUBLIC_ORIGIN không phải URL');
  }

  // Tên miền dự phòng: danh sách origin chính xác, không hỗ trợ ký tự đại diện.
  const extraOrigins = (env.EXTRA_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const origin of extraOrigins) {
    try {
      const u = new URL(origin);
      if (u.origin !== origin || origin.includes('*')) errors.push('EXTRA_ORIGINS: mỗi mục chỉ gồm scheme://host[:port], không path, không *');
      if (nodeEnv === 'production' && u.protocol !== 'https:') errors.push('EXTRA_ORIGINS phải https ở production');
    } catch {
      errors.push('EXTRA_ORIGINS có mục không phải URL');
    }
  }

  // Số reverse proxy phía trước (Render/Vercel = 1). 0 = chạy trực tiếp: KHÔNG tin X-Forwarded-For (giả được → vượt
  // giới hạn đăng nhập / kết nối trực tiếp theo IP).
  const rawTrust = env.TRUST_PROXY ?? '1';
  const trustProxy = Number(rawTrust);
  if (!/^\d{1,2}$/.test(rawTrust)) errors.push('TRUST_PROXY phải là số proxy phía trước (0, 1, 2…)');

  // TẠM, mặc định tắt: log IP thật / X-Forwarded-For để xác định đúng TRUST_PROXY. IP là dữ liệu cá nhân → tắt sau khi kiểm tra.
  const debugClientIp = env.DEBUG_CLIENT_IP === '1';

  const devLogin = env.DEV_LOGIN === '1';
  if (devLogin && nodeEnv === 'production') errors.push('DEV_LOGIN không được bật ở production');

  if (errors.length) {
    throw new Error(`Cấu hình không hợp lệ:\n - ${errors.join('\n - ')}`);
  }
  return { nodeEnv, port, databaseUrl, sessionSecret, publicOrigin, extraOrigins, cookieSecure: nodeEnv === 'production', devLogin, trustProxy, debugClientIp };
}

module.exports = { loadConfig };
