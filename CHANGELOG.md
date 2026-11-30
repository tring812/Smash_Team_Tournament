# Changelog

Theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/).

## [Unreleased]

### Added
- **Mã đội theo nội dung** (migration `019_group_codes.sql`): khi chia bảng, mỗi đội nhận mã `<mã nội dung>-<bảng><thứ tự>`, vd **MS-A1**, theo đúng thứ tự BTC xếp vào bảng (đổi chỗ 2 đội thì đổi luôn mã). Mã hiện ở danh sách đội, chia bảng tay và xếp lịch; `GET /categories/:id/entries` trả thêm `code`, `group_position`; trận trả thêm `a.code` / `b.code`. Đội đã chia bảng trước đây được đánh số theo thăm phụ.
- **Lưới lịch sân** (trang Xếp lịch sân, migration `020_schedule_slots.sql`): BTC tự xếp **mọi trận** vào lưới giống bảng lịch Excel — hàng là khung giờ, cột là sân. Khung đầu bắt đầu lúc khai mạc, mỗi khung có độ dài riêng (15′ vòng bảng, 40′ bán kết…) và có thể là **khung nghỉ** (Khai mạc, Nghỉ trưa); mỗi ngày thi đấu một tab, chỉ chọn giờ. Kéo thả trận vào ô (hoặc bấm chọn rồi bấm ô), tìm theo mã đội (MS-A1) / tên / bảng, lọc theo nội dung; ô đã có trận chờ thì **hai trận đổi chỗ**; cột *Chưa xếp* liệt kê trận còn lại. Chặn một VĐV ở hai sân cùng khung; cảnh báo vàng khi VĐV đánh 2 khung liền nhau.
  - **Sửa giờ bắt đầu** một khung → khung đó và mọi khung sau trong ngày dời cùng khoảng; **sửa độ dài** → các khung sau dời theo phần chênh; **chèn khung** → các khung sau lùi; **xoá khung trống** → các khung sau kéo lên. Trận chờ trong khung dời theo; trận đã gọi / đang đánh / đã xong giữ giờ đã ghi.
  - **Giờ dự kiến theo thực tế**: trận đang đánh quá giờ → các trận sau trên cùng sân (và trận có VĐV chung ở sân khác) tự lùi giờ dự kiến trên lưới, **màn hình chiếu** và lịch công khai, kèm nhãn "trễ +N′"; khung nghỉ hấp thụ trễ; không bao giờ sớm hơn giờ kế hoạch. Khi trễ, lưới gợi ý nút **Dời các khung từ HH:MM thêm N′** để chép độ trễ vào lịch.
  - API mới: `GET|POST /tournaments/:id/slots`, `PATCH|DELETE /slots/:id` (`409 SLOT_OVERLAP`, `409 SLOT_NOT_EMPTY`), `PUT /matches/:id/placement {slotId, court}` (`409 PLAYER_TAKEN`, `409 CELL_TAKEN`, `409 MATCH_NOT_WAITING`). Trận trả thêm `slotId`, `plannedCourt`, `slotMinutes`. Nhật ký `slot_edit`, `match_place`. Lịch đã xếp trước đây được chuyển thành khung giờ.
- **Đổi tên bảng**: trong chia bảng tay (trước khi lưu) và sau khi đã chia bảng (dải *Tên bảng* trên trang Nội dung & VĐV) — trận, điểm, xếp hạng giữ nguyên, mã đội đổi theo. Thêm `PATCH /categories/:id/groups/:groupId {name}` (`409 GROUP_NAME_TAKEN` khi trùng), nhật ký `group_rename`.
- **Ô tìm kiếm** cặp / VĐV / CLB / mã đội trong chia bảng tay (lọc cả danh sách chưa xếp lẫn ô *Thêm đội vào bảng*) và trong danh sách đội của nội dung.

- **Nhánh thủ công** (trang Nội dung & VĐV, cạnh *Tạo nhánh loại trực tiếp*): khi đã bốc thăm / sắp cặp ở nơi khác, BTC chọn vòng đầu (chung kết, bán kết, tứ kết…) và nhập cặp nào gặp cặp nào; ô *Miễn đấu* cho đội đi thẳng vòng sau. Nội dung có **tranh hạng Ba–Tư** tự có trận tranh 3–4 giữa hai đội thua bán kết. `POST /categories/:id/knockout` nhận thêm `pairs` (không đổi khi bỏ trống).
- **Chia bảng tay** (dưới danh sách đội, trang Nội dung & VĐV): khi đã bốc thăm ở nơi khác (lễ bốc thăm, phần mềm khác), BTC xếp từng đội vào bảng A, B, C… (thêm / bỏ bảng, cảnh báo đội cùng CLB chung bảng) rồi bấm **Lưu bảng & tạo lịch**. Mọi đội phải có bảng, mỗi bảng ≥ 2 đội; số bảng của nội dung đổi theo. Dùng được trước bốc thăm và sau bốc thăm khi chưa trận vòng bảng nào có điểm (thay cách chia hiện tại, có hỏi xác nhận). Dùng lại `POST /categories/:id/draw { groups }`, không đổi API.
- **Nhập Excel: BTC quyết định từng dòng lỗi** thay vì tự bỏ qua. Lỗi có cách xử lý an toàn có nút **Bỏ qua / Vẫn nhập** (mặc định Bỏ qua): MSSV / SĐT sai định dạng → nhập không có MSSV / SĐT; nội dung đơn có ghi đồng đội → bỏ đồng đội; tên CLB quá dài → cắt bớt; không rõ nội dung (vd "Đôi nam" khi giải có hạng A, B) → chọn nội dung cho dòng. Lỗi không xử lý được (thiếu tên, thiếu đồng đội nội dung đôi…) vẫn phải sửa file. Có nút bỏ qua / nhập tất cả.
- **Giới hạn số nội dung tối đa mỗi VĐV trong giải** (`maxCategoriesPerAthlete`, migration `015_athlete_category_limit.sql`): BTC đặt khi tạo giải hoặc trong Thông tin giải (bỏ trống = không giới hạn, vd `2` nội dung); hệ thống chặn ở cả thêm đội hàng loạt và sửa đội (`409 ATHLETE_MAX_CATEGORIES`).
- **Luật điểm riêng cho trận Tranh hạng Ba–Tư** (`fromEnd: 'third'` trong `PUT /categories/:id/round-rules` và thẻ *Luật điểm theo vòng*): mặc định vẫn kế thừa Bán kết nếu không đặt riêng, hoặc đặt riêng (vd Bán kết 3 set 21 điểm BWF, Tranh hạng Ba–Tư 3 set 15 điểm tối đa 15); bổ sung sẵn mẫu **25 điểm, trần 31** và **15 điểm (tối đa 15)**.
- **Tranh hạng Ba–Tư:** BTC có thể bật theo từng nội dung trước khi tạo nhánh. Hai đội thua bán kết gặp nhau với cùng luật điểm bán kết; nội dung chỉ hoàn tất khi cả chung kết và tranh hạng đã có kết quả hoặc đã xử lý xong. Thêm migration `014_third_place.sql`, tuỳ chọn `thirdPlace` ở API tạo/sửa nội dung và trận `thirdPlace` trong API nhánh.
- **Sửa kết quả đã chốt có lý do** trong Trận đấu & trọng tài: BTC sửa tỉ số hoặc kết quả W.O. mà không mở lại trận hay chiếm sân. Nhật ký giữ kết quả trước, sau và người sửa. Thêm `PUT /matches/:id/result` và migration `013_score_correction.sql`.
- **Truất quyền theo VĐV** trong trang Vận động viên: BTC chọn một nội dung hoặc toàn giải, xem các đội bị ảnh hưởng và ghi lý do riêng trong nhật ký. Thêm `POST /athletes/:id/disqualify`.

