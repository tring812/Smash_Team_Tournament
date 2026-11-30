-- 018_revoked_sessions.sql — Đăng xuất thu hồi đúng phiên đó (rà soát backend 30/11/2026, mục #9).
-- Cookie phiên là JWT không lưu phía máy chủ; trước đây đăng xuất chỉ xoá cookie, bản sao cookie vẫn dùng được tới hết hạn.
-- Mỗi phiên có `jti`; đăng xuất ghi jti vào đây tới lúc phiên hết hạn (sau đó tự dọn). Không ảnh hưởng phiên khác.
BEGIN;

CREATE TABLE IF NOT EXISTS revoked_sessions (
  jti         UUID PRIMARY KEY,
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS revoked_sessions_expires_idx ON revoked_sessions (expires_at);

COMMIT;
