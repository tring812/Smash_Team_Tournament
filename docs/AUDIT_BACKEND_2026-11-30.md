# Rà soát backend nhánh `develop` — 30/11/2026

Phạm vi: `backend/` tại commit `fcf6d48` (merge PR #74). Đọc toàn bộ `src/` (routes, services, schemas, auth, liveBus, config) — không xét dòng chú thích. Phần logic thuần `domain/` (tính điểm, bốc thăm, nhánh, xếp lịch) đã có test dày nên chỉ lướt qua. Frontend không chạy lại (đã kiểm tra ở PR #74 trước khi merge).

**Trạng thái:** đã sửa #1–#8 ở nhánh `fix/backend-audit-2026-11` (migration `017_audit_fixes.sql`; test `backend/test/audit.fixes.pglite.test.js`, `audit.fixes.http.test.js`, `live.test.js`). #9 đã xử lý: đăng xuất thu hồi phiên (migration `018_revoked_sessions.sql`), BTC không thấy tài khoản quản trị viên khi tìm, `TRUST_PROXY` cấu hình được.

## Kết quả kiểm tra tự động

| Kiểm tra | Kết quả |
|---|---|
| `npm test` (backend, PGlite) | 236/236 đạt |
| `npm audit --audit-level=low` | 0 lỗ hổng |
| Kiểm chứng lỗi #1, #2, #4 | Viết test thử trên PGlite, chạy thật — cả 3 tái hiện được |

## Điểm tốt đã xác nhận

- Mọi câu SQL đều tham số hoá (`$1, $2`); phần SQL ghép chuỗi chỉ dùng giá trị cố định trong code (`'a'`/`'b'`, `FOR UPDATE`, tên cột hằng).
- Kiểm tra quyền nằm **trong** transaction (`requireOrganizer` với client của transaction).
- Chống CSRF: bắt buộc header `X-Requested-With: fetch` và Origin khớp.
- Mật khẩu băm scrypt; đăng nhập sai tên vẫn băm giả (không lộ tên đăng nhập qua thời gian phản hồi); `session_version` thu hồi phiên khi đổi mật khẩu / khoá tài khoản.
- `config.js` từ chối `DEV_LOGIN` và `pglite:` ở production; `PUBLIC_ORIGIN` phải https.
- API công khai (danh sách đội, trận, BXH) chỉ trả id hồ sơ VĐV — không có MSSV / SĐT / email.

## Danh sách lỗi (nặng → nhẹ)

### 1. BTC chiếm được tài khoản chưa thuộc giải nào — Trung bình–Cao (đã tái hiện)

- **Vị trí:** `backend/src/services/tournamentService.js:271` (`upsertStaff`), `backend/src/services/refereeService.js:50` (`assertManageable`), `:115` (`updateReferee`).
- **Mô tả:** BTC của giải A gọi `PUT /tournaments/A/staff/:userId { role: 'referee' }` với bất kỳ tài khoản đang hoạt động nào (tìm qua `GET /users`), rồi `PATCH /tournaments/A/referees/:userId { password }` để đặt mật khẩu mới. `assertManageable` chỉ chặn tài khoản đang làm ở giải của BTC khác — tài khoản chưa có giải nào (vd quản trị viên vừa tạo cho BTC tương lai) lọt qua.
- **Hậu quả:** chiếm quyền tài khoản ngoài phạm vi giải của mình. Thao tác thêm nhân sự cũng không ghi nhật ký (chỉ có `referee_update`).
- **Hướng sửa:** chỉ quản trị viên được thêm nhân sự qua `PUT /tournaments/:id/staff/:userId` (BTC dùng "Tạo tài khoản trọng tài"); hoặc từ chối thêm tài khoản mà BTC không quản lý được. Thêm test quyền tương ứng.

### 2. Gỡ trọng tài nhưng trận vẫn gán cho người đó — Trung bình (đã tái hiện)

- **Vị trí:** `backend/src/services/refereeService.js:135` (`removeReferee`).
- **Mô tả:** gỡ trọng tài chỉ xoá `court_referees` và `tournament_staff`; `matches.referee_user_id` vẫn trỏ về người đã bị gỡ.
- **Hậu quả:** trọng tài khác mở trận nhận `403 "Trận này đã phân công cho trọng tài khác"` cho tới khi BTC phân công lại bằng tay.
- **Hướng sửa:** khi gỡ, đặt `referee_user_id = NULL` cho các trận chưa kết thúc của giải đó (ghi `match_score_events` / nhật ký như phân công lại).

### 3. Thiếu nhật ký thao tác BTC — Trung bình

- **Vị trí:** nhiều service; danh sách hành động hợp lệ ở `backend/migrations/016_match_referee_audit.sql`.
- **Mô tả:** AGENTS.md yêu cầu ghi `tournament_events` cho thao tác BTC, nhưng các thao tác sau không ghi:
  - thêm đội (dán danh sách, nhập Excel) — `entryService.addEntries`
  - xoá đội — `entryService.removeEntry`
  - tạo nhánh loại trực tiếp — `tournamentService.generateKnockout`
  - thêm / gỡ nhân sự — `tournamentService.upsertStaff`, `removeStaff`
  - mở lại trận — `matchService.reopenMatch` (chỉ có `match_score_events`)
  - sửa / xoá / khôi phục giải — `updateTournament`, `deleteTournament`, `restoreTournament`
- **Hướng sửa:** migration `017_more_audit_actions.sql` tạo lại `tournament_events_action_check` với đủ hành động mới, thêm lời gọi `logEvent` (không ghi MSSV / SĐT / email — chỉ ghi số lượng / trường đổi).

### 4. `player1UserId` / `player2UserId` không kiểm tra → lỗi 500 — Thấp (đã tái hiện)

- **Vị trí:** `backend/src/schemas.js:92-93`, `backend/src/services/entryService.js:106`.
- **Mô tả:** `POST /categories/:id/entries` nhận hai trường này mà không kiểm tra; id không tồn tại → Postgres báo vi phạm khoá ngoại (`23503`) → API trả 500 "Lỗi hệ thống".
- **Hướng sửa:** bỏ hai trường (frontend không gửi) hoặc kiểm tra tồn tại và trả 422.

### 5. Một số thao tác không báo cập nhật trực tiếp — Thấp

- **Vị trí:** `backend/src/routes/categories.js:23` (`PATCH /categories/:id`), `:31` (`DELETE /categories/:id`), `:60` (`DELETE /entries/:id`); `backend/src/routes/tournaments.js` (`POST /tournaments/:id/restore`).
- **Mô tả:** các route này không gọi `touch` / `touchCategory` nên không phát tín hiệu SSE.
- **Hậu quả:** màn hình khác (khán giả, BTC khác) hiển thị dữ liệu cũ tới lần tự làm mới (tối đa 30 giây).
- **Hướng sửa:** gọi `touchCategory` / `touch` như các route ghi khác.

### 6. Kết nối trực tiếp không giới hạn theo IP — Thấp

- **Vị trí:** `backend/src/liveBus.js:68`.
- **Mô tả:** chỉ có giới hạn tổng 1000 kết nối SSE, không giới hạn mỗi IP.
- **Hậu quả:** một máy khách mở nhiều kết nối có thể chiếm hết, người khác chuyển sang chế độ tự làm mới (chậm hơn, không sập).
- **Hướng sửa:** thêm giới hạn số kết nối mỗi IP (vd 10).

### 7. Mở lại trận khi giải đã kết thúc — Thấp (đọc code, chưa chạy)

- **Vị trí:** `backend/src/services/matchService.js:349` (`reopenMatch`) so với `:143` (`lockScorable`).
- **Mô tả:** `reopenMatch` không kiểm tra giải đã `completed`; trận chuyển về `live` nhưng mọi thao tác nhập điểm bị chặn `TOURNAMENT_CLOSED` → trận kẹt.
- **Hướng sửa:** từ chối mở lại khi giải đã kết thúc.

### 8. BTC có thể gỡ hết BTC của giải — Thấp

- **Vị trí:** `backend/src/services/tournamentService.js:284` (`removeStaff`), `:271` (`upsertStaff` đổi vai trò).
- **Mô tả:** BTC gỡ / hạ vai trò mọi BTC, kể cả chính mình; khi đó chỉ quản trị viên khôi phục được.
- **Hướng sửa:** luôn giữ ít nhất 1 BTC (như quy tắc "còn ít nhất 1 quản trị viên").

### 9. Ghi nhận thêm — Thông tin

- **Đăng xuất không thu hồi phiên** (`backend/src/routes/auth.js:34`): chỉ xoá cookie; cookie bị sao chép vẫn dùng được tới khi hết hạn 12 giờ. Có thể tăng `session_version` khi đăng xuất nếu cần.
- **BTC tìm được mọi tài khoản** (`backend/src/services/tournamentService.js:839`, `GET /users`): kể cả quản trị viên (tên đăng nhập, họ tên, vai trò). Liên quan lỗi #1.
- **Giới hạn đăng nhập theo IP** dựa vào `trust proxy = 1`: đúng khi chạy sau đúng 1 reverse proxy; chạy trực tiếp không proxy thì `X-Forwarded-For` giả được và vượt giới hạn.

## Đề xuất thứ tự sửa

Sửa #1–#4 trong cùng một nhánh (`fix/backend-audit-2026-11`): mỗi lỗi kèm test viết trước thấy đỏ rồi mới sửa; #3 cần migration `017`. Các mục #5–#8 có thể làm sau, #9 tuỳ quyết định.