### Removed
- **Xếp lịch tự động** (hai thẻ *Vòng bảng* / *Loại trực tiếp* và `POST /tournaments/:id/schedule`): thay bằng lưới lịch sân, BTC tự xếp từng trận. Thẻ *Xếp tay từng trận* (bản trước) cũng được thay bằng lưới.

### Fixed
- **Rà soát backend 30/11/2026** (`docs/AUDIT_BACKEND_2026-11-30.md`, migration `017_audit_fixes.sql`):
  - **Bảo mật:** BTC không còn chiếm được tài khoản có sẵn (do quản trị viên tạo, hoặc BTC phụ bị hạ xuống trọng tài) bằng cách thêm vào giải mình làm trọng tài rồi đặt lại mật khẩu. BTC chỉ đổi tên / đặt lại mật khẩu / khoá tài khoản trọng tài do giải mình tạo (`users.created_for_tournament_id`; tài khoản BTC đã tạo trước đây được điền lại từ nhật ký).
  - Gỡ trọng tài khỏi giải → các trận chưa xong đang phân công riêng cho người đó trở về *chưa phân công*, không còn chặn trọng tài khác (`DELETE /tournaments/:id/referees/:userId` trả thêm `unassignedMatches`).
  - Nhật ký BTC ghi thêm: thêm đội (chỉ số lượng), xoá đội, tạo nhánh, mở lại trận, thêm / gỡ nhân sự, sửa / xoá / khôi phục giải.
  - `POST /categories/:id/entries` bỏ qua `player1UserId` / `player2UserId` (id không tồn tại từng gây lỗi 500).
  - Sửa / xoá nội dung, xoá đội, khôi phục giải giờ báo kênh trực tiếp → màn hình khác cập nhật ngay thay vì đợi tới 30 giây.
  - Kênh trực tiếp giới hạn **10 kết nối mỗi IP** (ngoài tổng 1.000) — một máy khách không chiếm hết được.
  - Không mở lại trận khi giải đã kết thúc (`409 TOURNAMENT_CLOSED`) — trước đây trận về "đang đánh" rồi kẹt vì không nhập điểm được.
  - Giải luôn còn ít nhất 1 BTC: gỡ / hạ xuống trọng tài BTC cuối cùng bị chặn (`409 LAST_ORGANIZER`).
  - **Đăng xuất thu hồi phiên phía máy chủ** (migration `018_revoked_sessions.sql`): bản sao cookie không dùng lại được sau khi đăng xuất; thiết bị khác vẫn đăng nhập. Phiên đã thu hồi tự dọn khi hết hạn.
  - BTC tìm tài khoản (`GET /users`) không còn thấy tài khoản quản trị viên.
  - Biến môi trường mới `TRUST_PROXY` (mặc định `1`): số reverse proxy phía trước API; chạy trực tiếp đặt `0` để không tin `X-Forwarded-For`.
- **Sửa 4 lỗi điều phối sân, khôi phục trận, thời lượng xếp lịch và biên bản 1 set:**
  - Giảm số sân của giải (`PATCH /tournaments/:id`) tự bỏ gán sân vượt ngưỡng ở các trận chưa gọi (`called_at IS NULL`) và `planned_court`; `courtBoard` không còn hiện sân ảo và hộp thoại **Dời trận** đặt lại sân rỗng khi sân cũ nằm ngoài cấu hình mới.
  - Huỷ truất quyền (`POST /entries/:id/reinstate`) kiểm tra trùng sân/VĐV theo khung giờ cho các trận `scheduled` khôi phục lại; nếu khung giờ cũ đã bị chiếm hoặc sân cũ đã xoá thì trả trận về hàng chờ chưa xếp giờ (`pending`).
  - Migration `017_match_slot_minutes.sql` lưu `slot_minutes` theo từng trận khi xếp lịch để lần xếp giai đoạn còn lại và thao tác **Dời trận** tính đúng thời điểm kết thúc khi BTC ghi đè `slotMinutes`.
  - Biên bản trận thể thức **1 set** (`RallySheet`, `rally.ts`, `rally.js`) hiển thị đúng vạch **"Đổi sân"** tại điểm nghỉ giữa game thay vì **"Nghỉ"**.
- **Đồng bộ giới hạn sân, thứ tự nhánh khi dời/xếp lịch, BXH và bàn trọng tài 1 set:**
  - Xếp lịch không còn cho phép nhập số sân vượt quá số sân cấu hình của giải (chỉ dùng để giảm sân theo buổi); giảm số sân của giải bị chặn nếu đang có trận chiếm sân ở sân bị bỏ và tự dọn phân công trọng tài ở các sân đó.
  - Dời trận ở vòng loại trực tiếp kiểm tra thứ tự cả trận dẫn vào lẫn trận kế tiếp (kể cả tranh hạng Ba–Tư); xếp lại nhánh khi có trận dẫn vào đang đánh/đã gọi cũng giữ khoảng chờ trước khi xếp vòng sau.
  - Xếp hạt giống từ vòng bảng cho số bảng lẻ / có suất miễn đấu (vd 3 bảng lấy 2) đặt đúng nhất và nhì cùng bảng vào hai nửa nhánh đối diện và tránh gặp lại vòng 1.
  - BXH vòng bảng bổ sung tiêu chí **Tổng số điểm thắng** (`pointsFor`) sau hiệu số điểm khi nhóm ≥ 3 đội vẫn bằng nhau, trước khi xét bốc thăm phụ.
  - Bàn trọng tài ở thể thức **1 set** (vd 1 set 25 điểm chạm 31) tự nhắc nghỉ 60s và đổi sân tại điểm giữa (13 điểm).
