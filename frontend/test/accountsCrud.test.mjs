/** Trang Tài khoản: hiển thị lỗi ngay trong hộp thoại tạo/sửa/xoá, hiển thị giải trọng tài ở danh sách và chặn xoá admin. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../app/accounts/page.tsx", import.meta.url), "utf8");

test("AccountsPage hiển thị modalError trong cả hộp thoại tạo/sửa và xoá, tránh @null và không gửi refereeTournamentIds cho admin", () => {
  assert.match(src, /const \[modalError, setModalError\] = useState<string \| null>\(null\);/);
  assert.equal((src.match(/\{modalError && <Notice kind="error">\{modalError\}<\/Notice>\}/g) ?? []).length, 2);
  assert.match(src, /delTarget\.username \? `@\$\{delTarget\.username\}` : delTarget\.full_name/);
  assert.doesNotMatch(src, /<strong>@\{delTarget\.username\}<\/strong>/);
  assert.match(src, /u\.role !== "admin" && u\.id !== viewer\.id/);
  assert.match(src, /Trọng tài:/);
});