- **Xếp lịch vòng bảng và loại trực tiếp không còn trùng nhau:** khi xếp lịch một giai đoạn, bộ xếp lịch giữ lại các trận đã xếp ở giai đoạn còn lại và các trận chưa gọi đang giữ lịch làm ràng buộc theo khung giờ, sân và VĐV.
- **Giải đã xoá không còn nhập điểm được**: sau khi xoá (mềm) một giải, trọng tài / BTC / quản trị viên vẫn bắt đầu trận, bấm điểm và lưu tỉ số được, và giải bị chuyển sang "Đang diễn ra" dù đã xoá (lỗi từ bản lưu điểm nhanh hơn). Nay mọi thao tác nhập điểm trên giải đã xoá bị từ chối (`403`), như các thao tác khác — chỉ khôi phục được giải.
- **Tắt / deploy backend không còn treo 10s**: khi có màn hình đang theo dõi trực tiếp (SSE), máy chủ chờ tới hạn rồi thoát lỗi (mã 1) và bỏ qua đóng kết nối DB. Nay đóng các luồng trực tiếp trước rồi mới tắt; màn hình tự kết nối lại sau 5s.
- Không cho thay VĐV của đội đã thi đấu, kể cả khi kết quả cũ đang ở trạng thái huỷ chờ khôi phục. Không mở lại trận dẫn vào nếu trận vòng sau đã được gọi vào sân.
- **Trọng tài bấm điểm lưu nhanh hơn** (trước ~2s mỗi điểm): mỗi điểm / hoàn tác trên Bàn điểm (`POST /matches/:id/rallies`, `DELETE /matches/:id/rallies/last`) chỉ còn ~6 lượt gọi DB thay vì ~11 — khoá trận đọc luôn vai trò và trọng tài sân, ghi biên bản + tỉ số + trạng thái giải trong một câu lệnh và trả luôn trận + biên bản, không đọc lại. Backend giữ kết nối DB rảnh 5 phút (trước là 10 giây) kèm TCP keep-alive nên không phải mở kết nối mới sau mỗi pha cầu. Đo với backend ở VN và DB Supabase Singapore: ~0,7–0,9s mỗi điểm thay vì ~2–3,5s. Không đổi API.
- **Biên bản cộng set cho người thắng game**: game đã xong có thêm cột **Set** cuối khối (số set mỗi bên đã thắng tới hết game đó, bên thắng được +1, tô xanh) và tiêu đề khối ghi "… thắng game"; đầu trang Biên bản ghi **Set 1–0** kèm điểm từng game thay vì chỉ điểm. Bỏ nhãn **G** / **N** cạnh tên VĐV (người giao / nhận đầu game vẫn thấy qua số 0 ở cột đầu).
- CI chạy các bài kiểm thử frontend, gồm tương thích API bảng đấu, để tránh tái phát lỗi “API không tồn tại”.
- Bảng đấu và tìm VĐV tự dùng API bảng xếp hạng từng nội dung khi máy chủ chưa hỗ trợ API tổng hợp, thay vì hiện “API không tồn tại”. Vẫn ưu tiên một request trên máy chủ mới; không che lỗi quyền hoặc lỗi dữ liệu.
- Tạm hoàn tác bản tối ưu font khi điều tra lỗi bảng đấu; phần font được áp dụng lại sau khi bổ sung tương thích API bảng xếp hạng, không thay đổi API hoặc dữ liệu.
- Khi chọn người giao đầu tiên tự chuyển giải sang đang diễn ra, các màn hình khác cập nhật trạng thái giải ngay qua kênh trực tiếp; các điểm tiếp theo vẫn chỉ tải lại trận bị đổi.
- **Tài khoản trọng tài tạo ở trang Tài khoản phân công được ngay**: trước đây tài khoản tạo ở đây chưa thuộc giải nào nên không hiện trong ô phân công trọng tài của trận / sân (máy chủ cũng từ chối). Nay hộp **Tạo tài khoản** có mục **Làm trọng tài giải** (chọn một hoặc nhiều giải chưa kết thúc) — tạo tài khoản và thêm vào giải trong cùng một giao dịch, ghi nhật ký giải. Ô phân công gom theo *Trọng tài* / *Ban tổ chức* và nhắc đường thêm trọng tài khi giải chưa có ai. `POST /admin/users` nhận thêm `refereeTournamentIds` (lỗi mới `422 TOURNAMENT_NOT_FOUND`), trả thêm `refereeTournamentIds`.
- **Gõ chữ trong hộp thoại không còn bị nhảy ô** (vd Tạo tài khoản, Tạo tài khoản trọng tài, Sửa VĐV, Sửa nội dung): trước đây mỗi phím gõ làm hộp thoại đặt lại focus về ô đầu tiên, nên chữ gõ ở ô Tên đăng nhập / Mật khẩu nhảy sang ô Họ tên và bộ gõ tiếng Việt bị ngắt giữa chừng. Nay focus chỉ đặt một lần khi mở hộp thoại.
- **Bảng điểm không còn lùi về tỉ số cũ** khi có điểm liên tục: trước đây mỗi lần tải lại (do có thay đổi trực tiếp hoặc tới chu kỳ làm mới) chạy song song với lần trước, response về sau cùng thắng nên trang công khai / màn hình TV / điều phối sân đôi khi hiện tỉ số cũ trong giây lát. Nay lần tải mới huỷ lần tải còn dở và chỉ kết quả mới nhất được hiển thị.
- **Phục hồi trận không còn nhận trùng sân/VĐV**: mở lại trận và huỷ truất quyền kiểm tra sân, VĐV đang bận (kể cả khác nội dung) trước khi chấp nhận trạng thái chiếm sân. Nếu có xung đột, toàn bộ thao tác bị huỷ với `409 COURT_BUSY` / `PLAYER_BUSY`; BTC giải phóng sân/VĐV rồi thử lại. Không đổi endpoint, không cần migration mới.
- **Sửa đội không còn cho phép trùng VĐV trong cùng nội dung**: `PATCH /entries/:id` từ chối với `409 ATHLETE_ALREADY_ENTERED` nếu một trong hai VĐV đã thuộc đội khác, tránh sinh trận VĐV đấu với chính mình. Vẫn cho phép đảo thứ tự thành viên trong cùng đội và tham gia nhiều nội dung; thao tác bị từ chối không để lại thay đổi hồ sơ hoặc nhật ký.
- **Không nhận trùng sân/VĐV khi ghi điểm trực tiếp**: thao tác chọn người giao hoặc ghi điểm đầu tiên kiểm tra sân (nếu có) và VĐV rảnh trước khi chuyển trận sang `live`; xung đột báo `COURT_BUSY` / `PLAYER_BUSY`, không ghi dữ liệu một phần. Giữ bước xác nhận kết quả để cập nhật bảng/nhánh và giải phóng sân.
- **Bàn điểm sau khi xác nhận** hiện tỉ số cuối (vd 21–0) thay vì 0–0, và giữ biên bản để xem.
- **Bàn điểm khoá khi giải "Đã kết thúc"**: trước đây máy chủ từ chối nhưng giao diện vẫn cho chọn bên giao và bấm điểm, số điểm hiện lên rồi giữ nguyên. Nay hiện banner "Giải đã kết thúc — khoá nhập điểm" và làm mờ mọi nút; thao tác bị máy chủ từ chối thì **trả điểm về như trước**. Mọi API trả trận có thêm `tournamentStatus`.
- **Gọi vào sân không còn ghi đè giờ / sân dự kiến**: trước đây bấm "Gọi vào sân" đổi giờ dự kiến thành giờ gọi (vd 18:00 → 17:27), rút về thì trận mang giờ mới và sân cũ nên bị đẩy lên đầu hàng chờ. Nay giờ gọi lưu riêng (`called_at`), sân dự kiến cất ở cột mới `planned_court`; **Rút về** trả lại đúng giờ và sân dự kiến. **Migration 009** thêm cột và sửa lại các trận đã bị ghi đè (lấy giờ / sân dự kiến từ nhật ký gọi trận).

### Changed
- **Dời trận** (Trận đấu & trọng tài, Điều phối sân) với trận chờ: chọn **khung giờ trên lưới + sân** thay cho nhập ngày giờ tự do; trận đang ở sân vẫn chỉ **chuyển sân**. `PATCH /matches/:id {scheduledAt}` vẫn nhận (giờ trùng một khung → trận vào khung đó, không thì ra khỏi lưới) nhưng giao diện không dùng nữa.
- **Màn hình chiếu**: mỗi sân có dòng **Kế tiếp** (trận tiếp theo của sân, giờ dự kiến); trận quá giờ hiện "QUÁ GIỜ +N′"; *Trận sắp tới* xếp theo giờ dự kiến, kèm sân, giờ kế hoạch gạch ngang và nhãn "trễ".
- Danh sách đội của nội dung **thu gọn** mặc định khi có hơn 8 đội (bấm để mở), cuộn trong khung thay vì kéo dài cả trang.
- **BTC chọn trọng tài theo từng trận, trọng tài chỉ thấy và chọn đúng trận của mình:** tài khoản trọng tài không còn thấy hay tự nhận các trận chưa phân công trên `/ref` (`403 FORBIDDEN` khi thử bắt đầu/chấm trận chưa gán hoặc đã gán cho người khác); chỉ trọng tài được BTC chọn trực tiếp cho trận (hoặc phụ trách sân của trận nếu trận không gán riêng) mới thấy trận trong hàng đợi và nhập điểm được. BTC có thể chọn **Trọng tài trận** trực tiếp ngay trên từng thẻ sân, gợi ý trận và hàng chờ của **Điều phối sân** hoặc lọc **Chưa chọn TT** ở **Trận đấu & trọng tài** (hỗ trợ truyền thêm `refereeUserId` khi gọi trận `POST /matches/:id/call`, ghi nhật ký `assign_referee` ở migration `016_match_referee_audit.sql`, kèm cảnh báo khoá bàn điểm khi mở trực tiếp `/ref/[matchId]` của trận không thuộc quyền mình).
- **Tối ưu giao diện điện thoại cho khung dùng chung, Trọng tài và Ban tổ chức:** thanh điều hướng và khoảng đệm gọn hơn trên màn hình nhỏ; hộp thoại trượt đáy (`bottom-sheet`) và cỡ chữ ô nhập chống tự phóng to trên iOS; trọng tài đăng nhập xong được đưa thẳng vào `/ref` kèm lối tắt **Bàn trọng tài** trên thanh đầu, thanh tab đáy và trang chủ, cùng bộ lọc sân / nhóm *Cần chấm ngay* ở `/ref`; bàn điểm trọng tài (`/ref/[matchId]`) thu gọn đầu trang, đưa trạng thái đồng bộ lên đầu, cố định thẻ xác nhận kết quả ngay dưới nút thao tác (trước biên bản), hỗ trợ chạm nhanh chống chọn chữ; khu Ban tổ chức có thanh chuyển nhanh nằm ngang trên điện thoại và hiển thị dạng thẻ cho Điều phối sân, Trận đấu & trọng tài, Danh sách VĐV nội dung và Nhật ký.
- Bo tròn toàn bộ khung giao diện Atlas, gồm nút, bộ lọc, thẻ, bảng, ô nhập và hộp thoại.
- Ô chọn ngày, sân và các danh sách xổ xuống dùng mũi tên đỏ; trên trình duyệt hỗ trợ, phần danh sách cũng bo góc, nền than và tô đỏ mục đã chọn.
- Thanh điều hướng chỉ còn **Tra cứu BXH** và **Tra cứu lịch đánh**. Chọn giải sẽ mở đúng mục cần xem; logo vẫn về trang chủ và **Bàn trọng tài** nằm trong menu tài khoản.
- Truất quyền ở vòng bảng chỉ huỷ các trận chưa chốt. Kết quả đã chốt vẫn tính cho đối thủ; đội bị truất quyền không được xếp hạng hoặc đi tiếp.
- Dùng Atlas Studio trên toàn bộ giao diện Smash Team: nền than, ánh đỏ và chữ sáng cho cả bảng, biểu mẫu, hộp thoại và bàn điểm. Bản in/PDF biên bản vẫn nền trắng; không đổi quy trình thi đấu hoặc quyền quản lý.
- Tiêu đề tab trình duyệt đổi thành “Smash Team Championship”.
- Dependabot theo dõi cả gói npm của `backend/` và `frontend/` (trước chỉ GitHub Actions): mỗi tuần mở PR nâng bản minor/patch (gộp theo thư mục) và PR riêng cho bản major / bản vá lỗ hổng.
- PR Dependabot cho gói npm mở vào `develop` thay vì `main`, đi cùng luồng phát hành develop → main như các thay đổi khác, nên PR phát hành không còn xung đột ở `package-lock.json`. Bỏ qua bản major của `typescript` (bản 7 làm hỏng test frontend) và `@types/node` (giữ khớp Node 22 đang chạy).
- Thanh điều hướng desktop có nền trượt giữa các mục tra cứu; tắt chuyển động khi thiết bị bật chế độ giảm chuyển động.
- Áp dụng lại font Inter/Barlow tự phục vụ bằng WOFF2 gộp Latin/tiếng Việt, preload từ HTML và giữ độ đậm, chữ nghiêng, font dự phòng. Build không còn cần tải font từ Google; giữ nguyên bản sửa lỗi bảng đấu.
- **Tìm VĐV nhanh hơn, bấm 1 lần ra hồ sơ VĐV**: chọn tên trong danh sách → hồ sơ gồm **mọi trận** của VĐV (không chỉ trận tới) và **bảng đấu** của họ ngay bên cạnh, giống nhau ở tab Lịch thi đấu và Bảng đấu (trước: tab Bảng đấu chỉ có trận tới). Chọn tên / gõ chữ không còn gọi lại máy chủ Next mỗi lần đổi `?q=` / `?p=` (`history.replaceState` thay `router.replace`), nên hồ sơ hiện ngay; chạm vào ô tìm là tải sẵn lịch + bảng xếp hạng. **Xoá hết chữ** trong ô tìm (không chỉ nút ✕) về ngay lịch / bảng chung.
- **Tìm VĐV (khách) theo 2 bước** ở Lịch thi đấu và Bảng đấu: gõ tên → **chỉ hiện danh sách tên** (họ tên, CLB, nội dung) để VĐV chọn đúng mình, lịch / bảng chung tạm ẩn; bấm chọn → **chỉ còn lịch thi đấu** (giờ, sân, đối thủ, tỉ số, trận tới, bảng + hạng) **hoặc chỉ các bảng** của VĐV đó. Trước đây vừa gõ đã hiện lịch của người khớp ngay trong khung tìm, bên dưới vẫn là lịch chung của cả giải. VĐV đã chọn nằm trên URL (`?p=`) nên giữ nguyên khi chuyển tab và chia sẻ được.
- Trang giải / TV / điều phối sân không còn tải cả lịch + bảng xếp hạng **hai lần** khi vừa mở (đổi chu kỳ làm mới lúc kênh trực tiếp nối xong từng kích hoạt tải lại); tab Bảng đấu / Loại trực tiếp không tải cả lịch khi không tìm VĐV.
- **Trang giải tải nhanh hơn**: bảng xếp hạng mọi nội dung lấy trong **một** request `GET /tournaments/:id/standings` (trước: một request + một lần kiểm quyền cho mỗi nội dung). Chuyển qua lại Lịch thi đấu / Bảng đấu / Loại trực tiếp hiện ngay dữ liệu vừa xem rồi làm mới ngầm thay vì trang trắng chờ tải. Thanh điều hướng tải danh sách giải song song với thông tin đăng nhập và không tải lại mỗi lần chuyển trang (làm mới sau 30 giây, khi đổi tài khoản hoặc vừa tạo giải).
- **Thao tác BTC không còn chờ tải lại cả trang**: phân công trọng tài (trận và sân) đổi ngay trên màn hình, chỉ khoá đúng ô đang lưu (các ô khác chọn tiếp được), lỗi thì báo và trả về trạng thái thật. Gọi vào sân, rút về, chuyển sân chỉ tải lại bảng sân; dời trận ở trang Trận đấu chỉ thay đúng trận đó. Trước đây mỗi thao tác tải lại thông tin giải, toàn bộ danh sách trận và danh sách BTC, ô chọn nhảy về tên cũ 1–2 giây. Bốc thăm, xếp lịch, sửa đội, mở lại trận vẫn tải lại toàn bộ.
- **Màn hình trực tiếp tải ít hơn nữa**: gọi vào sân, rút về, dời trận và bắt đầu trận giờ chỉ làm trang giải / TV tải lại **đúng trận đó** (trước đây tải lại cả lịch tới 1.000 trận); xác nhận kết quả chỉ tải trận vừa xong, trận nhận đội thắng và bảng xếp hạng / nhánh của nội dung đó. Mỗi điểm, trang giải / TV gọi `GET /matches/:id?rallies=0` — không còn tải cả biên bản trận chỉ để bỏ đi (~1 KB thay vì vài chục KB cuối trận, bớt một truy vấn). Trang **Biên bản** cập nhật ngay theo kênh trực tiếp thay vì hỏi máy chủ mỗi 5 giây, và thôi tải lại khi trận đã xong. Sự kiện SSE có thêm `categoryIds`.
- **Mỗi điểm chỉ tải lại đúng trận đó**: trước đây mỗi pha cầu khiến mọi trang giải / màn hình TV đang mở tải lại toàn bộ lịch thi đấu (tới 1.000 trận) cùng bảng xếp hạng từng nội dung. Nay kênh trực tiếp báo kèm phạm vi: chỉ tỉ số / biên bản / trọng tài của một trận đổi → trang chỉ gọi `GET /matches/:id` cho trận đó; gọi sân, dời trận, xác nhận kết quả, bốc thăm… vẫn tải lại toàn bộ như cũ. Bảng điều phối sân vẫn tải lại với mọi thay đổi. `data` của sự kiện SSE `changed` đổi từ dấu thời gian sang `{"kind":"match","matchIds":[…]}` / `{"kind":"structure"}` (client cũ vẫn chạy: coi mọi sự kiện là thay đổi toàn bộ).
- **Kiểm tra quyền xem gọn hơn**: xem bảng xếp hạng / danh sách đội / nhánh đấu của một nội dung và mở trang giải khi đã đăng nhập chỉ cần 1 truy vấn kiểm quyền thay vì 2 (trang giải tải lại bảng xếp hạng của từng nội dung mỗi khi có điểm). Quy tắc quyền không đổi.
- **Bỏ bước Bắt đầu trận bắt buộc (vấn đề số 2)**: trọng tài chọn người giao rồi ghi điểm trực tiếp; không còn nút hay request `/start` trên Bàn điểm, không yêu cầu sân để mở ghi điểm. Nút cuối trận trở về **Xác nhận kết quả**. API `/matches/:id/start` chỉ giữ tương thích giao diện cũ; bỏ lỗi `MATCH_NOT_STARTED` trong luồng ghi điểm. Giữ migration 012 và nhật ký cũ, không cần migration mới; không gỡ bản sửa vấn đề 1 và 3.
- **Giảm tải khi xem và điều hành giải**: gộp các GET trùng đang chạy trong cùng tab, không lưu cache kết quả/phiên; huỷ request khi đổi trang hoặc bộ lọc, tránh polling chồng nhau và tải lại khi quay về tab. Tab ẩn không tải lại theo sự kiện SSE. Công cụ Excel chỉ tải khi mở mục Nhập / xuất; nhánh đấu và kết quả tìm VĐV tách thành phần tải theo nhu cầu.
- **Admin gọn và dễ điều hành hơn**: menu chia nhóm, thu gọn thanh bên trên máy tính; menu điện thoại hỗ trợ Esc và giữ focus. Tổng quan có tiến độ, sân trống, trận trên sân và lối tắt; cấu hình/thao tác nhạy cảm được thu gọn riêng. Điều phối sân có bộ lọc trạng thái kèm số lượng, không thay đổi nghiệp vụ nhận sân.
- **Bỏ chế độ Tối**: xoá bộ chọn giao diện Hệ thống / Sáng / Tối ở sidebar BTC Hub và menu tài khoản; web cố định giao diện sáng (máy đặt chế độ Tối cũng hiện sáng), lựa chọn cũ lưu trên máy được xoá.
- **Bốc thăm** hỏi xác nhận trước khi bốc; **Bốc thăm lại** cảnh báo số trận đã xếp lịch sẽ mất lịch.
- **Xếp lịch** báo thêm số lượt VĐV không được nghỉ (đánh 2 khung giờ liền nhau); kết quả API có `noRest`.
- **Điều phối sân**: hỏi lại khi gọi trận trước giờ khai mạc và khi rút về trận đã có điểm; hộp Chuyển sân làm mờ sân hiện tại / sân đang có trận.
- **Trận đấu & trọng tài**: thêm bộ lọc **Mời ra sân**.
- **Thanh điều hướng**: "Lịch thi đấu ▾" mở danh sách giải để chọn (đang diễn ra → sắp diễn ra → nháp → đã kết thúc), khỏi phải cuộn trang chủ. Mục **"Trọng tài" chỉ hiện với tài khoản có nhiệm vụ trọng tài** (vai trò trọng tài của giải, phụ trách sân, hoặc được gán trận); admin không còn thấy mục này.
- **Menu tài khoản gom phần quản lý**: danh sách giải mình quản lý được (admin: mọi giải; BTC: giải mình là BTC) dẫn vào trang quản trị, "Tạo giải mới" (admin), "Quản lý tài khoản" (admin) hoặc "Đổi mật khẩu", chọn giao diện, đăng xuất. Bỏ mục "Tạo giải" khỏi thanh trên.
- Điện thoại: thanh tab đáy Trang chủ · Lịch đấu (mở bảng chọn giải) · Trọng tài.
- Trang chủ: banner gọn hơn, danh sách giải lên ngay dưới banner (trước phần giới thiệu tính năng), cùng thứ tự với bảng chọn giải.
- Bỏ bộ chọn giao diện ở chân trang và ở trang Tài khoản (đã có trong menu tài khoản).
- `GET /tournaments` trả thêm `my_role` (`organizer` | `referee` | `null`) và `is_referee` theo người xem.

### Fixed
- **Nhập Excel bỏ qua nhầm người "trùng"**: trước đây người ở tab này bị so với mọi tab khác cùng vào một nội dung (vd "ĐƠN NAM A" và "ĐƠN NAM B" gộp vào "Đơn nam") rồi âm thầm "đã đăng ký — bỏ qua". Nay trùng trong file **chỉ xét trong cùng tab**; trùng ở tab khác → báo lỗi chỉ rõ tab + dòng. Người đã có trên hệ thống vẫn tự bỏ qua như cũ.

### Added
- **Biên bản diễn biến điểm dưới Bàn điểm** theo mẫu biên bản giấy: mỗi pha cầu một cột, số ghi ở hàng người giao pha kế tiếp, G/N đầu game, vạch "Nghỉ" / "Đổi sân", ✎ khi sửa người giao hoặc BTC sửa tay, ⏳ cho pha chưa lưu (mất mạng). Trang chỉ xem `/bien-ban/<matchId>` (công khai, tự làm mới) có **In / Tải PDF** khổ A4 ngang; nút **Biên bản** ở trang Trận đấu & trọng tài và trên thẻ trận công khai.
- **Chọn người giao và người nhận khi đánh đôi**: đầu mỗi game chọn đội giao → ai giao → ai nhận; máy tự tính vị trí trái/phải và người giao mọi pha sau theo luật BWF; nhãn giao/nhận kèm tên; **Sửa người giao** chọn đúng VĐV.
- API biên bản: `POST /matches/:id/rallies`, `DELETE /matches/:id/rallies/last`, `GET /matches/:id` trả thêm `rallies`. **Migration 010** (`match_rallies`; nhật ký thêm sửa người giao / hoàn tác pha cầu / xác nhận kết quả).
- **Xoá giải**: mục "Vùng nguy hiểm" cuối trang Tổng quan (quản trị viên hoặc người tạo giải), gõ lại đường dẫn để xác nhận, không xoá được giải đang diễn ra. Xoá mềm — **khôi phục trong 7 ngày** ở trang chủ (mục "Giải đã xoá"), quá hạn máy chủ xoá hẳn toàn bộ dữ liệu của giải. API `DELETE /tournaments/:id`, `POST /tournaments/:id/restore`, `GET /deleted-tournaments`; **migration 011** (`tournaments.deleted_at`, `deleted_by`).
- **Sửa thông tin giải** ở trang Tổng quan: tên, đường dẫn (slug), địa điểm, giờ bắt đầu, số sân, phút/trận; đổi số sân / phút mỗi trận thì hỏi có xếp lại lịch các trận chưa đánh không. `PATCH /tournaments/:id` nhận thêm `slug`.
- **Nhập Excel — Tạo nội dung còn thiếu**: file chia hạng (Bảng A / B…) mà giải chưa có nội dung theo hạng → hộp xem trước liệt kê các nội dung Nội dung × Hạng (vd "Đơn nam A", mã MSA) kèm số dòng; một nút tạo hết (chép luật điểm, số bảng của nội dung gốc) và file tự xếp lại theo nội dung mới.
- **Nhập Excel — cột Ghi chú**: dòng có ghi chú chứa "sai", "chưa", "nợ", "chuyển" (không phân biệt dấu, nguyên từ) được gắn **Cần kiểm tra**; BTC tick dòng nào mới nhập dòng đó.
- **Nhập Excel — tiến độ & nhanh hơn**: các nội dung không chung VĐV được nhập song song (tối đa 4 cùng lúc; VĐV đánh nhiều nội dung vẫn nhập lần lượt để không tạo trùng hồ sơ), hiện "Đã nhập k/n nội dung…". Bảng tổng hợp có thêm số **VĐV đánh nhiều nội dung**.
- **Bảng tổng hợp khi nhập Excel / CSV**: đầu hộp xem trước có các ô **Hợp lệ** (đội sẽ nhập) · **Có lỗi** · **Cần xác nhận** (trùng tên) · **Trùng** (đã có trên hệ thống hoặc lặp lại trong cùng tab → bỏ qua), bảng **phân loại theo nội dung** (hợp lệ / lỗi / trùng từng nội dung; lỗi không xác định được nội dung gom vào dòng riêng), và danh sách dòng lỗi cần xử lý ngay bên dưới.
- **Trùng tên khi nhập VĐV**: người không có MSSV/SĐT trùng tên người khác và **khác CLB** → hộp xem trước hỏi **Người khác** (mặc định) / **Cùng người**; chọn "người khác" thì server tạo hồ sơ riêng (`player1NewAthlete` / `player2NewAthlete`) thay vì báo "đã đăng ký". Nhiều hồ sơ cùng tên mà đúng 1 người cùng CLB → tự nhận đúng người đó.
- **Nhập Excel không còn dừng giữa chừng**: mỗi nội dung ghi độc lập; nội dung lỗi được báo riêng (giữ hộp xem trước, đội đã vào tự bỏ qua khi nhập lại), các nội dung khác vẫn vào. Email sai định dạng bị bỏ qua kèm cảnh báo thay vì làm hỏng cả nội dung (cả ở client lẫn server).
- **Dán danh sách** nhận thêm MSSV và SĐT: `tên ; CLB ; MSSV ; SĐT` (đôi: `A / B ; CLB ; MSSV A / MSSV B ; SĐT A / SĐT B`).
- **Kết quả tìm VĐV gọn hơn**: danh sách chỉ còn thẻ nhỏ (họ tên + các nội dung; trùng tên thì kèm CLB); bấm → trang cuộn mượt tới **khung chi tiết** riêng dưới danh sách (trận tới, từng nội dung, từng trận), có nút đóng, nhận focus bàn phím. Tìm từ khoá khác ra đúng 1 người thì khung tự mở lại (trước đây đóng một lần là không tự mở nữa). Ô tìm chỉ còn 1 dấu ✕ (ẩn nút xoá mặc định của trình duyệt); nhãn "Sân N" và tiêu đề bảng lịch không còn xuống dòng.
- **Thẻ kết quả tìm VĐV** (thiết kế lại ô tìm): mỗi VĐV một thẻ gộp mọi nội dung (CLB, nội dung + bảng, trận tới); bấm để xem từng trận (giờ, sân, vòng, đối thủ, tỉ số, Thắng/Thua theo góc nhìn VĐV). Ưu tiên khớp tên, chỉ hiện theo CLB / trường khi không ai khớp tên (có nhãn). Từ khoá có dấu so khớp đúng dấu ("bằng" không còn khớp "Bàng"); không ai đúng dấu thì hiện kết quả bỏ dấu kèm thông báo.
- **Phân biệt VĐV trùng tên trên trang công khai**: API trận / bảng xếp hạng trả thêm `players: [{athleteId, name}]` (chỉ mã hồ sơ, không MSSV/SĐT) → hai người trùng tên khác MSSV là hai thẻ riêng, gắn nhãn "trùng tên — xem CLB".
- **BTC tự quản lý tài khoản trọng tài** (Quản trị › Ban tổ chức, `GET/POST /tournaments/:id/referees`, `PATCH/DELETE /tournaments/:id/referees/:userId`, migration `008_referee_accounts`): tạo tài khoản (tên đăng nhập gợi ý từ họ tên, mật khẩu ngẫu nhiên, hiện một lần kèm nút sao chép), đổi tên, đặt lại mật khẩu, khoá / mở khoá, gỡ khỏi giải (khoá tài khoản nếu không còn làm giải nào). BTC không sửa được tài khoản đang làm ở giải của BTC khác; ghi nhật ký, không ghi mật khẩu.
- **Ô tìm VĐV** trên tab Lịch thi đấu và Bảng đấu: gõ tên (không dấu cũng được) hoặc CLB → lịch chỉ còn trận của người đó, bảng đấu chỉ còn bảng có tên họ (dòng tô vàng), ô tóm tắt "MS Bảng C · hạng 3". Giữ `?q=` khi chuyển tab, chia sẻ được. Tab Bảng đấu mặc định hiện mọi nội dung đã bốc thăm (có nút "Tất cả nội dung").
- **Nhập file đăng ký dạng Google Sheets của BTC**: sheet câu trả lời Form có rẽ nhánh (nhiều cột "nội dung", MSSV đồng đội không ghi "partner"), cột **"Đăng kí bảng đấu" = hạng** (Bảng A / Bảng B → nội dung "Đôi nam A" / "Đôi nam B"; giải không chia hạng thì gộp và báo), và **mỗi nội dung một sheet** (tên sheet "ĐÔI NAM A", đôi = 2 dòng cùng STT "ĐỘI n"). Bản xem trước cho **chọn sheet** (mặc định chỉ sheet theo nội dung); bỏ qua cột link minh chứng / chuyển khoản.
- **Luật điểm theo vòng** (migration `007_round_rules`, `PUT /categories/:id/round-rules`): vòng bảng, mọi vòng loại trực tiếp, và từng vòng (tứ kết / bán kết / chung kết… đếm ngược từ chung kết, đặt được trước khi có nhánh); điểm 21/15/11 hoặc tuỳ chỉnh, 1 game / 2/3 / 3/5. Khoá theo từng trận đã bắt đầu (`RULES_LOCKED`). Bàn điểm, kiểm tra tỉ số và trang công khai dùng luật của vòng.
- **Bàn điểm: bên giao cầu & ô giao** (bên thắng pha giao tiếp; điểm chẵn → ô phải, lẻ → ô trái), hoàn tác trả lại bên giao, nút sửa bên giao.
- **Nhắc nghỉ & đổi sân**: nghỉ 60 s khi bên dẫn chạm nửa số điểm (11/8/6), nghỉ 2 phút + đổi sân giữa game, đổi sân ở game quyết định; đếm ngược, rung máy, tự đổi bên trên màn hình.
- **Giao diện Hệ thống / Sáng / Tối** (menu tài khoản, sidebar quản trị), lưu theo từng máy, không loé trắng khi tải trang. Khán giả chưa đăng nhập theo cài đặt của máy.
- **Hồ sơ VĐV theo giải, nhận diện bằng MSSV + SĐT** (migration `006_athletes`): một người đánh nhiều nội dung là một hồ sơ; hai người trùng tên khác MSSV là hai người. Chống trùng lịch / gọi sân / gợi ý nghỉ so theo hồ sơ thay vì chuỗi tên. Tên mơ hồ hoặc MSSV/SĐT mâu thuẫn bị từ chối thay vì đoán. Dữ liệu cũ tự tạo hồ sơ theo tên.
- Trang **Quản trị › Vận động viên** (`GET /tournaments/:id/athletes`, `PATCH /athletes/:id`): tìm theo tên/MSSV/SĐT, gọi điện, sửa hồ sơ (đổi tên cập nhật mọi đội), nhãn trùng tên. MSSV/SĐT/email chỉ BTC thấy.
- **Nhập CSV Google Form**: nhận cột theo nghĩa (Họ và tên, MSSV, Số điện thoại, Khoa, Nội dung thi đấu chọn nhiều, cột đồng đội), chuẩn hoá SĐT/MSSV, bỏ qua người đã đăng ký theo MSSV → SĐT → tên. File mẫu và file xuất thêm cột MSSV/SĐT.
- **Chia bảng có sẵn**: cột "Bảng" trong file → chia đúng như file thay vì bốc thăm (`POST /categories/:id/draw {groups}`).
- **Cập nhật trực tiếp** (Server-Sent Events `GET /tournaments/:id/stream`): trang giải, bảng điều phối, màn hình TV tải lại ~0,5 s sau khi có điểm / gọi sân / dời trận; polling giữ làm dự phòng.
- **Màn hình chiếu** `/t/<slug>/tv`: tỉ số chữ lớn từng sân, "MỜI RA SÂN" nhấp nháy, trận sắp tới, đồng hồ, toàn màn hình.
- **Điều phối sân** (`/t/<slug>/admin/courts`): mỗi sân một thẻ (trống / đã gọi / đang đánh, số phút trên sân); gợi ý trận kế tiếp cho sân trống (cả 2 đội rảnh, ưu tiên VĐV đã nghỉ ≥ 10 phút); **gọi vào sân**, **rút về** hàng chờ, **chuyển sân**; hàng chờ báo "X đang ở sân N" / "nghỉ thêm ~N′". Chặn 1 VĐV ở 2 sân cùng lúc, kể cả khác nội dung. Công khai hiện nhãn **"Mời ra sân"**. API `GET /tournaments/:id/courts`, `POST /matches/:id/call|uncall` (migration `005_court_ops`).
- **Dời một trận** (`PATCH /matches/:id`): đổi giờ / sân không phải xếp lại cả giai đoạn; chặn trùng sân / trùng VĐV trong cùng khung giờ. Nút **Dời** ở Trận đấu & trọng tài và hàng chờ.
- **Trọng tài phụ trách sân** (`PUT /tournaments/:id/courts/:court/referee`): trận chưa gán trọng tài riêng thuộc trọng tài của sân; hàng đợi `/ref` đưa trận ở sân mình lên đầu.
- **Bàn điểm chịu được mất mạng**: điểm lưu vào máy (`localStorage`) trước khi gửi, tự gửi lại khi có mạng, khôi phục điểm chưa gửi và lịch sử Hoàn tác sau khi tải lại trang; bỏ bản nháp nếu máy khác đã sửa trận.
- **Web độc lập, tài khoản riêng**: đăng nhập tên đăng nhập + mật khẩu (`/login`, `POST /api/auth/login`), mật khẩu scrypt, chống dò tài khoản, rate limit; đổi mật khẩu (`/accounts`, `POST /api/me/password`) đăng xuất các thiết bị khác.
- **Quản lý tài khoản** cho quản trị viên (`/accounts`, `/api/admin/users`): tạo, sửa, đặt lại mật khẩu, khoá / mở khoá; chặn khoá/hạ quyền quản trị viên cuối cùng. `npm run user:create` tạo quản trị viên đầu tiên.
- **Nhập / xuất danh sách VĐV bằng Excel** (.xlsx, xử lý trên trình duyệt): file mẫu, xem trước có báo dòng lỗi, tự bỏ đội trùng, nhập nhiều nội dung một lần; xuất theo nội dung hoặc toàn giải.
- Tab **Bảng đấu** `/t/<slug>/groups` và mục "Bảng đấu" trên thanh điều hướng.

### Changed
- Khớp nội dung theo tên chặt hơn: "Đôi nam nữ" không còn rơi vào "Đôi nam" khi giải chưa có nội dung đôi nam nữ.
- Sửa: trang quản trị cuộn cả trang và sidebar trôi khỏi màn hình (nhãn ẩn `sr-only` thoát khỏi vùng cuộn) — để lại khoảng trống tối dưới chân trang.
- README viết lại: giới thiệu, tính năng, kiến trúc (sơ đồ), luồng dữ liệu (ghi điểm → SSE, đăng ký → bảng đấu), mô hình dữ liệu, cấu trúc thư mục, bảng biến môi trường, triển khai; bỏ badge CI trỏ tới repo chưa tồn tại.
- Sửa luật điểm mặc định của nội dung chỉ bị khoá khi có trận đã bắt đầu đang dùng luật mặc định (trước đây: khi có bất kỳ trận nào bắt đầu).
- Chữ phụ `text-slate-400` nâng lên đạt WCAG AA trên nền sáng; nhãn giao cầu, chữ "vs" trên TV đủ tương phản.
- Trang giải gộp thành **một khung 3 tab** (Lịch thi đấu `/t/<slug>` · Bảng đấu `/t/<slug>/groups` · Loại trực tiếp `/t/<slug>/bracket`), dùng chung cho thanh điều hướng và trang giải — trước đây bấm "Lịch thi đấu" trên thanh điều hướng mở một trang khác với trang giải. `/t/<slug>/schedule` chuyển hướng về trang mới, giữ bộ lọc.
- Vai trò tài khoản: `admin` | `user` (migration `004_standalone_auth`, giữ nguyên dữ liệu cũ; user cũ được admin đặt tên đăng nhập + mật khẩu 1 lần).
- Thanh điều hướng trên điện thoại gọn lại (chỉ logo + nút biểu tượng) để không tràn ở 375px.
- Test HTTP chạy trên PGlite (không còn bị bỏ qua khi thiếu Postgres).
- Xoá đội / nội dung thì xoá luôn hồ sơ VĐV không còn ở đội nào (không giữ MSSV/SĐT thừa).
- Xếp lịch lại không đụng trận đã gọi vào sân; sân và VĐV của trận đã gọi bị chặn ở khung đầu như trận đang đánh.

### Security
- Nâng Next.js 16.2.6 → **16.4.5** (và `eslint-config-next`) để vá các lỗ hổng critical ≤ 16.4.4 (gồm RCE trên máy chủ Windows, SSRF qua rewrites, cache poisoning). `npm audit --omit=dev`: 0 lỗ hổng. Còn cảnh báo ReDoS `picomatch` chỉ trong công cụ lint (dev), chưa có bản vá.

### Removed
- **SSO SmashTeam** (vé ES256, `/sso`, `SSO_PUBLIC_KEY`, `npm run keys`, `npm run dev:ticket`, thư mục `integration/`), cột `users.elo`, bảng `sso_ticket_uses`, `tournaments.smashteam_event_id`.

### Added (trước đó)
- **Giải mở rộng**: bốc thăm chia bảng ngẫu nhiên (CSPRNG), tách đội cùng CLB; bốc thăm lại luôn ra cách chia khác; bốc thăm phụ làm tiêu chí phân hạng cuối.
- Truất quyền thi đấu (vòng bảng huỷ mọi kết quả theo BWF; nhánh xử W.O, tự W.O khi đối thủ tới) và huỷ truất quyền có khôi phục.
- Đổi bảng 2 đội (sinh lại vòng tròn), sửa đội/VĐV trước khi thi đấu.
- **CRUD nội dung thi đấu** cho BTC: sửa (khoá theo giai đoạn), xoá khi chưa trận nào bắt đầu (`PATCH/DELETE /api/categories/:id`).
- Xếp lịch theo giai đoạn: loại trực tiếp bắt buộc ngày giờ, ghi đè số sân/phút, xếp cả nhánh một lần theo trận dẫn vào; chặn giờ đã qua và sân đang có trận.
- Nhật ký thao tác BTC append-only (`tournament_events`), giữ lại khi xoá nội dung.
- Trang công khai **Lịch thi đấu** `/t/<slug>/schedule`: theo giờ / theo sân / dạng bảng / cây loại trực tiếp; lọc nội dung, ngày, sân trên URL; mục "Lịch thi đấu" trên thanh điều hướng.
- Quản trị giải tách thành 6 trang (Tổng quan, Nội dung & VĐV, Xếp lịch sân, Trận đấu & trọng tài, Ban tổ chức, Nhật ký) với sidebar.
- Chạy dev không cần Postgres (`DATABASE_URL=pglite:...`), đăng nhập dev (`DEV_LOGIN=1`, bị từ chối ở production), `npm run seed:demo`.
- Tài liệu chức năng hệ thống [`docs/FEATURES.md`](docs/FEATURES.md).
- `package-lock.json` cho backend & frontend (CI `npm ci` chạy được).

### Changed (trước đó)
- Giao diện theo cấu trúc web CLB (thanh điều hướng nổi, thẻ trắng, nút đen, sidebar quản trị), màu đỏ–đen Smash Open Cup, font Inter + Barlow Condensed, icon lucide.
- Patch SSO tạo lại theo SmashTeam `a18f590`, kèm sửa open redirect ở `/login?redirect=`.
- Migration runner tự ghi `schema_migrations`.
- `/t/<slug>/bracket` chuyển hướng sang Lịch thi đấu (kiểu cây).

### Removed (trước đó)
- Bốc thăm rắn bò theo ELO/hạt giống và cột ELO ở định dạng nhập danh sách.
- Nút chuyển Sáng/Tối (giao diện nền sáng như web CLB) — đã thêm lại dạng Hệ thống / Sáng / Tối ở bản sau.

### Added (MVP ban đầu)
- MVP web quản lý giải: tạo giải/nội dung, nhập danh sách, bốc thăm rắn bò theo ELO, lịch vòng tròn, xếp lịch sân chống trùng VĐV giữa các nội dung.
- BXH vòng bảng (thắng → đối đầu → hiệu số game → hiệu số điểm), nhánh loại trực tiếp có bye, tự đưa đội thắng vào vòng sau.
- Bàn nhập điểm trọng tài cho điện thoại với optimistic locking, hoàn tác, bỏ cuộc; BTC mở lại trận có kiểm soát; nhật ký điểm append-only.
- SSO từ SmashTeam bằng ticket ES256 một lần + patch cho repo SmashTeam.
- Trang công khai: đang thi đấu, lịch theo giờ/sân, bảng, nhánh; giao diện Sáng/Tối/Theo hệ thống.
- Phân tích site & repo SmashTeam (`docs/ANALYSIS.md`).
