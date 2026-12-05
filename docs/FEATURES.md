# Chức năng hệ thống — Smash Open Cup

Last updated: 2026-11-18 10:55 PM CST

Tài liệu mô tả **toàn bộ chức năng hiện có** của web quản lý giải cầu lông mở rộng *Smash Open Cup* (repo `smashteam-tournament`) — một web **độc lập**, có tài khoản riêng, không phụ thuộc hệ thống nào khác: ai dùng được gì, ở trang nào, theo quy tắc nào. Cách chạy & cấu hình: [README](../README.md). Phân tích ban đầu & lý do kiến trúc: [ANALYSIS.md](ANALYSIS.md).

## Contents

- [1. Tổng quan](#1-tổng-quan)
- [2. Vai trò & phân quyền](#2-vai-trò--phân-quyền)
- [3. Bản đồ trang](#3-bản-đồ-trang)
- [4. Chức năng công khai (khán giả, VĐV)](#4-chức-năng-công-khai-khán-giả-vđv)
- [5. Chức năng trọng tài](#5-chức-năng-trọng-tài)
- [6. Chức năng Ban tổ chức (quản trị giải)](#6-chức-năng-ban-tổ-chức-quản-trị-giải)
- [7. Quy tắc nghiệp vụ](#7-quy-tắc-nghiệp-vụ)
- [8. Nhật ký & kiểm soát](#8-nhật-ký--kiểm-soát)
- [9. Đăng nhập & bảo mật](#9-đăng-nhập--bảo-mật)
- [10. API](#10-api)
- [11. Mô hình dữ liệu](#11-mô-hình-dữ-liệu)
- [12. Giới hạn hiện tại](#12-giới-hạn-hiện-tại)

## 1. Tổng quan

Một giải đi qua các bước sau; mỗi bước là một màn hình của Ban tổ chức (BTC):

```mermaid
flowchart LR
  A[Tạo giải] --> B[Tạo nội dung<br/>MS, WS, XD...]
  B --> C[Nhập danh sách<br/>Excel hoặc dán]
  C --> D[Bốc thăm ngẫu nhiên<br/>chia bảng]
  D --> E[Xếp lịch sân<br/>lưới khung giờ × sân]
  E --> F[Công bố giải]
  F --> G[Trọng tài nhập điểm]
  F --> K[Điều phối sân<br/>gọi trận vào sân trống]
  K --> G
  G --> H[Tạo nhánh<br/>loại trực tiếp]
  H --> I[Xếp lịch loại trực tiếp<br/>ngày giờ riêng]
  I --> G
  G --> J[Vô địch]
```

Khán giả theo dõi mọi lúc qua trang giải: **Lịch thi đấu · Bảng đấu · Loại trực tiếp** (không cần đăng nhập).

<sub>[↑ Back to contents](#contents)</sub>

## 2. Vai trò & phân quyền

| Vai trò | Là ai | Cách có |
|---|---|---|
| **Khán giả** | Bất kỳ ai | Không cần đăng nhập |
| **Trọng tài** | Người được BTC thêm vào một giải | Quản trị viên cấp tài khoản (vai trò *Người dùng*) → BTC thêm vào giải |
| **BTC (organizer)** | Ban tổ chức của một giải | Người tạo giải tự là BTC; BTC thêm BTC khác (cũng là tài khoản *Người dùng*). Giải luôn còn ít nhất 1 BTC: không gỡ / hạ xuống trọng tài BTC cuối cùng (`409 LAST_ORGANIZER`, kể cả quản trị viên) |
| **Quản trị viên** | Tài khoản vai trò `admin` | Toàn quyền mọi giải; là người duy nhất được **tạo giải** và **quản lý tài khoản**. Tài khoản admin đầu tiên tạo bằng lệnh `npm run user:create` |

Không có đăng ký công khai: mọi tài khoản do quản trị viên tạo (tránh người lạ tự lập tài khoản trong ngày thi đấu).

| Chức năng | Khán giả | Trọng tài | BTC | Quản trị viên |
|---|:-:|:-:|:-:|:-:|
| Xem giải đã công bố, lịch, bảng xếp hạng, nhánh | ✓ | ✓ | ✓ | ✓ |
| Xem giải đang ở trạng thái **Nháp** | — | — | ✓ | ✓ |
| Nhập điểm trận (chỉ trận được BTC phân công trực tiếp hoặc theo sân phụ trách) | — | ✓ | ✓ | ✓ |
| Tạo giải | — | — | — | ✓ |
| Sửa giải (tên, đường dẫn, địa điểm, giờ, số sân, phút/trận), đổi trạng thái | — | — | ✓ | ✓ |
| Xoá / khôi phục giải (chỉ **người tạo giải** trong số BTC) | — | — | người tạo | ✓ |
| Thêm / sửa / xoá nội dung thi đấu | — | — | ✓ | ✓ |
| Nhập đội, bốc thăm, đổi bảng, sửa đội, truất quyền | — | — | ✓ | ✓ |
| Xếp lịch, phân công trọng tài, sửa kết quả đã chốt | — | — | ✓ | ✓ |
| Nhập / xuất danh sách VĐV bằng Excel | — | — | ✓ | ✓ |
| Quản lý BTC & trọng tài, xem nhật ký thao tác | — | — | ✓ | ✓ |
| Tạo / sửa / khoá tài khoản, đặt lại mật khẩu | — | — | — | ✓ |
| Tự đổi mật khẩu của mình | — | ✓ | ✓ | ✓ |

Quyền **luôn kiểm tra ở server** (đọc lại vai trò từ DB mỗi request); nút bị ẩn/tắt trên giao diện chỉ để tiện dùng.

<sub>[↑ Back to contents](#contents)</sub>

## 3. Bản đồ trang

| Đường dẫn | Trang | Ai vào |
|---|---|---|
| `/` | Trang chủ: banner giải, danh sách giải | Mọi người |
| `/t/<slug>` | Trang giải — tab **Lịch thi đấu** (theo giờ / theo sân / dạng bảng), khối Đang thi đấu | Mọi người |
| `/t/<slug>/groups` | Trang giải — tab **Bảng đấu** (bảng xếp hạng từng bảng) | Mọi người |
| `/t/<slug>/bracket` | Trang giải — tab **Loại trực tiếp** (dạng cây / dạng bảng) | Mọi người |
| `/t/<slug>/schedule` | Đường dẫn cũ → tự chuyển về `/t/<slug>` (giữ bộ lọc hợp lệ; `?view=tree` → tab Loại trực tiếp) | Mọi người |
| `/login` | Đăng nhập (tên đăng nhập + mật khẩu) | Mọi người |
| `/t/<slug>/obs/<sân>` | **Khung tỉ số livestream (OBS)** của một sân: nền trong suốt, tự theo trận đang ở sân | Mọi người |
| `/t/<slug>/tv` | **Màn hình chiếu** tại nhà thi đấu (TV / máy chiếu): tỉ số từng sân, "MỜI RA SÂN", trận sắp tới | Mọi người |
| `/accounts` | Tài khoản: đổi mật khẩu; quản trị viên thấy thêm danh sách tài khoản | Đã đăng nhập |
| `/ref` | Bàn trọng tài: danh sách trận được nhập điểm | Đã đăng nhập |
| `/ref/<matchId>` | Màn hình nhập điểm trên điện thoại | Trọng tài / BTC |
| `/new` | Tạo giải mới | Quản trị viên |
| `/t/<slug>/admin` | Quản trị — Tổng quan | BTC |
| `/t/<slug>/admin/categories` | Quản trị — Nội dung & VĐV | BTC |
| `/t/<slug>/admin/athletes` | Quản trị — **Vận động viên** (hồ sơ: MSSV, SĐT, email, nội dung đang đăng ký) | BTC |
| `/t/<slug>/admin/courts` | Quản trị — **Điều phối sân** (lưới giờ × sân, gọi trận, trọng tài sân, tìm trận chờ) | BTC |
| `/t/<slug>/admin/schedule` | Quản trị — Xếp lịch sân (lịch dự kiến) | BTC |
| `/t/<slug>/admin/matches` | Quản trị — Trận đấu & trọng tài | BTC |
| `/t/<slug>/admin/staff` | Quản trị — Ban tổ chức | BTC |
| `/t/<slug>/admin/log` | Quản trị — Nhật ký thao tác | BTC |

Thanh điều hướng nổi: logo về trang chủ · **Tra cứu BXH** · **Tra cứu lịch đánh** · nút tài khoản. Hai nút đều mở danh sách giải (đang diễn ra → sắp diễn ra → nháp → đã kết thúc) rồi chuyển thẳng đến bảng xếp hạng hoặc lịch của giải đã chọn. **Menu tài khoản**: tên + vai trò, **Quản lý giải** (admin: mọi giải; BTC: giải mình là BTC → trang quản trị), **Tạo giải mới** (admin), **Bàn trọng tài** (chỉ tài khoản được phân công), **Quản lý tài khoản** (admin) / **Đổi mật khẩu**, đăng xuất; Esc hoặc bấm ra ngoài để đóng. Điện thoại: thanh trên có logo + tài khoản, thanh đáy chỉ có hai nút tra cứu mở danh sách trượt lên; ẩn ở màn nhập điểm `/ref/<id>`. Trang quản trị có thanh bên riêng (thu thành nút ☰ trên điện thoại).

<sub>[↑ Back to contents](#contents)</sub>

## 4. Chức năng công khai (khán giả, VĐV)

### Trang chủ
- Banner có chữ Smash Team cỡ lớn và vệt sáng đỏ. Tên giải nổi bật và nút **Vào giải đấu** ưu tiên giải đang diễn ra rồi đến giải sắp diễn ra. Nếu không có giải nổi bật, nút dẫn tới danh sách giải.
- Danh sách giải có bộ lọc trạng thái, ngày giờ và địa điểm. Giải đang diễn ra có chấm đỏ và nhãn chữ.

### Trang giải `/t/<slug>`: một khung, ba tab
Đầu trang: tên giải, địa điểm, giờ khai mạc, nút **Quản lý giải** (BTC). Ba tab là **ba đường dẫn riêng** dùng chung một khung; chuyển tab giữ nguyên nội dung đang chọn (`?cat=`):

| Tab | Đường dẫn | Nội dung |
|---|---|---|
| **Lịch thi đấu** | `/t/<slug>` | Ô **tìm VĐV** · khối **Đang thi đấu** · lịch mọi trận (theo giờ / sân / bảng) |
| **Bảng đấu** | `/t/<slug>/groups` | Ô **tìm VĐV** · bảng xếp hạng từng bảng — mọi nội dung đã bốc thăm (mặc định) hoặc nội dung đang chọn |
| **Loại trực tiếp** | `/t/<slug>/bracket` | Nhánh của nội dung đang chọn: **dạng cây** (đường nối, đội thắng ✓ + đường đỏ, "Thắng trận X", ô **Vô địch**) hoặc **dạng bảng**; chung kết có kết quả thì dải **Nhà vô địch** hiện ngay phía trên nhánh (cả hai dạng) |

**Tìm VĐV** (có ở Lịch thi đấu và Bảng đấu, giữ nguyên khi chuyển giữa hai tab; URL `?q=` chữ đã gõ, `?p=` VĐV đã chọn — chia sẻ được): gõ tên không cần dấu, không phân biệt hoa thường ("nguyen minh khoa"), hoặc tên CLB / trường; nhiều từ thì phải có đủ các từ ("an uit"). Hai bước:
1. **Gõ tên → chỉ hiện danh sách tên khớp** (mỗi người một dòng: họ tên, CLB, các nội dung — phân biệt được người trùng tên); lịch / bảng chung của giải tạm ẩn. Không ai khớp → gợi ý gõ ít chữ hơn / không dấu (VĐV chỉ có sau khi bốc thăm).
2. **Bấm 1 lần vào đúng tên của mình → hồ sơ VĐV** (giống nhau ở cả Lịch thi đấu và Bảng đấu), lịch / bảng chung ẩn:
   - đầu hồ sơ: họ tên, CLB, số nội dung / số trận, ô **Trận tới** hoặc **Đang đánh** (giờ + sân), nút **Đổi VĐV**;
   - bên trái: **mọi trận** của VĐV theo từng nội dung — giờ, ngày, sân, đối thủ, vòng, tỉ số / thắng thua, trạng thái, liên kết **Biên bản** (trận đang đánh / đã xong), bảng + hạng hiện tại;
   - bên phải (màn hẹp: xếp dưới): **bảng đấu** có VĐV đó (mọi nội dung), dòng của họ được tô vàng.
   - **Đổi VĐV**, nút ✕ hoặc **xoá hết chữ** trong ô tìm → về ngay lịch / bảng chung; sửa chữ trong ô tìm → quay lại bước 1.

Tìm nhanh: chạm / rê chuột vào ô tìm là tải sẵn dữ liệu cần để tìm (cả lịch và bảng xếp hạng mọi nội dung), gõ chữ đầu tiên là có danh sách tên. `?q=` / `?p=` đổi bằng `history.replaceState` (không gọi lại máy chủ Next như `router.replace`), nên bấm tên là hiện hồ sơ ngay, không chờ mạng.

**Cập nhật trực tiếp**: có điểm mới, gọi trận vào sân, dời trận… → trang tải lại trong khoảng nửa giây (Server-Sent Events; dòng trạng thái hiện "Trực tiếp"). Mất kết nối → tự nối lại, trong lúc đó tự làm mới mỗi 10 giây. Nút **Chiếu màn hình** mở màn hình TV.

### Màn hình chiếu `/t/<slug>/tv`
Dành cho TV / máy chiếu tại nhà thi đấu (nền tối, chữ lớn, không thanh điều hướng, nút toàn màn hình):
- Mỗi sân một ô: **ĐANG ĐÁNH** (tỉ số game hiện tại cỡ lớn + các game đã xong) · **MỜI RA SÂN** (nhấp nháy, tên 2 đội) · Sân trống.
- Dải dưới: 8 trận **sắp tới** xếp theo **giờ dự kiến** (sân, nội dung, 2 đội); lệch kế hoạch ≥ 5′ thì hiện giờ kế hoạch gạch ngang + nhãn **"trễ +N′"**. Đồng hồ giờ Việt Nam; cập nhật trực tiếp như trang giải, giờ dự kiến tính lại mỗi 15 giây.
- Mỗi ô sân có dòng **Kế tiếp** (trận tiếp theo của sân theo lưới, giờ dự kiến); trận đang đánh quá thời lượng khung hiện **"QUÁ GIỜ +N′"**. Cách tính giờ dự kiến: [7.5](#75-xếp-lịch-sân).
- **Logo nhà tài trợ** giữa đầu màn hình (giữa tên giải và đồng hồ; điện thoại: một hàng dưới tên giải), mỗi logo trên nền sáng, cả dải **chạy ngang liên tục** (~3 giây / logo, mờ dần ở hai mép; người xem bật *giảm chuyển động* thì đứng yên). BTC thêm / xoá / xếp ở *Tổng quan → Nhà tài trợ*; màn hình cập nhật ngay, không cần tải lại.

### Khung tỉ số livestream `/t/<slug>/obs/<sân>`
Dành cho người phát trực tiếp bằng OBS: *Sources › Browser*, dán link, kích thước 1920×1080. Trang không có thanh điều hướng, **nền trong suốt**, bảng tỉ số rộng 600px ở góc trái trên:
- Dòng trên: tên nội dung · vòng (bảng / vòng loại trực tiếp), **LIVE · SÂN N** (trận mới gọi, chưa bắt đầu: **MỜI RA SÂN · SÂN N**, chấm vàng), nhãn **GAME POINT** / **MATCH POINT** khi một bên còn 1 điểm (tính theo luật điểm của trận: điểm thắng, cách 2, điểm trần, số game cần thắng).
- Mỗi đội một hàng: đánh đơn là tên VĐV, dòng dưới là **CLB/đơn vị** (ẩn nếu trống); đánh đôi chỉ lấy **đệm + tên** của mỗi VĐV, chung một dòng (vd *PHƯƠNG THẢO / THIÊN PHÚC*), dòng dưới vẫn là CLB; điểm các game đã xong (game thắng chữ sáng); ô điểm game hiện tại — **đỏ kèm quả cầu** = bên đang giao (theo biên bản của trọng tài), **trắng** = bên nhận; ô nháy khi vừa ghi điểm.
- Gắn theo **sân**, không theo trận: hiện trận đang đánh (hoặc đã gọi) ở sân đó; BTC gọi trận mới thì khung tự chuyển. Sân trống → không hiện gì. Cập nhật trực tiếp như màn hình chiếu (SSE, polling dự phòng); chỉ tải biên bản của trận đang ở sân.
- Lấy link: **Điều phối sân** → bấm một sân → ô *Khung tỉ số livestream (OBS)* với nút *Sao chép* / *Mở khung*.

### Tab Lịch thi đấu
Cho biết **trận nào, đánh ở sân nào, lúc mấy giờ, tỉ số bao nhiêu**:

- Một kiểu xem duy nhất — **lưới theo sân**: cột = sân (chỉ các sân có trận trong lịch đang xem), hàng = khung giờ — giống bảng phân sân dán tại nhà thi đấu; ô trống = sân rảnh. Trận **chưa đấu** chưa xếp lịch nằm cuối trang (trận đã đấu / huỷ không qua lưới thì không nằm ở đây). Trên điện thoại, chip nội dung cuộn ngang một hàng.
- Lọc theo **nội dung**, **ngày** (khi giải kéo dài nhiều ngày).
- Bộ lọc nằm trên URL (vd `/t/<slug>?cat=MS&day=2026-11-26`, `/t/<slug>/bracket?cat=WS&view=table`) → gửi link là mở đúng màn hình, dùng chiếu màn hình lớn tại sân.
- Trận đang đánh: viền đỏ + nhãn "Đang đánh"; đội bị truất quyền: nhãn "Bị truất quyền"; trận bị huỷ không hiển thị.
<sub>[↑ Back to contents](#contents)</sub>

## 5. Chức năng trọng tài

- **Bàn trọng tài** `/ref`: danh sách trận mình được nhập — chỉ các trận được BTC phân công trực tiếp cho mình, hoặc trận ở **sân mình phụ trách** (khi trận đó chưa gán riêng cho trọng tài khác). Trận chưa phân công trọng tài không hiện với tài khoản trọng tài (chỉ BTC/quản trị viên thao tác được). Trận đang đánh / vừa được gọi vào sân lên đầu, ưu tiên sân của mình.
- **Người kiêm VĐV** (hồ sơ VĐV gắn tài khoản, xem 6.9): Bàn trọng tài ghi *Trọng tài / Vận động viên* ở đầu trang (chỉ cần đã gắn hồ sơ, giải chưa xoá) và có mục **Trận bạn thi đấu**; khi trận của mình được gọi ra sân / đang đánh, đầu trang hiện thông báo *"Bạn được gọi ra thi đấu ở sân N"*. Trận mình thi đấu không bao giờ nằm trong danh sách chấm (kể cả khi xếp ở sân mình phụ trách).
- **Giải đã kết thúc** (`status = completed`): máy chủ từ chối nhập điểm, gọi / dời trận, xếp lịch (khung giờ, đặt / gỡ trận, *Chọn nhiều*) và gán trọng tài trận (`409 TOURNAMENT_CLOSED`); giải *Đã công bố* tự chuyển *Đang diễn ra* khi trận đầu tiên bắt đầu và nhật ký ghi `tournament_update` với `auto: true`. Hộp *Kết thúc giải?* liệt kê số trận chưa đánh theo nội dung; Bàn điểm đọc `tournamentStatus` của trận, hiện banner "Giải đã kết thúc — khoá nhập điểm" và khoá mọi nút. Thao tác nào bị máy chủ từ chối (lỗi 4xx) thì Bàn điểm **trả điểm và bên giao về như trước** (tải lại tỉ số máy chủ, bỏ nháp trên máy).
- **Ghi điểm trực tiếp** `/ref/<matchId>`: không còn nút/bước **Bắt đầu trận** bắt buộc. Chọn người giao rồi nhập điểm như trước; thao tác chọn giao/lưu điểm đầu tiên tự chuyển trận chờ sang `live`. Không bắt buộc gán sân để ghi điểm; nếu có sân thì máy chủ kiểm tra sân rảnh, luôn kiểm tra VĐV rảnh kể cả khác nội dung. Bàn điểm không gọi API `/start`.
- **Trọng tài chờ BTC gọi trận**: tài khoản trọng tài chỉ điều khiển trận (bắt đầu, chọn người giao / nhận, cộng điểm, hoàn tác, xử W.O., kết thúc) **sau khi BTC bấm *Gọi* ở Điều phối sân** — trận chưa gọi (kể cả đã có sân / giờ dự kiến) máy chủ trả `409 MATCH_NOT_CALLED`. Bàn điểm hiện thông báo vàng *Trận chưa được BTC gọi vào sân*, khoá nút và tự tải lại trận mỗi 5 giây, gọi xong thì tự mở khoá. Rút trận về hàng chờ thì lại khoá. BTC / quản trị viên không bị chặn (vẫn bắt đầu / nhập điểm / xử W.O. thẳng được).
- **Nhập điểm** `/ref/<matchId>`: chạm nửa màn hình của đội thắng pha cầu; tự nhận biết hết game theo **luật điểm của vòng đó** (hiện ở đầu màn hình, vd "11 điểm, trần 15 · 1 game" — xem [7.6](#76-tính-điểm)); hoàn tác; **Xác nhận kết quả** chỉ bật khi toàn bộ tỉ số hợp lệ, đủ số game thắng và mọi pha đã lưu. Đủ điểm nhưng chưa xác nhận thì trận vẫn `live`, tiếp tục giữ sân / VĐV. Xác nhận cập nhật bảng/nhánh, giải phóng sân và khoá ghi điểm. **Bỏ cuộc** giữ luồng riêng.
- **Bảo vệ phía máy chủ**: lần ghi điểm/biên bản đầu dùng cùng khoá theo giải với gọi / chuyển sân, xung đột → `409 COURT_BUSY` / `PLAYER_BUSY`; phiên bản cũ → `409 VERSION_CONFLICT`. Không còn lỗi `MATCH_NOT_STARTED` trong luồng ghi điểm. Lỗi không để lại điểm/biên bản hoặc nhận sân một phần. Endpoint `POST /matches/:id/start` chỉ giữ tương thích cho giao diện cũ, vẫn có `COURT_REQUIRED` / `MATCH_ALREADY_STARTED`; migration 012 và nhật ký cũ được giữ, không có migration mới.
- **Người giao & người nhận**: đầu mỗi game chọn **đội giao → ai giao → ai nhận** (đánh đôi; game sau mặc định đội thắng game trước giao). Đánh đơn chỉ chọn bên giao (game sau tự để bên thắng game trước giao). Sau đó máy tự tính theo luật BWF đánh đôi: đội giao thắng pha → **cùng người giao**, hai VĐV đội giao đổi ô; đội nhận thắng pha → được giao, **không đổi ô**, người giao = VĐV đang đứng ở ô theo điểm đội mình (**chẵn → PHẢI, lẻ → TRÁI**). Nhãn **"Giao · ô PHẢI/TRÁI · <tên>"** và **"Nhận · <tên>"** trên nửa màn hình mỗi đội. **Sửa người giao** chọn lại đúng VĐV đang giao (không chỉ đội).
- **Biên bản diễn biến điểm** (dưới các nút Hoàn tác / Đổi sân / Bỏ cuộc, có nút thu gọn) theo mẫu biên bản giấy: hàng = từng VĐV (đôi 4 hàng, kẻ đậm giữa 2 đội; đơn 2 hàng), cột tên cố định bên trái (chỉ tên, không ký hiệu); **cột 0** ghi "0" ở hàng người giao và người nhận đầu game; **mỗi pha cầu thêm 1 cột**, số điểm mới của đội thắng ghi ở **hàng VĐV sẽ giao pha kế tiếp**; mỗi game một khối "G1 · 19–21"; game đã xong thêm cột **Set** cuối khối — số set mỗi bên đã thắng tới hết game đó, bên thắng game được **+1** (tô xanh), tiêu đề khối ghi "… thắng game"; vạch nét đứt **"Nghỉ"** ở mốc nửa game (**"Đổi sân"** ở game quyết định); ✎ trên cột đã **sửa người giao** hoặc **BTC sửa tay tỉ số**; ô mới nhất tô nhạt, tự cuộn tới; pha chưa lưu được hiện mờ kèm ⏳. Thanh **chỉ để xem** — chạm ô không đổi điểm. **Hoàn tác** xoá cột cuối; **Đổi sân** chỉ đổi trái/phải trên màn hình.
- **Xem biên bản ngoài Bàn điểm** `/bien-ban/<matchId>`: trang chỉ xem (công khai khi giải đã công bố, không có MSSV/SĐT), trận đang đánh tự làm mới; nút **In / Tải PDF** ra A4 ngang (tên giải, nội dung, sân, trọng tài, giờ bắt đầu / kết thúc, tỉ số set + điểm từng game, chỗ ký). Có nút **Biên bản** ở trang Trận đấu & trọng tài (BTC) và liên kết **Biên bản** trên thẻ trận đang đánh / đã xong ở trang công khai.
- **Sau khi xác nhận** Bàn điểm hiện **tỉ số cuối** (vd 21–0), không về 0–0, và giữ biên bản để xem.
- **Nhắc nghỉ & đổi sân** (thẻ đếm ngược, rung máy nếu điện thoại hỗ trợ): bên dẫn chạm **nửa số điểm thắng** (21 → 11, 15 → 8, 11 → 6) → **nghỉ 60 giây**; hết một game (chưa hết trận) → **nghỉ 2 phút, đổi sân**; **game quyết định** (game 3 của 2/3, game 5 của 3/5) chạm mốc nghỉ → **đổi sân**. Khi đổi sân, màn hình tự đổi bên trái/phải cho khớp vị trí VĐV.
- Hai máy cùng nhập một trận: mỗi pha gửi kèm `expectedSeq`; máy chậm hơn nhận `409 RALLY_CONFLICT` và "Biên bản vừa được cập nhật từ thiết bị khác — đã tải lại", không ghi đè của nhau.
- **Mất mạng không mất điểm**: mỗi pha / hoàn tác được đưa vào **hàng chờ trên máy** (`localStorage`) **trước khi** gửi, gửi lần lượt. Mất kết nối → màn hình báo số thao tác đã lưu trên máy, tự gửi lại (2 s → tối đa 15 s, và ngay khi có mạng); biên bản hiện các pha đó mờ kèm ⏳. Hoàn tác một pha chưa gửi chỉ bỏ nó khỏi hàng chờ. Tải lại trang → khôi phục hàng chờ; nếu máy chủ đã khác (máy khác vừa bấm) → **bỏ** hàng chờ, không ghi đè, và báo cho trọng tài. Còn pha chưa gửi thì chưa cho **Xác nhận kết quả**.
- Trọng tài **không** nhập được trận của giải còn Nháp, trận đã kết thúc, trận đã huỷ, **trận chưa được BTC phân công trọng tài**, hoặc trận đã phân công cho trọng tài khác (gán riêng cho trận, hoặc trọng tài phụ trách sân của trận). Bàn điểm `/ref/<matchId>` cũng khoá giao diện chấm điểm nếu tài khoản đăng nhập không phải người được phân công (hoặc BTC/admin).

<sub>[↑ Back to contents](#contents)</sub>

## 6. Chức năng Ban tổ chức (quản trị giải)

### 6.1 Tổng quan
- Thẻ số liệu: số nội dung, số đội đăng ký, trận đã xong / tổng, số trận đang đánh.
- Đổi **trạng thái giải**: Nháp (chỉ BTC thấy) → Công bố → Đang diễn ra (tự chuyển khi có điểm đầu tiên) → Đã kết thúc (khoá nhập điểm). Chọn *Đã kết thúc* hoặc *Nháp* phải xác nhận trong hộp thoại. Không kết thúc được khi còn trận đang đánh / đã gọi vào sân (`409 MATCHES_IN_PROGRESS`); không về Nháp được khi đã có trận được gọi vào sân hoặc nhập điểm (`409 TOURNAMENT_STARTED`). Đã kết thúc → Đang diễn ra vẫn được (mở lại giải).
- Danh sách nội dung kèm giai đoạn; 6 thao tác gần nhất trong nhật ký.
- **Thông tin giải**: sửa tên, đường dẫn (slug — link cũ không mở được nữa), địa điểm, giờ bắt đầu, số sân, phút/trận. Giảm số sân: trận chờ đang xếp ở sân bị bỏ về *Chưa xếp* (thông báo số trận); không giảm được khi sân bị bỏ đang có trận (`409 COURT_BUSY`). Đổi số sân hoặc phút/trận mà còn trận đã xếp lịch chưa đánh → hỏi **"Xếp lại lịch N trận chưa đánh?"** (sang trang Xếp lịch; trận đã gọi / đang đánh giữ nguyên).
- **Nhà tài trợ**: thêm logo (PNG / JPEG / WebP / SVG — trình duyệt thu nhỏ vừa 480×192 — SVG được phóng vừa khung — và lưu PNG không mất nét, quá 45 KB mới nén WebP; máy chủ không nhận tệp) kèm tên, đưa lên / xuống, xoá; tối đa 12 logo / giải (`409 SPONSOR_LIMIT`). Hiện trên [Màn hình chiếu](#màn-hình-chiếu-tslugtv).
- **Vùng nguy hiểm — Xoá giải** (chỉ quản trị viên hoặc người tạo giải): gõ lại đường dẫn để xác nhận; không xoá được giải **Đang diễn ra**. Xoá **mềm**: giải biến khỏi mọi danh sách, đường dẫn, hàng đợi trọng tài và mọi thao tác ngay; **khôi phục trong 7 ngày** ở trang chủ (mục "Giải đã xoá", chỉ người có quyền xoá thấy). Quá 7 ngày máy chủ **xoá hẳn** dây chuyền: nội dung, đội, VĐV, trận, biên bản, nhật ký, phân công trọng tài.

### 6.2 Nội dung & VĐV
**CRUD nội dung thi đấu** (MS, WS, MD, WD, XD…):

| Thao tác | Được khi | Ghi chú |
|---|---|---|
| **Thêm** | Luôn | Mã (A–Z, 0–9, ≤10 ký tự, không trùng trong giải), tên, đơn/đôi, số bảng, số đội đi tiếp mỗi bảng, luật điểm (21/30 · 15/21 · 11/15), thể thức (2/3 game hoặc 1 game) |
| **Sửa mã, tên** | Luôn | |
| **Sửa đơn/đôi** | Chưa bốc thăm **và** chưa có đội | |
| **Sửa số bảng, số đội đi tiếp** | Chưa bốc thăm | |
| **Sửa luật điểm mặc định, thể thức** | Chưa có trận đã bắt đầu nào **đang dùng luật mặc định** (vòng có luật riêng không bị ảnh hưởng) | |
| **Luật điểm theo vòng** | Từng vòng: chưa có trận đã bắt đầu ở vòng đó | Xem [7.6](#76-tính-điểm) |
| **Xoá** | Chưa trận nào bắt đầu | Phải gõ đúng mã để xác nhận; xoá kèm đội, bảng, lịch; **nhật ký vẫn giữ** |

Trường bị khoá hiện mờ kèm lý do; server kiểm tra lại (lỗi 409 `CATEGORY_LOCKED` / `CATEGORY_STARTED`).

**Đội / VĐV:**
- **Nhập / xuất Excel / CSV Google Form** (khung *Excel* đầu trang), xem [6.8](#68-nhập--xuất-excel--csv). Mỗi VĐV gắn với một **hồ sơ** — xem [6.9](#69-vận-động-viên) và [7.10](#710-nhận-diện-vđv).
- **Dán danh sách đăng ký**: mỗi dòng `tên ; CLB ; MSSV ; SĐT` (đôi: `tên A / tên B ; CLB ; MSSV A / MSSV B ; SĐT A / SĐT B`); chỉ tên bắt buộc. Có MSSV/SĐT thì không mất định danh khi phải dán tay thay vì nhập file. Chỉ khi chưa bốc thăm.
- **Xoá đội**: chỉ khi chưa bốc thăm.
- **Sửa đội** (thay VĐV, đổi đồng đội, đổi CLB): khi đội chưa thi đấu trận nào. Kiểm tra cả hai hồ sơ VĐV: nếu đã thuộc đội khác trong cùng nội dung thì từ chối (`409 ATHLETE_ALREADY_ENTERED`), cả trước và sau bốc thăm. Vẫn cho phép đảo thứ tự hai thành viên trong chính đội đang sửa và một VĐV tham gia nhiều nội dung; thao tác bị từ chối không lưu thay đổi hồ sơ hoặc nhật ký.
- **Bốc thăm** chia bảng (xem [7.1](#71-bốc-thăm-ngẫu-nhiên)) — hỏi xác nhận trước khi bốc (số đội, số bảng; sau khi bốc không thêm / xoá đội được) — và **Bốc thăm lại** (xác nhận trong hộp thoại; cảnh báo số trận vòng bảng đã xếp giờ / sân sẽ mất lịch).
- **Đổi bảng**: đổi chỗ 2 đội ở 2 bảng khác nhau; lịch vòng tròn của 2 bảng đó được tạo lại. Chỉ khi 2 bảng chưa có trận bắt đầu.
- **Huỷ truất quyền** theo đội khi còn được phép. Quyết định truất quyền mới được thực hiện theo VĐV ở trang **Vận động viên** — xem [7.4](#74-truất-quyền-thi-đấu).
- **Tạo nhánh loại trực tiếp** khi mọi bảng đã đánh xong — tự xếp theo thứ hạng bảng, hoặc **Nhánh thủ công** (xem [7.3](#73-nhánh-loại-trực-tiếp)).
- Bật **Tranh hạng Ba–Tư** trong cài đặt nội dung trước khi tạo nhánh (mặc định tắt). Không thay đổi cách chia bảng hay số đội đi tiếp.
- Cột **Thăm**: số bốc thăm phụ của đội (dùng phá hoà cuối cùng ở bảng xếp hạng).

### 6.3 Điều phối sân (ngày thi đấu)
Màn hình BTC dùng suốt ngày thi đấu — **lịch giờ chỉ là dự kiến, sân trống thì gọi trận kế tiếp** (xem [7.9](#79-điều-phối-sân)). Cập nhật trực tiếp qua SSE (mất kết nối thì 5 giây / lần).

**Lưới gọn** cùng dạng với Xếp lịch sân: hàng = khung giờ của ngày đang xem (tab ngày, mặc định hôm nay), cột = sân; khung đang diễn ra được tô và lưới tự cuộn tới đó. Hàng đầu **Trên sân** là tình trạng thực tế từng sân: *Trống* (kèm gợi ý trận kế tiếp), *Đã gọi · N′*, hoặc tỉ số game đang đánh · N′. Mỗi ô chỉ ghi mã nội dung + mã đội gọn (vd MS **A1–A3**) và trạng thái: **Chờ** · **Trễ +N′** (giờ dự kiến theo thực tế) · **Đã gọi** · **Đang đánh** · **Xong**; "· S3" = trận đang ở sân khác ô lịch. Danh sách trận và ô tìm kiếm **không hiện sẵn** — nhấn một ô (hoặc tên sân) mới mở bảng thao tác (bottom sheet trên điện thoại):

| Phần | Thao tác |
|---|---|
| **Tình trạng sân** | Ô **Trọng tài sân**. Trận đang ở sân: **Bàn điểm** · **Chuyển sân** · **Rút về** hàng chờ (khi chưa đánh) / **Huỷ gọi** (đang đánh mà tỉ số còn 0-0 — hỏi lại; trận về hàng chờ, xoá biên bản chọn giao cầu) · **Trọng tài trận** |
| **Lịch ô HH:MM** | Trận xếp ở ô đó: **Gọi** vào sân · **Dời** (đồng hồ) · **Trọng tài trận**; trận đang ở sân khác có nút **Mở sân N** |
| **Trận chờ** | Ô **tìm** theo mã đội (MS-A1) / tên VĐV / bảng; gợi ý của sân lên đầu, rồi trận dự kiến ở sân này; **Gọi** vào sân · **Dời** |

- Mỗi sân có ô **Trọng tài sân**: giao một trọng tài phụ trách cả sân — mọi trận vào sân đó (chưa gán trọng tài riêng) thuộc người này. **Trọng tài trận** chọn trực tiếp cho trận trên sân / trận của ô (ưu tiên cao hơn trọng tài sân).
- **Trận đang đánh khoá người chấm**: đổi trọng tài trận (kể cả chọn *Chưa có trọng tài* / *Theo TT sân*) mà làm đổi người chấm → `409 REFEREE_LOCKED`; giao diện hỏi *Đổi người chấm giữa trận?*, đồng ý thì gửi lại với `force: true` và nhật ký ghi `duringMatch`. Nhãn ô: **TT sân** và **TT trận (ghi đè)** / *(theo sân)* khi người chấm trùng trọng tài sân. Trang *Trận đấu & trọng tài* cũng ghi *đang chấm / phụ trách sân N* trong ô chọn và khoá người đang chấm sân khác cho trận đang ở sân.
- Ô **Trọng tài trận** có 3 kiểu: *Theo TT sân* (mặc định), một người cụ thể, hoặc **Chưa có trọng tài** — trận không theo trọng tài sân, chỉ BTC nhập điểm, không vào hàng đợi `/ref` của trọng tài sân và không tính là người đó đang chấm. Gán một người (lúc gọi trận hoặc ở ô chọn) hay chọn lại *Theo TT sân* thì bỏ lựa chọn này (`PUT /matches/:id/referee {refereeUserId: null, none: true}`, migration 025, trận trả thêm `noReferee`).
- **Mỗi lượt một trọng tài chỉ cầm một sân** (migration 023):
  - Một người chỉ **phụ trách một sân** (`409 REFEREE_BUSY` kèm `fromCourt`); BTC xác nhận **Chuyển** (`move: true`) thì người đó rời sân cũ.
  - **Ra sân thì chốt người chấm**: gọi trận / bắt đầu trận ghi trọng tài hiệu lực (gán riêng, không thì trọng tài sân) vào trận. Đổi trọng tài sân hay chuyển sân sau đó **không** đổi người chấm giữa trận. Rút trận về: người được chốt từ trọng tài sân thì trận lại *theo sân*, kể cả khi trọng tài sân đã đổi người (cờ `referee_from_court`, migration 028); người gán riêng thì giữ nguyên.
  - Gọi trận / gán trọng tài trận cho trận đang ở sân mà người đó đang chấm trận khác → `409 REFEREE_BUSY`.
  - Xếp lịch (đặt ô, gán trọng tài trận đã xếp): cùng khung giờ, khác sân, cùng trọng tài hiệu lực → `409 REFEREE_TAKEN`.
  - Ô chọn trọng tài ở Điều phối sân ghi *"đang chấm sân N"* / *"phụ trách sân N"*; ô trọng tài trận khoá người đang chấm sân khác.
- **VĐV được gọi mà chưa vào sân** (migration 026): trên *Bàn điểm*, trận đã gọi mà chưa bắt đầu có nút *A / B / Cả hai chưa vào* → `POST /matches/:id/no-show {side}` (người chấm của trận hoặc BTC; `409 NOT_CALLED` / `MATCH_ALREADY_STARTED`; nhật ký `no_show_report`). *Điều phối sân* hiện nhãn đỏ *"… chưa vào sân · +N′"* (tính từ lúc gọi) và nút **Gọi lại**; màn chiếu nhấp nháy tên bên vắng. Cờ tự xoá khi trận bắt đầu / có điểm / có kết quả / bị rút về / được gọi lại. Trận trả thêm `noShow: {side, at} | null`. Vắng **từ 5′** kể từ lúc trọng tài báo thì nhãn thêm viền vàng *"vắng N′, xử W.O.?"* để nhắc BTC. Hệ thống không tự xử W.O. (BTC đã chốt): BTC quyết định ở Bàn điểm.
- Trận chờ có nhãn đỏ "X đang ở sân N" (không gọi được), nhãn vàng "Nghỉ thêm ~N′". Sân đang có trận thì nút Gọi khoá, kèm nhắc rút về / chờ xong.
- Lỗi (sân đang bận, VĐV đang ở sân khác…) hiện ở thông báo đầu trang (bảng thao tác đóng khi bấm Gọi).
- Khán giả thấy trận đã gọi với nhãn vàng **"Mời ra sân"** trên lịch thi đấu.
- Gọi trận **trước giờ khai mạc** → hỏi lại ("Giải chưa khai mạc — vẫn gọi?"). **Rút về** một trận đã có điểm → hỏi lại. Hộp **Chuyển sân** làm mờ sân hiện tại và sân đang có trận, chọn sẵn sân trống đầu tiên.
- Giải chưa có khung giờ → lưới chỉ có hàng *Trên sân*, nhấn tên sân để gọi trận.

### 6.4 Xếp lịch sân (lưới khung giờ × sân)
BTC **tự xếp mọi trận** trên một lưới giống bảng lịch Excel (không còn xếp tự động) — xem [7.5](#75-xếp-lịch-sân):
- **Khung giờ** (hàng): tạo *N khung × X phút* từ giờ khai mạc, thêm **khung nghỉ** có nhãn (Khai mạc, Nghỉ trưa), **Thêm ngày** (mỗi ngày một tab), **Chèn khung sau**, **Xoá khung** (chỉ khung trống). Bấm vào giờ của khung để sửa giờ bắt đầu / số phút / nhãn — hộp thoại báo trước "N khung sau sẽ dời +X phút".
- **Đổi giờ khai mạc** (Thông tin giải) → lưới dời theo cùng khoảng chênh: chỉ đổi giờ thì dời các khung của ngày khai mạc (ngày sau giữ nguyên); đổi sang ngày khác thì dời cả lịch. Trận chờ dời theo khung; trận đã gọi / đang đánh / đã xong giữ giờ. Khung ngày khai mạc tràn sang khung ngày sau → `409 SLOT_OVERLAP`, không đổi gì.
- **Sân** (cột): 1 … số sân của giải. Bấm tiêu đề cột (*Sân N* ✎) để đặt **số hiệu sân** theo nhà thi đấu (vd sân 1 của giải là *Sân 5*, hoặc *VIP*; tối đa 10 ký tự, để trống = số thứ tự). Số hiệu hiện ở mọi nơi: lịch công khai, Điều phối sân, Trận đấu & trọng tài, màn hình chiếu, khung OBS, Bàn trọng tài / Bàn điểm, biên bản, nhật ký và thông báo lỗi. Hai sân trùng số hiệu → `422`. Dữ liệu trận vẫn lưu số thứ tự sân (migration `031_court_labels.sql`, `tournaments.court_labels`).
- **Đặt trận**: kéo trận từ khu *Chưa xếp* (phía trên lưới) vào ô, hoặc bấm chọn trận rồi bấm **Đặt vào đây**; bấm ô trống để chọn trận từ danh sách. Ô đã có trận chờ → **Đổi chỗ vào đây** (hai trận đổi ô). Trận đã chọn có nút **Gỡ khỏi lưới**. Ô trên lưới ghi tên gọn (2 chữ cuối của mỗi VĐV); rê chuột để xem tên đầy đủ.
- **Tìm & lọc**: theo nội dung, mã đội (vd `MS-A1`), tên VĐV, bảng — trận không khớp bị làm mờ trên lưới.
- **Trên mỗi ô**: mã hai đội + tên; nhãn *Đang đánh (quá giờ +N′)*, *Đã gọi · sân N*, *Đã xong*, hoặc giờ dự kiến *~HH:MM · trễ N′*; tam giác vàng khi một VĐV đánh 2 khung liền nhau.
- **Lịch đang trễ**: lưới hiện dải vàng "trễ khoảng N phút từ khung HH:MM" với nút **Dời các khung từ HH:MM thêm N′** (làm tròn lên 5 phút) để báo giờ mới cho VĐV.
- Điện thoại: lưới cuộn ngang, cột giờ cố định; chọn-rồi-bấm thay cho kéo thả.

### 6.5 Trận đấu & trọng tài
- Lọc theo trạng thái (Tất cả / **Chưa chọn TT** / **Mời ra sân** — đã gọi vào sân, chưa có điểm / Đang đánh / Sắp đánh / Kết thúc / Đã huỷ) và nội dung.
- **Phân công trọng tài** từng trận (nếu để trống thì theo trọng tài phụ trách sân nếu có; nếu không có cả hai thì chỉ BTC/admin mới vào chấm điểm được). Thao tác được ghi nhật ký `assign_referee`.
- **Dời** một trận chờ: chọn **khung giờ trên lưới + sân** (hoặc *Chưa xếp* để gỡ khỏi lưới); ô đã có trận chờ thì hai trận đổi chỗ. Chặn trùng VĐV trong cùng khung giờ. Trận đang ở sân chỉ **chuyển sân**.
- **Nhập điểm** (mở bàn trọng tài) hoặc **Sửa kết quả** đã chốt kèm lý do — xem [7.7](#77-sửa-kết-quả-và-mở-lại-trận).

### 6.6 Ban tổ chức & trọng tài
- **Tài khoản trọng tài** — BTC tự quản lý, không cần nhờ quản trị viên:
  - **Tạo**: họ tên → tên đăng nhập tự gợi ý ("Nguyễn Thị Lan" → `lan.nguyen`, sửa được), mật khẩu sinh ngẫu nhiên → tạo xong vào giải làm trọng tài ngay; hộp thoại hiện **tên đăng nhập + mật khẩu một lần** kèm nút **Sao chép** để gửi cho trọng tài.
  - **Danh sách**: tên, `@tên đăng nhập`, lần đăng nhập cuối (hoặc "chưa đăng nhập lần nào"), sân phụ trách, số trận, số giải khác đang làm; nhãn **Đã khoá** / **Chưa có mật khẩu**.
  - **Sửa**: đổi tên · **đặt lại mật khẩu** (hiện mật khẩu mới một lần) · **khoá / mở khoá**. Đặt lại mật khẩu hoặc khoá → mọi thiết bị đang đăng nhập bị đăng xuất.
  - **Gỡ khỏi giải**: bỏ vai trò trọng tài và phụ trách sân ở giải này (trận đã chấm giữ nguyên); các trận **chưa xong** đang phân công riêng cho người đó trở về *chưa phân công* (không chặn trọng tài khác). Nếu người đó không còn làm ở giải nào khác và BTC quản lý được tài khoản → **tài khoản bị khoá** (không xoá cứng, mở khoá lại được).
  - **Phạm vi quyền**: BTC chỉ sửa được tài khoản thường **do một giải mình là BTC tạo ra** (`users.created_for_tournament_id`, migration `017`), **không là BTC ở đâu** và **mọi giải người đó đang làm đều do BTC này quản lý** — BTC giải A không chiếm được tài khoản trọng tài đang làm cho giải B của người khác, cũng không chiếm được tài khoản có sẵn (do quản trị viên tạo, hoặc BTC phụ bị hạ xuống trọng tài) bằng cách thêm vào giải mình làm trọng tài (với các tài khoản đó chỉ có nút Gỡ). Quản trị viên sửa được mọi trọng tài. Mật khẩu không bao giờ ghi vào nhật ký.
- **Thêm tài khoản có sẵn**: tìm theo tên hoặc tên đăng nhập → thêm làm **Trọng tài** hoặc **BTC**. Tài khoản bị khoá không thêm được.
- **Ban tổ chức**: danh sách BTC của giải, gỡ được.

### 6.7 Nhật ký thao tác
- Mọi thao tác điều hành (xem [8](#8-nhật-ký--kiểm-soát)): thời gian, loại, nội dung, mô tả, người làm. Không sửa, không xoá được.

### 6.8 Nhập / xuất Excel / CSV
File `.xlsx` hoặc `.csv` được **đọc và tạo ngay trên trình duyệt**, không tải file lên máy chủ; chỉ danh sách đã kiểm tra mới gửi qua API thêm đội (server kiểm tra lại, và nhận diện VĐV theo [7.10](#710-nhận-diện-vđv)).

| Nút | Kết quả |
|---|---|
| **File mẫu** | `mau-danh-sach-vdv-<giải>.xlsx`: sheet *Danh sách* (cột `Nội dung · VĐV 1 · MSSV 1 · SĐT 1 · VĐV 2 · MSSV 2 · SĐT 2 · CLB · Bảng`, có dòng ví dụ) + sheet *Hướng dẫn* |
| **Nhập Excel / CSV** | Đọc file → hộp **Xem trước**: bảng tổng hợp (Hợp lệ · Có lỗi · Cần xác nhận · Trùng, và hợp lệ / lỗi / trùng theo từng nội dung), số đội sẽ thêm theo từng nội dung, bao nhiêu dòng có MSSV/SĐT, **chia bảng theo file** (nếu có), dòng lỗi (kèm sheet + số dòng), người đã đăng ký bị bỏ qua → bấm **Nhập N đội** · nút **Tạo nội dung còn thiếu** (file chia hạng mà giải chưa có "Đôi nam A"…: tạo theo cặp Nội dung × Hạng, chép luật điểm / số bảng của nội dung gốc rồi tự xếp lại) · cột **Ghi chú** có chữ "sai", "chưa", "nợ", "chuyển" → **Cần kiểm tra**, chỉ nhập dòng BTC tick · số **VĐV đánh nhiều nội dung** · nhập song song các nội dung không chung VĐV, hiện tiến độ "Đã nhập k/n nội dung…" |
| **Xuất <mã>** / **Xuất toàn giải** | Mỗi nội dung 1 sheet + sheet *Tất cả*; cùng cột với file nhập (+ STT, Trạng thái), **có MSSV/SĐT** → file chứa dữ liệu cá nhân, không chia sẻ công khai |

Nhận cột theo **nghĩa** (không phân biệt hoa thường/dấu/thứ tự; dòng tiêu đề trong 10 dòng đầu) — dùng thẳng được file **CSV tải từ Google Form**:

| Nghĩa | Ví dụ tiêu đề nhận được |
|---|---|
| Nội dung | `Nội dung`, `Nội dung thi đấu`, `Hạng mục` — giá trị là mã (`MS`), tên (`Đơn nam`) hoặc `Đơn nam (MS)`; **chọn nhiều** (`Đơn nam, Đôi nam nữ`) → mỗi nội dung một dòng |
| Họ tên VĐV | `Họ và tên`, `Họ tên`, `VĐV 1`, `Vận động viên` |
| MSSV / SĐT / Email | `MSSV`, `Mã số sinh viên`, `Số điện thoại`, `SĐT`, `Zalo`, `Email`, `Địa chỉ email` |
| Đồng đội | tiêu đề có `đồng đội` / `partner` / `VĐV 2`, hoặc kết thúc bằng `2`: `Họ và tên đồng đội`, `MSSV đồng đội`, `SĐT 2` |
| CLB | `CLB`, `Câu lạc bộ`, `Khoa`, `Trường`, `Đơn vị` |
| Bảng | `Bảng`, `Tên bảng` — giá trị `A`, `Bảng B`, `b` → A, B |

Bỏ qua: `Dấu thời gian`, `STT`, `Ghi chú`, `Trạng thái`. Quy tắc:
- Chỉ nhận nội dung **chưa bốc thăm** (đã bốc thăm → 1 lỗi gộp cho cả nhóm dòng); nội dung đôi bắt buộc đồng đội; nội dung đơn phải để trống cột đồng đội (trừ ô chọn nhiều nội dung — khi đó đồng đội chỉ dùng cho nội dung đôi).
- **Dòng lỗi — BTC quyết định từng dòng** (không tự bỏ qua): lỗi có cách xử lý an toàn có nút **Bỏ qua / Vẫn nhập** (mặc định Bỏ qua, có nút bỏ qua / nhập tất cả): MSSV / SĐT sai định dạng → nhập không có MSSV / SĐT; nội dung đơn có ghi đồng đội → bỏ đồng đội; tên CLB quá 120 ký tự → cắt bớt; không rõ nội dung (tên không khớp, hoặc nhiều hạng mà thiếu cột hạng) → BTC chọn nội dung (còn nhận đăng ký) cho dòng. Lỗi chặn (thiếu họ tên, thiếu đồng đội nội dung đôi, nội dung đã bốc thăm, trùng ở tab khác, tên quá dài) → phải sửa file. Máy chủ vẫn kiểm tra lại mọi dòng.
- MSSV/SĐT sai định dạng → lỗi dòng (cho qua được, xem trên). SĐT `+84 901 234 567`, `0901-234-567`, `901234567` (Excel mất số 0) đều thành `0901234567`; MSSV bỏ khoảng trắng/gạch, viết hoa.
- **Người đã đăng ký** nội dung đó trên hệ thống (theo MSSV → SĐT → tên) → bỏ qua. Sửa dòng lỗi rồi nhập lại **cả file** vẫn an toàn.
- **Trùng trong file chỉ xét trong cùng một tab**: dòng lặp lại người ở dòng trước của cùng tab → bỏ qua. Người có ở **tab khác** mà hai tab cùng vào một nội dung (vd tab "ĐƠN NAM A" và "ĐƠN NAM B" gộp vào "Đơn nam" vì giải chưa chia hạng) → **báo lỗi** chỉ rõ tab + dòng, không âm thầm bỏ qua; tạo nội dung theo hạng hoặc bỏ chọn một tab.
- **Chia bảng theo file**: dùng khi đã chia bảng sẵn (lễ bốc thăm trực tiếp). Chỉ áp dụng khi **mọi** dòng của nội dung có cột Bảng, nội dung **chưa có đội nào** trước đó và mỗi bảng ≥ 2 đội — nếu không, vẫn nhập đội nhưng KHÔNG chia bảng (báo lỗi rõ lý do), BTC bốc thăm như thường. Số bảng của nội dung đổi theo file; bốc thăm phụ (phá hoà) vẫn ngẫu nhiên.
- Tối đa 2.000 dòng, 5 MB. CSV phải là UTF-8 (Google Form mặc định; Excel: *Lưu thành → CSV UTF-8*). File `.xls` cũ: lưu lại thành `.xlsx`.

### 6.9 Vận động viên
Trang **Quản trị › Vận động viên** (chỉ BTC): mỗi người một hồ sơ — họ tên, **MSSV**, **SĐT** (bấm để gọi), email, CLB/khoa, các nội dung đang đăng ký.
- Tìm theo tên (không dấu cũng được), MSSV, SĐT (gõ có dấu cách cũng được), CLB.
- Nhãn **trùng tên** khi có ≥ 2 hồ sơ cùng tên; cảnh báo số VĐV chưa có MSSV/SĐT.
- **Sửa hồ sơ**: đổi họ tên (cập nhật tên ở mọi đội của người đó), MSSV, SĐT, email, CLB. MSSV/SĐT trùng với người khác → báo lỗi ngay trong hộp thoại.
- **Người kiêm trọng tài** (migration 024): tick ô **Kiêm trọng tài** trong hộp *Sửa hồ sơ VĐV* rồi chọn tài khoản trọng tài / BTC **của giải** (tài khoản trùng tên được đưa lên đầu và tự chọn sẵn khi chỉ có một; bỏ tick là gỡ liên kết). Danh sách VĐV có nút lọc **Kiêm trọng tài (N)**. Mỗi tài khoản gắn một VĐV — trùng → `409 ATHLETE_DUPLICATE`; nhật ký chỉ ghi trường `userId` đã đổi. Từ đó "người bận" xét cả hai vai:
  - gọi trận khi VĐV đang cầm còi trận đang ở sân → `409 PLAYER_BUSY`; gán trọng tài đang thi đấu, hoặc là VĐV của chính trận → `409 REFEREE_BUSY`;
  - xếp lịch: VĐV thi đấu cùng khung với trận mình cầm còi → `409 PLAYER_TAKEN` / `REFEREE_TAKEN`;
  - Điều phối sân: VĐV đang cầm còi hiện *đang ở sân N*, và sân không gợi ý trận của chính trọng tài sân đó.
  - Điều phối sân: trọng tài đang thi đấu hiện *đang thi đấu sân N* trong ô chọn trọng tài (không chọn được); hộp thao tác sân cảnh báo khi **TT sân** đang thi đấu ở sân khác (gọi trận vào sân đó phải chọn người khác hoặc *Chưa có trọng tài*). `GET /tournaments/:id/courts` trả thêm `playing: [{userId, court}]`.
  - Bàn trọng tài: mục *Trận bạn thi đấu* và thông báo khi được gọi ra sân (`GET /referee/my-matches`).
- **Truất quyền**: chọn VĐV, một nội dung hoặc toàn giải (các nội dung VĐV đã đăng ký và còn đủ điều kiện thi đấu). Hộp thoại hiện đội bị ảnh hưởng, gồm cả cặp đôi, và yêu cầu lý do. Lý do chỉ hiện trong nhật ký BTC.
- Hồ sơ được tạo / dùng lại tự động khi nhập đội; xoá đội / nội dung thì hồ sơ không còn ở đội nào bị xoá theo.

### 6.10 Tài khoản `/accounts`
- **Mọi người dùng**: đổi mật khẩu (nhập mật khẩu hiện tại; mật khẩu mới ≥ 8 ký tự). Thiết bị khác đang đăng nhập bị đăng xuất, thiết bị hiện tại giữ phiên.
- **Quản trị viên**: danh sách tài khoản (tìm theo tên / tên đăng nhập; nhãn *Đã khoá*, *Chưa có mật khẩu*; lần đăng nhập cuối).
  - **Tạo tài khoản**: họ tên, tên đăng nhập (3–40 ký tự `a-z 0-9 . _ -`, không phân biệt hoa thường, không đổi được về sau), vai trò, mật khẩu tạm (nút sinh ngẫu nhiên). Gửi mật khẩu cho người dùng qua kênh riêng.
    Tài khoản **Người dùng** có thể chọn ngay **Làm trọng tài giải** (các giải chưa kết thúc): tạo tài khoản và thêm vào giải trong cùng một giao dịch, nên phân công trận / sân được ngay. Không chọn giải thì tài khoản chưa thuộc giải nào — ô phân công trọng tài chỉ liệt kê trọng tài / BTC **của giải** (trang Trận đấu và Điều phối sân nhắc điều này khi giải chưa có trọng tài).
  - **Sửa**: họ tên, vai trò, đặt mật khẩu mới (đăng xuất mọi phiên của người đó).
  - **Khoá / Mở khoá**: khoá = đăng xuất ngay, không đăng nhập được, không thêm vào giải được. Không xoá cứng (giữ lịch sử nhật ký, phân công).
  - Không thể tự khoá mình; không thể khoá / hạ quyền **quản trị viên cuối cùng** (lỗi `LAST_ADMIN`).

<sub>[↑ Back to contents](#contents)</sub>

## 7. Quy tắc nghiệp vụ

### 7.1 Bốc thăm ngẫu nhiên
Giải **mở rộng** nên **không dùng ELO / hạt giống**:
- Chia ngẫu nhiên (bộ sinh số ngẫu nhiên mật mã `crypto.randomInt`), các bảng lệch nhau tối đa 1 đội.
- **Tách đội cùng CLB** ra các bảng khác nhau (ràng buộc mềm): CLB đông hơn số bảng thì chia đều; tên CLB so không phân biệt hoa thường/khoảng trắng; đội không CLB không bị ràng buộc.
- Mỗi đội nhận một **số thăm phụ** (hoán vị 1..n) lưu trong DB.
- Sinh lịch **vòng tròn** (circle method) cho từng bảng; mỗi bảng ≥ 2 đội.
- **Chia bảng tay** (khung dưới danh sách đội): đã bốc thăm ở nơi khác → BTC xếp từng đội vào bảng (chọn đội cho bảng, hoặc chọn bảng cho đội chưa xếp; thêm / bỏ bảng trống; cảnh báo đội cùng CLB chung bảng) rồi **Lưu bảng & tạo lịch** (`POST /categories/:id/draw { groups }`, như chia bảng theo file). Mọi đội đang thi đấu phải có bảng, mỗi bảng ≥ 2 đội, bảng trống bị bỏ; số bảng của nội dung đổi theo; bốc thăm phụ vẫn ngẫu nhiên. Có khi chưa bốc thăm, hoặc đã bốc thăm mà chưa trận vòng bảng nào bắt đầu (= bốc lại, hỏi xác nhận; lịch vòng bảng tạo lại).
- **Bốc thăm lại**: chỉ khi chưa trận vòng bảng nào bắt đầu và không còn trận đã gọi vào sân (`409 MATCH_CALLED` — rút về hàng chờ trước; áp dụng cả cho **Đổi bảng** và bốc lại nhánh). Kết quả mới **luôn khác lần trước** (so ai chung bảng với ai, thử lại tối đa 50 lần); nếu chỉ tồn tại một cách chia (vd 1 bảng) thì báo giữ nguyên.

### 7.1a Hình thức loại trực tiếp (không chia bảng)
Mỗi nội dung chọn **Hình thức thi đấu** khi tạo / sửa. Đổi được khi **chưa trận nào của nội dung bắt đầu** (`409 CATEGORY_LOCKED` nếu đã có trận nhập điểm). Nếu đã bốc thăm, đổi hình thức sẽ **huỷ kết quả bốc thăm** (xoá bảng, lịch vòng bảng hoặc nhánh, số thăm phụ) và đưa nội dung về *nhận đăng ký*; nhật ký `category_update` ghi `resetDraw: true`:
- **Vòng bảng → loại trực tiếp** (`format: "groups"`, mặc định): như 7.1–7.3.
- **Loại trực tiếp, không chia bảng** (`format: "knockout"`): dùng khi ít đội, vd 8 đội đánh thẳng từ tứ kết. Số bảng / số đội đi tiếp bị bỏ qua.
  - Nút **Bốc thăm nhánh đấu** (`POST /categories/:id/draw`): xếp ngẫu nhiên **mọi đội** đang thi đấu vào nhánh (`crypto.randomInt`); đội cùng CLB được đặt **xa nhau nhất có thể** trên nhánh (2 đội → hai nửa nhánh, 4 đội → bốn phần tư). Số đội không phải luỹ thừa 2 → có ô **miễn đấu**, rải đều. Cần ≥ 2 đội (≥ 4 nếu bật tranh hạng Ba–Tư, `409 THIRD_PLACE_NEEDS_SEMIFINALS`). Không tạo bảng; nội dung chuyển thẳng sang giai đoạn loại trực tiếp. Nhật ký `knockout_create` ghi `direct: true`.
  - **Bốc thăm lại**: chỉ khi chưa trận nào của nhánh bắt đầu (`409 KNOCKOUT_STARTED`); nhánh cũ và lịch đã xếp của nó bị xoá. Nhật ký `redraw`.
  - **Nhánh thủ công** (`POST /categories/:id/knockout { pairs }`) dùng được ngay khi chưa bốc thăm, nhưng phải xếp **đủ mọi đội**, mỗi đội một lần (`422`). Khi nhánh đã có, nút đổi thành **Sửa cặp đấu**: mở sẵn các cặp vòng đầu hiện tại để BTC đổi chỗ; lưu = thay nhánh như bốc thăm lại (cùng điều kiện `409 KNOCKOUT_STARTED`, nhật ký `redraw` kèm `manual: true`). Chia bảng tay / chia bảng theo file bị từ chối (`422`).

### 7.2 Bảng xếp hạng vòng bảng
1. **Thắng** (số trận thắng, gồm cả thắng do đối phương bỏ cuộc).
2. Đúng 2 đội bằng nhau → **Đối đầu trực tiếp**.
3. ≥ 3 đội bằng nhau → **Hiệu số** (tổng điểm thắng − tổng điểm thua), rồi **Số điểm thắng** trong các trận giữa nhóm đó (tách còn 2 → đối đầu).
4. Cuối cùng → **Bốc thăm** (số nhỏ xếp trên) — ổn định, không đổi thứ tự mỗi lần tải trang.

Thua một trận vòng bảng không loại đội khỏi các trận còn lại. Trận bỏ cuộc tính thắng cho bên kia; dù trận đang ở tỉ số nào, kết quả dùng để xếp hạng là **N–0** (N là số điểm thắng theo quy định của vòng đó). Đội bị truất quyền đứng cuối bảng, không xếp hạng; kết quả đã chốt với đội đó vẫn tính cho đối thủ.

### 7.3 Nhánh loại trực tiếp
- Nhất bảng gặp nhì bảng khác; 2 đội cùng bảng nằm ở 2 nửa nhánh; thứ tự hạt giống chuẩn 1-8-4-5-2-7-3-6.
- Số đội không phải luỹ thừa 2 → **miễn đấu (bye)** cho hạt giống cao, tự đi tiếp.
- **Trận phụ**: vòng đầu của nhánh có ô miễn đấu thực chất là trận phụ chọn đội vào vòng sau (vd 5 đội nhất bảng muốn đánh bán kết → 1 trận phụ, 3 đội vào thẳng bán kết), nên được gọi là **Trận phụ** thay vì *Tứ kết* ở mọi nơi hiển thị tên vòng (nhánh, lịch, điều phối sân, màn hình chiếu, khung OBS, `roundLabel` của trận và `label` của vòng trong `GET /categories/:id/bracket`). Các vòng sau giữ tên Bán kết, Chung kết. Thẻ *Luật điểm theo vòng* hiện "Trận phụ (tứ kết)" — luật đặt cho vòng đó áp dụng cho trận phụ. Không đổi dữ liệu.
- Nhánh thủ công có lựa chọn **Bán kết + trận phụ** (tương tự *Tứ kết + trận phụ*… khi số đội nằm giữa hai mức): ô *Vòng đầu* ghi rõ số trận phụ và số đội vào thẳng, mặc định chọn sẵn khi số đội đi tiếp không phải luỹ thừa 2. Trận vòng đầu mang mã **TP1, TP2…**; chọn đội liên tiếp sẽ điền ô trên của mọi trận (đội vào thẳng) rồi đến hai ô của các trận phụ cuối, ô dưới còn trống là miễn đấu.
- **Nhánh thủ công** (nút *Nhánh thủ công* cạnh *Tạo nhánh loại trực tiếp*): khi đã bốc thăm / sắp cặp ở nơi khác, BTC chọn vòng đầu (chung kết, bán kết, tứ kết… tối đa 32 trận) và xếp đội trên **sơ đồ nhánh cây** (vòng đầu → chung kết, vòng sau hiện "Thắng TK1" hoặc đội được miễn đấu): chạm một ô rồi chạm đội trong danh sách, ô kế tiếp tự được chọn; chạm đội đã xếp để chuyển nó sang ô đang chọn. Ô để trống = **miễn đấu**, đội còn lại đi thẳng vòng sau. Thắng TK1 gặp thắng TK2, TK3 gặp TK4… Danh sách chỉ gồm **N đội đầu mỗi bảng** theo *số đội/bảng đi tiếp* của nội dung, mang mã hạt giống (A1 = Bảng A hạng 1); ô *Hiện cả đội không đi tiếp* mở thêm đội khác khi BTC chủ ý (đánh dấu màu hổ phách). Cũng chỉ khi mọi bảng đã đánh xong; mỗi đội tối đa 1 lần, không nhận đội bị truất quyền hay đội ngoài nội dung (`422`). Nội dung bật **Tranh hạng Ba–Tư** → tự tạo trận tranh 3–4 như cách tự động; cần đủ hai trận bán kết có đối thủ (`409 THIRD_PLACE_NEEDS_SEMIFINALS`). Nhật ký `knockout_create` ghi `manual: true`.
- **Sửa nhánh sau khi tạo**: nhánh tạo ra không đúng ý BTC → khi chưa trận nào của nhánh có điểm (`409 KNOCKOUT_STARTED`) hoặc được gọi vào sân (`409 MATCH_CALLED`), nút **Tạo lại nhánh** xếp lại tự động theo thứ hạng bảng, nút **Sửa cặp đấu** mở nhánh thủ công với các cặp vòng đầu hiện tại để đổi chỗ đội. Lưu = thay nhánh cũ (kể cả trận tranh 3–4); lịch đã xếp của nhánh bị xoá, cần xếp lại. Nhật ký `redraw` ghi `knockout: true` (thêm `manual: true` nếu sửa tay). Đã có điểm thì không sửa nhánh được — dùng *Sửa kết quả* / *Truất quyền* cho từng trận.
- Đội thắng tự vào trận vòng sau; đội thua dừng ở nhánh tranh chức vô địch. Nhà vô địch hiển thị ngay khi chung kết có kết quả.
- Nếu bật **Tranh hạng Ba–Tư**, nhánh cần đủ hai bán kết có đối thủ (ít nhất 4 đội vào nhánh). Với giải nhiều bảng nhưng số đội vào thẳng < 4 (ví dụ `3 bảng · 1 đội/bảng đi tiếp`), hệ thống tự lấy thêm đội nhì bảng có thành tích tốt nhất (tỉ lệ trận thắng → hiệu số game → hiệu số điểm → điểm ghi) để đủ 4 đội đánh hai cặp bán kết (và xếp tránh gặp lại nhất cùng bảng ở bán kết). Khi tạo nhánh, hệ thống tạo thêm trận nhận đội thua của hai bán kết. Chỉ gọi sân khi đủ hai đội. Trận mặc định dùng chung luật điểm với bán kết hoặc đặt luật riêng trong *Luật điểm theo vòng*; đội thắng xếp Ba, đội thua xếp Tư, không đồng hạng Ba.
- **Chia bảng tay** (`ManualGroups` / `POST /categories/:id/draw { groups }`) cho phép bảng chỉ có 1 đội (0 trận vòng bảng; mặc định tính là hoàn thành vòng bảng để bấm *Tạo nhánh loại trực tiếp*).
- Khi có tranh hạng, nội dung chỉ chuyển sang **Đã xong** sau khi cả chung kết và trận tranh hạng được xử lý. Nếu một đội tranh hạng bị truất quyền, đối thủ thắng W.O. và xếp Ba, đội bị truất quyền không được xếp hạng; nếu cả hai bị truất quyền trước khi trận có kết quả thì huỷ trận, không trao hạng Ba–Tư.

### 7.4 Truất quyền thi đấu
- **Phạm vi**: BTC chọn VĐV và lý do (ví dụ vi phạm luật hoặc bỏ thi); áp dụng cho đội đơn hoặc cặp đôi chứa VĐV đó trong phạm vi đã chọn. Vắng một trận có thể xử W.O. riêng, không tự truất quyền.
- Truất quyền theo đội (`POST /entries/:id/disqualify`) và theo VĐV dùng cùng điều kiện: trước bốc thăm, vòng bảng, hoặc đội còn trận ở nhánh. Đội đã bị loại khỏi nhánh → `409 ENTRY_ELIMINATED`; nội dung đã xong → `409 CATEGORY_COMPLETED`.
- **Trước bốc thăm**: loại đội bị truất quyền khỏi danh sách chia bảng.
- **Vòng bảng**: chỉ huỷ các trận chưa chốt; giữ nguyên kết quả đã chốt và biên bản. Đội bị truất quyền không được xếp hạng hoặc đi tiếp. Không thể thay VĐV của đội đã thi đấu, kể cả khi trận đang bị huỷ.
- **Loại trực tiếp**: trận đang chờ của đội → đối thủ thắng **W.O** và đi tiếp; nếu chưa biết đối thủ, hệ thống tự xử W.O khi đối thủ tới.
- **Huỷ truất quyền**: chỉ trước khi tạo nhánh; thực hiện trước bốc thăm hoặc khi đội vẫn có trong bảng đã bốc. Khôi phục đúng trạng thái, tỉ số, sân, giờ cũ của các trận (trừ trận gặp đội khác cũng bị truất quyền). Riêng trận chờ nằm trong khung giờ của lưới lịch: khung đã **dời** trong lúc trận bị huỷ thì trận lấy giờ / thời lượng **hiện tại** của khung; khung đã **bị xoá** thì trận về *Chưa xếp*.
- Nếu trận phục hồi đang đánh hoặc đã gọi vào sân, phải kiểm tra sân/VĐV còn rảnh, kể cả VĐV ở nội dung khác và xung đột giữa các trận cùng đợt phục hồi. Xung đột → `409 COURT_BUSY` / `PLAYER_BUSY`, hoàn tác toàn bộ thao tác (đội vẫn bị truất quyền, các trận vẫn bị huỷ, không thêm nhật ký). Trận đã kết thúc hoặc chỉ có sân dự kiến không nhận sân nên không bị chặn bởi kiểm tra này.

### 7.5 Xếp lịch sân
**Lưới lịch sân** (migration `020_schedule_slots.sql`): bảng `schedule_slots` (giờ bắt đầu, số phút 5–240, loại `play` / `break`, nhãn) + `matches.slot_id`. Ngày thi đấu = ngày giờ Việt Nam của giờ bắt đầu khung. Không có xếp tự động.
- **Kế hoạch** (BTC đặt, lưu máy chủ):
  - Khung không được chồng lên nhau (`409 SLOT_OVERLAP`).
  - Sửa giờ bắt đầu khung K → K và mọi khung sau **trong cùng ngày** dời cùng khoảng; sửa độ dài K → các khung sau dời theo phần chênh; chèn khung → các khung sau lùi đủ chỗ; xoá khung trống → khung kế tiếp bắt đầu đúng giờ khung bị xoá, các khung sau kéo lên theo. Tất cả trong một giao dịch.
  - Trận **chờ** (chưa gọi, chưa có điểm) trong khung luôn có `scheduled_at` = giờ khung, `slot_minutes` = số phút khung. Trận đã gọi / đang đánh / đã xong vẫn thuộc khung nhưng giữ giờ đã ghi.
  - Đặt trận vào ô (khung, sân): chỉ trận chờ (`409 MATCH_NOT_WAITING`), không vào khung nghỉ (422); VĐV không được có trận khác trùng giờ (`409 PLAYER_TAKEN`, so theo hồ sơ VĐV — [7.10](#710-nhận-diện-vđv)); ô đã có trận chờ → đổi chỗ (trận kia về ô cũ của trận này, hoặc *Chưa xếp*); ô có trận đã gọi / đang đánh / đã xong → `409 CELL_TAKEN`. Trận đã gọi sang sân khác vẫn giữ ô cũ (`plannedCourt`).
  - Trận loại trực tiếp (kể cả khi đổi chỗ): phải sau mọi trận dẫn vào — trận dẫn vào chưa xong thì cách ít nhất 1 khung giờ (theo phút/trận của giải) — và trước trận vòng sau cũng cách 1 khung (`409 BRACKET_ORDER`). Đặt trận vào ô trên lưới (`PUT /matches/:id/placement`) dùng cùng quy tắc.
  - Khoá theo giải: hai BTC sửa lưới cùng lúc được xử lý lần lượt.
- **Giờ dự kiến** (tính ở trình duyệt, `lib/projection.ts`, không ghi máy chủ; lưới, màn chiếu và lịch công khai dùng chung):
  1. Trận đang ở sân: bắt đầu lúc gọi; dự kiến xong = bắt đầu + số phút khung, đã quá giờ thì = bây giờ + 2′ (trận sau tiếp tục trượt khi trận này còn kéo dài).
  2. Trận chờ, theo giờ kế hoạch rồi số sân: bắt đầu = muộn nhất trong (giờ kế hoạch, bây giờ, lúc sân trống, lúc cả 4 VĐV rảnh); kéo dài đúng số phút khung.
  3. Không bao giờ sớm hơn giờ kế hoạch (trận xong sớm không kéo trận sau lên); trễ chỉ lan sang sân khác qua VĐV chung; khung nghỉ hấp thụ trễ.
  4. Lệch ≥ 5′ mới hiện nhãn "trễ". BTC bấm **Dời các khung…** để chép độ trễ vào kế hoạch.

### 7.6 Tính điểm
- Luật gồm: điểm thắng game (21 / 15 / 11 hoặc tuỳ chỉnh 5–50), trần (30 / 21 / 15, tuỳ chỉnh tới 60; thắng cách 2 điểm cho tới trần), số game: 1 game, thắng 2/3 hoặc thắng 3/5.
- **Luật mặc định** đặt khi tạo / sửa nội dung. **Luật theo vòng** (thẻ *Luật điểm theo vòng* ở Quản trị › Nội dung & VĐV) ghi đè cho từng giai đoạn/vòng, ví dụ vòng bảng 11 điểm 1 game cho nhanh, loại trực tiếp 15 điểm, hoặc bật **Tuỳ chỉnh từng vòng** (chỉ hiện các vòng sẽ đánh — tính từ số bảng × số đội đi tiếp khi chưa có nhánh, vd 8 bảng × 2 đội → từ Vòng 1/8, 16 bảng × 2 đội → từ Vòng 1/16 — cùng Tranh hạng Ba–Tư nếu bật; ẩn dòng chung để tránh chồng chéo):

| Hàng | Áp cho | Bỏ trống thì dùng |
|---|---|---|
| Vòng bảng (nếu có vòng bảng) | Mọi trận vòng bảng | Luật mặc định |
| Loại trực tiếp (khi chưa bật *Tuỳ chỉnh từng vòng*) | Mọi vòng loại trực tiếp | Luật mặc định |
| Tứ kết / Bán kết / Chung kết / Vòng 1/8… (khi bật *Tuỳ chỉnh từng vòng*) | Đúng vòng đó (đếm ngược từ chung kết nên đặt được **trước khi có nhánh**) | Luật mặc định |

- Trận tranh hạng Ba–Tư mặc định kế thừa hàng **Bán kết**, hoặc có hàng cấu hình điểm riêng (`fromEnd: 'third'`) khi nội dung bật Tranh hạng Ba–Tư.
- Thể thức **1 set** (vd 1 set 25 điểm chạm 31) nhắc nghỉ 60s và đổi sân tại điểm giữa (13 điểm).
- Giải có thể đặt **giới hạn số nội dung tối đa mỗi VĐV** (`maxCategoriesPerAthlete`, bỏ trống = không giới hạn); thêm đội hoặc sửa đội vượt quá giới hạn bị từ chối (`409 ATHLETE_MAX_CATEGORIES`).
- Mỗi hàng hiện ngay luật sẽ áp dụng (→ …). Vòng đã có trận bắt đầu bị khoá (biểu tượng ổ khoá); server kiểm tra lại theo **từng trận đã bắt đầu**: thay đổi nào làm đổi luật của trận đang đánh / đã có kết quả → từ chối (`RULES_LOCKED`, nêu tên vòng). Ghi nhật ký BTC.
- Bàn trọng tài, kiểm tra tỉ số và màn hình công khai đều dùng luật của vòng; server kiểm tra lại toàn bộ tỉ số khi lưu / xác nhận.

### 7.7 Sửa kết quả và mở lại trận
- **Sửa kết quả**: BTC đính chính tỉ số hoặc W.O. của trận đã chốt, kể cả khi giải đã kết thúc. Bắt buộc ghi lý do; nhật ký giữ người sửa, thời điểm và kết quả trước/sau. Trận không trở về `live`, không nhận sân, giữ thời điểm kết thúc và không xoá biên bản cũ.
- Nếu sửa kết quả vòng bảng sau khi đã tạo nhánh, danh sách và thứ tự đội vào nhánh phải giữ nguyên (`409 QUALIFIERS_CHANGED` nếu đổi). Ở vòng loại trực tiếp, đổi đội thắng chỉ được nếu trận kế tiếp chưa gọi hoặc bắt đầu (`409 NEXT_STARTED`). Sửa tỉ số giữ nguyên đội thắng không thay đổi đội vòng sau.
- Nếu bán kết cấp đội cho cả chung kết và tranh hạng Ba–Tư, sửa đội thắng phải cập nhật cả hai trận cùng lúc. Nếu một trong hai trận đã được gọi thì phải rút về trước; nếu đã bắt đầu hoặc kết thúc thì không đổi đội thắng.
- **Mở lại để đánh tiếp** (`POST /matches/:id/reopen {reason?}`): nút trong hộp *Sửa kết quả* (sau bước xác nhận), dùng khi trọng tài bấm nhầm *Kết thúc* / *W.O.* giữa trận — trận về `live` với tỉ số hiện có, lý do ghi vào nhật ký `match_reopen`. *Sửa kết quả* thì chỉ đổi số liệu, trận không mở lại. Vòng bảng chỉ mở lại trước khi tạo nhánh; vòng sau không được đang được gọi hoặc đã bắt đầu. Không mở lại khi có đội bị truất quyền, hoặc khi giải đã **Kết thúc** (`409 TOURNAMENT_CLOSED` — trận sẽ kẹt vì không nhập điểm được). Vẫn phải kiểm tra sân/VĐV rảnh (`409 COURT_BUSY` / `PLAYER_BUSY`). Riêng trận **W.O. xử trước khi ra sân** (chưa gọi, chưa có điểm) mở lại thì về hàng chờ (`scheduled` nếu đã xếp lịch, không thì `pending`), không chiếm sân / VĐV.
- **Bỏ cuộc** (`action: walkover`) giữ nguyên tỉ số đã ghi trên server; `games` gửi kèm bị bỏ qua.

### 7.8 Vòng đời trận

```mermaid
stateDiagram-v2
  [*] --> pending: bốc thăm / tạo nhánh
  pending --> scheduled: xếp lịch / dời trận
  scheduled --> pending: dời trận (bỏ giờ)
  scheduled --> live: chọn người giao / nhập điểm
  pending --> live: chọn người giao / nhập điểm
  live --> finished: xác nhận kết quả
  live --> walkover: bỏ cuộc / đối thủ bị truất quyền
  scheduled --> walkover: bỏ cuộc / đối thủ bị truất quyền
  finished --> live: BTC mở lại
  walkover --> live: BTC mở lại (đã ra sân / có điểm)
  walkover --> scheduled: BTC mở lại W.O. chưa ra sân
  pending --> cancelled: đội bị truất quyền (vòng bảng)
  scheduled --> cancelled: đội bị truất quyền (vòng bảng)
  live --> cancelled: đội bị truất quyền (vòng bảng)
  cancelled --> scheduled: huỷ truất quyền (khôi phục)
  [*] --> bye: nhánh thiếu đội
```

"Đã gọi vào sân" không phải một trạng thái riêng: trận giữ nguyên trạng thái chờ (`pending` / `scheduled`), có thêm `called_at` (công khai hiện **"Mời ra sân"**). Gọi trận **không đổi giờ dự kiến** (`scheduled_at`); sân dự kiến được giữ ở `planned_court`. Rút về hàng chờ = xoá `called_at` và trả lại sân dự kiến.

### 7.9 Điều phối sân
- **Sân bận** khi có trận đang đánh, hoặc trận đã gọi mà chưa có điểm. **VĐV bận** khi đang ở một trận như vậy (kể cả nội dung khác; so theo tên chuẩn hoá không phân biệt hoa thường).
- **Gọi trận** (`POST /matches/:id/call`): trận phải đang chờ và đủ 2 đội; sân và mọi VĐV phải rảnh. Giờ gọi lưu ở `called_at`; **giờ dự kiến (`scheduled_at`) và sân dự kiến giữ nguyên** (sân dự kiến cất ở `planned_court`, `court` = sân đang dùng). Hai BTC bấm cùng lúc: khoá theo giải, chỉ một người thành công. Giải đã **Kết thúc** thì không gọi được (`409 TOURNAMENT_CLOSED` — trận sẽ kẹt vì không ai nhập điểm được).
- **Gợi ý trận kế tiếp** cho từng sân trống (tham lam, không 2 gợi ý nào chung VĐV): bỏ trận có VĐV bận → ưu tiên trận mà không VĐV nào vừa đánh xong dưới **thời gian nghỉ của giải** (*Phút nghỉ giữa 2 trận* trong *Thông tin giải*, mặc định 10, 0–60; migration `029_rest_minutes.sql`, `PATCH /tournaments/:id {restMinutes}`) → ưu tiên trận lịch dự kiến ở chính sân đó → giờ dự kiến sớm nhất → vòng/lượt. BTC vẫn gọi được trận khác (trừ trận có VĐV bận).
- **Rút trận** chỉ khi chưa có điểm; trận về lại **đúng giờ và sân dự kiến** ban đầu (vị trí cũ trong hàng chờ). Đã có điểm thì **chuyển sân** (sân mới phải trống).
- **Dời trận chờ**: server từ chối nếu trong ± (phút mỗi trận) quanh giờ mới có trận khác cùng sân (`COURT_TAKEN`) hoặc cùng VĐV (`PLAYER_TAKEN`).
- **Trọng tài hiệu lực** của một trận = trọng tài gán riêng cho trận, nếu không có thì trọng tài phụ trách sân của trận, nếu không có nữa thì bất kỳ trọng tài nào của giải.
- Mọi thao tác gọi / rút / dời / giao trọng tài sân ghi vào **nhật ký BTC**.

### 7.10 Nhận diện VĐV
Mỗi giải có danh sách **hồ sơ VĐV** riêng. Khi thêm đội (dán, Excel, CSV), mỗi VĐV được gắn vào một hồ sơ theo thứ tự:

| Bước | Có gì trong dòng | Kết quả |
|---|---|---|
| 1 | **MSSV** khớp hồ sơ | Dùng hồ sơ đó (MSSV là định danh mạnh nhất — thẻ sinh viên) |
| 2 | **SĐT** khớp hồ sơ | Dùng hồ sơ đó |
| — | MSSV khớp người A nhưng SĐT khớp người B | **Từ chối** cả lô (`ATHLETE_MISMATCH`) — một trong hai bị gõ nhầm |
| — | SĐT khớp người đã có MSSV khác | **Từ chối** (`ATHLETE_MISMATCH`) |
| 3 | Có MSSV/SĐT mới, và có đúng 1 hồ sơ cùng tên **chưa có** MSSV/SĐT | Gắn MSSV/SĐT vào hồ sơ đó (dữ liệu cũ) |
| 4 | Chỉ có tên: đúng 1 hồ sơ cùng tên → dùng; chưa có → tạo mới | |
| 4b | Chỉ có tên, **≥ 2** hồ sơ cùng tên nhưng **đúng 1 người cùng CLB** | Dùng người cùng CLB (vd "Nguyễn Thành Đạt ; VLU") |
| — | Chỉ có tên, ≥ 2 hồ sơ cùng tên và CLB không phân biệt được | **Từ chối** — yêu cầu MSSV/SĐT, không đoán |
| — | BTC chọn **"Người khác"** ở bước xem trước nhập file (`playerNNewAthlete`) | Bỏ bước khớp theo tên → **tạo hồ sơ mới** dù trùng tên (MSSV/SĐT nếu có vẫn khớp như bước 1–2) |

- **Trùng tên khi nhập file**: người KHÔNG có MSSV/SĐT trùng tên với hồ sơ có sẵn hoặc với dòng khác trong file → nếu **khác CLB**, hộp xem trước liệt kê "N VĐV trùng tên người khác" (kèm người trùng: tên · CLB · có MSSV/SĐT không) với lựa chọn **Người khác** (mặc định) / **Cùng người**; cùng CLB hoặc thiếu CLB → coi là cùng người như trước. Không cần đổi tên kiểu "Nguyễn Thành Đạt (VLU)" nữa.
- **Email** chỉ để liên lạc: sai định dạng (vd ô MAIL ghi tên người) → bỏ email, dòng vẫn nhập (xem trước báo "dòng có ô bị bỏ qua"); server cũng không từ chối cả lô vì email.

- Tên so sánh không phân biệt hoa thường và khoảng trắng thừa; MSSV/SĐT chuẩn hoá như [6.8](#68-nhập--xuất-excel--csv).
- Một người không đăng ký 2 lần cùng nội dung (`ATHLETE_ALREADY_ENTERED`); 2 VĐV của một đội phải là 2 người khác nhau.
- Hồ sơ đã có MSSV/SĐT không bị ghi đè khi nhập; chỉ bổ sung trường còn trống. Sửa ở trang Vận động viên.
- Chống trùng lịch, gọi sân, gợi ý nghỉ đều so theo hồ sơ: hai người trùng tên khác MSSV đánh song song được; một người đánh 2 nội dung không bị gọi 2 sân.
- Nâng cấp từ bản cũ (migration `006`): mỗi tên chuẩn hoá trong một giải → 1 hồ sơ (đúng cách so tên trước đây); bổ sung MSSV/SĐT sau ở trang Vận động viên hoặc nhập lại file.

<sub>[↑ Back to contents](#contents)</sub>

## 8. Nhật ký & kiểm soát

| Nhật ký | Ghi gì | Tính chất |
|---|---|---|
| **Nhật ký thao tác BTC** (`tournament_events`) | Tạo / sửa / xoá nội dung, thêm đội (số lượng, không ghi MSSV / SĐT), xoá đội, bốc thăm, bốc thăm lại, tạo nhánh, truất quyền, huỷ truất quyền, đổi bảng, sửa đội, xếp lịch, mở lại trận, thêm / gỡ nhân sự, sửa / xoá / khôi phục giải, thêm / xoá / xếp nhà tài trợ — kèm người làm, thời gian, chi tiết | Append-only (trigger chặn sửa/xoá); xoá nội dung **không** xoá nhật ký của nó |
| **Biên bản** (`match_rallies`) | Mỗi pha cầu, chọn người giao/nhận, sửa người giao, BTC sửa tay tỉ số (`seq` tăng dần, khoá chính `(match_id, seq)`) | Chỉ thêm vào cuối; Hoàn tác xoá sự kiện cuối. Nhật ký BTC chỉ ghi **sửa người giao**, **hoàn tác pha cầu**, **xác nhận kết quả** — không ghi từng điểm |
| **Nhật ký điểm** (`match_score_events`) | Mỗi lần lưu điểm, xác nhận, bỏ cuộc, đính chính, mở lại, phân công trọng tài | Append-only — dùng giải quyết tranh chấp tỉ số; lý do đính chính nằm ở nhật ký BTC |

<sub>[↑ Back to contents](#contents)</sub>

## 9. Đăng nhập & bảo mật

- **Tài khoản riêng của web giải** (tên đăng nhập + mật khẩu), không liên kết hệ thống nào khác.
- Mật khẩu băm **scrypt** (`node:crypto`, N=2^15, salt 16 byte/tài khoản), so sánh thời gian hằng; không bao giờ trả `password_hash` ra API.
- Sai tên đăng nhập và sai mật khẩu trả **cùng một lỗi** `INVALID_CREDENTIALS`, cùng thời gian xử lý (băm với hash giả) → không dò được tên đăng nhập nào tồn tại.
- Giới hạn **20 lần / 15 phút / IP** cho đăng nhập và đổi mật khẩu.
- Phiên: cookie `httpOnly; SameSite=Lax; Secure` (production), 12 giờ, mang `session_version`. Đổi mật khẩu, đặt lại mật khẩu, đổi vai trò hoặc khoá tài khoản → tăng `session_version` → mọi phiên cũ hết hiệu lực ở request kế tiếp. Vai trò và trạng thái khoá đọc lại từ DB mỗi request. Mỗi phiên có mã `jti`; **đăng xuất thu hồi đúng phiên đó** (ghi vào `revoked_sessions` tới khi hết hạn, migration `018`) — bản sao cookie không dùng lại được, các thiết bị khác vẫn đăng nhập. Giới hạn đăng nhập / kết nối trực tiếp theo IP dựa vào `TRUST_PROXY` (số reverse proxy phía trước, mặc định 1; chạy trực tiếp không proxy thì đặt `0` để không tin `X-Forwarded-For`).
- Chống CSRF: header `X-Requested-With: fetch` + kiểm tra `Origin`.
- Excel/CSV xử lý trên trình duyệt (không có endpoint nhận file → không có rủi ro file độc/zip bomb phía server); dùng bản đọc không cần Web Worker nên hợp CSP `script-src 'self'`.
- **MSSV, SĐT, email là dữ liệu cá nhân**: chỉ API dành cho BTC trả ra (`/tournaments/:id/athletes`); danh sách đội công khai chỉ có tên, CLB và id hồ sơ. Nhật ký sửa hồ sơ chỉ ghi **tên trường** đã sửa, không ghi giá trị. Hồ sơ không còn ở đội nào bị xoá. File Excel xuất ra có MSSV/SĐT — BTC tự bảo quản.
- **Kênh trực tiếp (SSE)** `/tournaments/:id/stream` chỉ báo "giải vừa đổi" kèm phạm vi, không mang dữ liệu trận → client gọi lại API thường, quyền xem không đổi. `data` là `{"kind":"match","matchIds":[…]}` khi chỉ vài trận đổi — nhập điểm, lưu tạm, phân công trọng tài, **gọi vào sân, rút về, dời trận, bắt đầu trận** → trang công khai, TV và trang biên bản chỉ tải `GET /matches/:id?rallies=0` của các trận đó. **Xác nhận kết quả / bỏ cuộc** gửi `{"kind":"match","matchIds":[trận vừa xong, các trận nhận đội thắng…],"categoryIds":[nội dung]}` → tải thêm bảng xếp hạng / nhánh của nội dung đó, **không** tải lại cả lịch. Điểm / lưu tạm của trận **đã đang đánh** thêm `"score":true` (chỉ giữ khi mọi thay đổi gộp đều là tỉ số) → *Điều phối sân* chỉ vá tỉ số, không tải lại bảng sân; *Tổng quan*, *Xếp lịch sân*, *Trận đấu & trọng tài* cũng nghe kênh này (poll dự phòng 60 giây khi có kết nối). Còn lại (bốc thăm, xếp lịch, sửa đội / nội dung / giải, xoá đội / nội dung, khôi phục giải, gỡ trọng tài, mở lại trận, trọng tài sân, trận đầu tiên làm giải chuyển "Đang diễn ra") là `{"kind":"structure"}` → tải lại toàn bộ. Các thay đổi trong 250 ms được gộp; quá 20 trận coi như `structure`; giải nháp chỉ BTC mở được. Tối đa 1.000 kết nối/instance và **10 kết nối mỗi IP** (quá → 503, client dùng polling).
- Mọi truy vấn SQL tham số hoá; mọi dữ liệu vào kiểm tra bằng zod; lỗi trả `application/problem+json` không lộ chi tiết nội bộ.
- **Chỉ có giao diện sáng** (đã bỏ bộ chọn Hệ thống / Sáng / Tối): không phụ thuộc cài đặt Tối của máy; lựa chọn cũ còn lưu (`localStorage` khoá `st-theme`) được xoá khi mở trang. Vùng cố ý tối (sidebar quản trị, TV, banner, chân trang) giữ nguyên. Tương phản chữ đạt WCAG AA trên các trang chính.
- **Nhận diện Atlas Studio**: toàn bộ giao diện dùng nền than, ánh đỏ và chữ sáng, từ điều hướng đến các trang giải, quản trị, tài khoản, bàn trọng tài và TV. Khung, thẻ, bảng, biểu mẫu, hộp thoại và nút đều bo góc; trạng thái nghiệp vụ vẫn có nhãn chữ và màu riêng. Giữ vùng chạm tối thiểu 44px, focus bàn phím và hỗ trợ giảm chuyển động. Biên bản trên web dùng nền tối, bản in/PDF vẫn nền trắng.
- **Trang chủ**: chữ Smash Team cỡ lớn và thẻ giải xếp so le trên máy tính. Có mục hướng dẫn và hỏi đáp. Danh sách giải lọc ngay trên dữ liệu đã tải; chỉ hiện lựa chọn Nháp khi người xem có giải nháp trong danh sách. Hai nút tra cứu trên máy tính chuyển xuống thanh đáy trên điện thoại.
- **Tổng quan quản trị**: banner Atlas hiển thị địa điểm, giờ bắt đầu, tiến độ và lối vào Điều phối sân. Thanh bên, thanh tiêu đề, số liệu, trận trên sân, nhật ký và cấu hình cùng dùng bảng màu Atlas.
- **Không gian admin**: thanh bên chia nhóm Điều hành / Chuẩn bị giải / Quản trị, thu gọn thành biểu tượng trên máy tính; menu điện thoại giữ focus, đóng bằng Esc và không cho focus vào nội dung phía sau. Tổng quan hiển thị tiến độ (không tính trận miễn đấu/huỷ), số sân trống theo trạng thái chiếm sân thực tế, các trận trên sân và lối tắt tới điều phối/xếp lịch/nội dung/TV. Cấu hình và vùng nguy hiểm nằm trong mục thu gọn, vẫn giữ kiểm tra quyền và xác nhận cũ. Điều phối sân có số sân trống / đã gọi / đang đánh / trận chờ theo dữ liệu hiện tại.
- **Tải dữ liệu tiết kiệm**: các GET cùng đường dẫn đang chạy trong cùng tab được gộp; mỗi nơi nhận bản JSON riêng và có thể huỷ độc lập. Lớp API không lưu cache kết quả, không chia sẻ request phía máy chủ; mọi thao tác ghi/đổi phiên bỏ việc dùng chung các GET cũ. Giữ cache công khai có giới hạn khi chuyển tab của `usePoll`, cập nhật tại chỗ qua `mutate` và quy tắc chỉ nhận kết quả mới nhất; đổi trang/bộ lọc huỷ lượt tải cũ. Tab ẩn không tự tải theo polling/SSE; quay lại sẽ làm mới dữ liệu. Giữ phạm vi SSE (`matchEvent`, `resultTick`, `anyTick`) để chỉ tải trận/nội dung bị đổi; thao tác chọn giao đầu tiên chuyển giải sang đang diễn ra sẽ báo thay đổi toàn bộ. Đổi nhịp polling do trạng thái SSE không tự khởi tạo thêm request; `ms <= 0` vẫn tắt chu kỳ. Công cụ Excel chỉ tải khi mở mục Nhập / xuất (giữ trạng thái khi thu gọn); nhánh đấu và kết quả tìm VĐV hai bước tải theo nhu cầu, có trạng thái chờ.
- **Tương thích bảng xếp hạng**: ưu tiên `GET /tournaments/:id/standings`. Chỉ khi nhận đúng `404 NOT_FOUND` với tiêu đề “API không tồn tại” mới dùng `GET /categories/:id/standings` cho các nội dung đã bốc thăm, tối đa bốn request đồng thời và giữ thứ tự nội dung. Trong một phút, trang nhớ máy chủ chưa có route tổng hợp để không lặp lỗi mỗi chu kỳ; sau đó thử lại. Không lưu kết quả riêng, không chia sẻ trạng thái giữa các trang/phiên. Các lỗi quyền, tài nguyên không tồn tại, mạng hoặc máy chủ vẫn được báo; huỷ tải khi chuyển trang/bộ lọc vẫn được giữ. Thay đổi cấu trúc qua SSE làm mới metadata giải; danh sách ID/giai đoạn nội dung đổi sẽ tải lại BXH để hiển thị ngay bảng vừa bốc thăm. Áp dụng cho Bảng đấu và phần BXH khi tìm VĐV trong Lịch.
- **Font chữ**: Hanken Grotesk (font của template Atlas, biến thiên 100–900) tự phục vụ bằng một WOFF2 gộp Latin/tiếng Việt (~40 KB), preload từ HTML và `font-display: swap`. Màu nhấn đỏ `#ff484e`. Font dự phòng Arial chỉnh metric theo Hanken; tránh tải thêm cả bộ Latin mở rộng vì một số chữ tiếng Việt. Không cần kết nối Google Fonts khi build. Nguồn, giấy phép và cách tạo lại nằm trong `frontend/app/fonts/README.md`.
- **Chỉ khi dev**: `DATABASE_URL=pglite:...` (Postgres WASM, không cần cài Postgres) và `DEV_LOGIN=1` (nút "Dev: Admin / Dev: Trọng tài"). Cấu hình **từ chối** cả hai ở production.

<sub>[↑ Back to contents](#contents)</sub>

## 10. API

Tiền tố `/api`. Request ghi phải có header `X-Requested-With: fetch`. Lỗi: `application/problem+json` (`status`, `code`, `title`, `issues`).

| Method | Đường dẫn | Quyền | Chức năng |
|---|---|---|---|
| POST | `/auth/login` `{username, password}` · `/auth/logout` | — | Đăng nhập · đăng xuất (thu hồi phiên hiện tại phía máy chủ) |
| POST | `/auth/dev-login` | — (chỉ khi `DEV_LOGIN=1`) | Đăng nhập dev |
| GET | `/me` | — | Người đang đăng nhập; `isAthlete` = tài khoản gắn hồ sơ VĐV ở giải chưa xoá |
| POST | `/me/password` `{currentPassword, newPassword}` | đã đăng nhập | Tự đổi mật khẩu |
| GET · POST | `/admin/users[?q=]` · `{username, fullName, password, role, refereeTournamentIds?}` | quản trị viên | Danh sách (kèm `referee_tournament_ids`) · tạo tài khoản; `refereeTournamentIds` (≤ 50) thêm làm trọng tài các giải đó cùng giao dịch — giải không tồn tại / đã xoá → `422 TOURNAMENT_NOT_FOUND`, không tạo gì |
| PATCH · DELETE | `/admin/users/:id` `{fullName?, role?, password?, disabled?, refereeTournamentIds?}` | quản trị viên | Sửa, đặt lại mật khẩu, khoá / mở khoá, đồng bộ giải làm trọng tài · xoá tài khoản thường không phải admin (`409 CANNOT_DELETE_ADMIN`, `409 SELF_DELETE`, `409 USER_OWNS_TOURNAMENT`; giữ lại nhật ký với `actor_user_id = NULL`) |
| GET | `/tournaments` · `/tournaments/:slug` | công khai (Nháp: BTC) | Danh sách giải · chi tiết giải + nội dung |
| POST | `/tournaments` | Quản trị viên | Tạo giải |
| PATCH | `/tournaments/:id` `{name?, slug?, venue?, startsAt?, courts?, slotMinutes?, restMinutes?, courtLabels?, status?}` | BTC | Sửa giải, đổi trạng thái (slug trùng → `409 SLUG_TAKEN`). `courtLabels`: số hiệu sân, phần tử i là tên sân i+1 (`''` = số sân), trùng → `422`; giải trả `court_labels`, mỗi trận trả `courtLabels`. Đổi `startsAt` → lưới lịch sân dời theo (trả `shiftedSlots`; tràn khung sang ngày sau → `409 SLOT_OVERLAP`) |
| DELETE | `/tournaments/:id` `{confirmSlug?, force?}` | Quản trị viên / người tạo giải | Xoá mềm (khôi phục 7 ngày); mặc định giải đang diễn ra → `409 TOURNAMENT_ONGOING` và cần `confirmSlug`; truyền `force: true` để xoá không cần điều kiện |
| POST · GET | `/tournaments/:id/restore` · `/deleted-tournaments` | Quản trị viên / người tạo giải | Khôi phục (quá hạn → `409 RESTORE_EXPIRED`) · giải đã xoá còn khôi phục được |
| GET | `/tournaments/:id/matches?court&status&categoryId` | công khai | Lịch / danh sách trận |
| GET | `/tournaments/:id/slots` | Như xem lịch | Khung giờ của lưới lịch sân `[{id, startsAt, minutes, kind, label}]` |
| POST | `/tournaments/:id/slots` `{count, minutes, kind?, label?, afterSlotId? \| startAt?}` | BTC | Thêm khung (sau một khung / lúc `startAt` / nối cuối lịch; giải chưa có khung → giờ khai mạc); khung sau lùi đủ chỗ |
| PATCH · DELETE | `/slots/:id` `{startAt?, minutes?, kind?, label?}` | BTC | Sửa khung (khung sau trong ngày dời theo) · xoá khung trống (khung sau kéo lên). `409 SLOT_OVERLAP` · `SLOT_NOT_EMPTY` |
| POST | `/tournaments/:id/matches/bulk` | BTC | Chọn nhiều trận trên lưới: `{action: 'unplace' \| 'uncall', matchIds}` (≤ 100). `uncall` nhận trận đã gọi chưa có điểm, kể cả trận đã bắt đầu còn 0-0 (về lại chờ, xoá biên bản). Cả lô một giao dịch; một trận vướng → không đổi trận nào, lỗi kèm `matchId` |
| PUT | `/matches/:id/placement` `{slotId, court}` · `{slotId: null}` | BTC | Đặt trận chờ vào ô / đổi chỗ / gỡ khỏi lưới. `409 PLAYER_TAKEN` · `CELL_TAKEN` · `MATCH_NOT_WAITING` |
| GET | `/tournaments/:id/events` | BTC | Nhật ký thao tác |
| GET | `/tournaments/:id/sponsors` | Ai xem được giải | Nhà tài trợ theo thứ tự `[{id, name, logo, position}]`; `logo` là data URL ảnh |
| POST | `/tournaments/:id/sponsors` `{name, logo}` | BTC | Thêm nhà tài trợ; `logo` là data URL `image/png·jpeg·webp` ≤ 60 000 ký tự; tối đa 12 (`409 SPONSOR_LIMIT`) |
| PUT | `/tournaments/:id/sponsors/order` `{ids}` | BTC | Xếp lại thứ tự; `ids` phải đúng danh sách hiện có (`422 SPONSOR_ORDER_MISMATCH`) |
| DELETE | `/sponsors/:id` | BTC của giải đó | Xoá nhà tài trợ |
| GET · PUT · DELETE | `/tournaments/:id/staff[/:userId]` | BTC | BTC & trọng tài |
| GET · POST | `/tournaments/:id/referees` `{username, fullName, password}` | BTC | Danh sách trọng tài kèm tài khoản (`can_manage`) · tạo tài khoản trọng tài + thêm vào giải |
| PATCH · DELETE | `/tournaments/:id/referees/:userId` `{fullName?, password?, disabled?}` | BTC | Đổi tên / đặt lại mật khẩu / khoá – mở khoá · gỡ khỏi giải (khoá tài khoản nếu không còn làm giải nào) |
| POST | `/tournaments/:id/categories` `{format?, thirdPlace?, …}` | BTC | **Tạo** nội dung, tuỳ chọn tranh hạng Ba–Tư; `format`: `groups` (mặc định) \| `knockout` = không chia bảng (xem 7.1a) |
| PATCH · DELETE | `/categories/:id` | BTC | **Sửa · xoá** nội dung; `thirdPlace` chỉ đổi trước khi tạo nhánh |
| PUT | `/categories/:id/round-rules` `{rules: [{stage: group\|knockout, fromEnd?: 1..6\|null, pointsToWin, maxPoints, gamesToWin}]}` | BTC | Luật điểm theo vòng (thay toàn bộ; `[]` = bỏ hết). `fromEnd`: 1 = chung kết, 2 = bán kết, 3 = tứ kết; `null` = mọi vòng loại |
| GET | `/categories/:id/entries` · `standings` · `bracket` | công khai | Đội · bảng xếp hạng · nhánh (`rounds` là nhánh vô địch, `thirdPlace` là trận tranh hạng hoặc `null`) |
| GET | `/tournaments/:id/standings` | công khai (Nháp: BTC) | Bảng xếp hạng mọi nội dung đã bốc thăm trong một request: `[{categoryId, groups}]` (mỗi phần tử giống `/categories/:id/standings`) — trang giải dùng cho tab Bảng đấu / tìm VĐV |
| POST | `/categories/:id/entries` `{entries: [{player1Name, player1StudentId?, player1Phone?, player1Email?, player2…, club}]}` | BTC | Thêm đội (≤ 256 / lần, cả lô một giao dịch); gắn hồ sơ VĐV theo [7.10](#710-nhận-diện-vđv) |
| GET | `/tournaments/:id/athletes` | BTC | Hồ sơ VĐV (MSSV, SĐT, email, nội dung đăng ký, `categoryId` và `canDisqualify` cho từng đăng ký) |
| PATCH | `/athletes/:id` `{fullName?, studentId?, phone?, email?, club?, userId?}` | BTC | Sửa hồ sơ VĐV; `userId` = tài khoản trọng tài / BTC của giải mà VĐV cũng là (null = bỏ gắn) |
| POST | `/athletes/:id/disqualify` `{scope, categoryId?, reason}` | BTC | Truất quyền VĐV ở một nội dung (`scope: category`, bắt buộc `categoryId`) hoặc `scope: tournament`; trả danh sách đội bị ảnh hưởng |
| GET | `/tournaments/:id/stream` | công khai (Nháp: BTC) | Server-Sent Events: `event: changed` mỗi khi giải đổi; `data`: `{"kind":"match","matchIds":[…],"categoryIds"?:[…],"score"?:true}` hoặc `{"kind":"structure"}` |
| POST | `/categories/:id/draw` `{groups?: [{name, entryIds}]}` | BTC | Bốc thăm ngẫu nhiên / bốc lại; có `groups` = chia bảng có sẵn. Nội dung `format: knockout` → bốc thẳng vào nhánh (7.1a) |
| POST | `/categories/:id/swap` `{entryA, entryB}` | BTC | Đổi bảng 2 đội (mỗi đội nhận vị trí / mã đội của đội kia) |
| PATCH | `/categories/:id/groups/:groupId` `{name}` | BTC | Đổi tên bảng (bỏ tiền tố "Bảng", viết hoa, 1–4 chữ/số); trận giữ nguyên, mã đội đổi theo; trùng tên → `409 GROUP_NAME_TAKEN` |
| POST | `/categories/:id/knockout` `{pairs?}` | BTC | Tạo nhánh loại trực tiếp, trả `thirdPlaceId` nếu có tranh hạng; `409 THIRD_PLACE_NEEDS_SEMIFINALS` khi đã bật mà không đủ hai trận bán kết. `pairs` = nhánh thủ công: `[[entryId \| null, entryId \| null], …]` các cặp vòng đầu theo thứ tự nhánh (1, 2, 4… tối đa 32 cặp; `null` = miễn đấu); bỏ trống = xếp theo bảng. Gọi lại khi nhánh đã có = tạo lại / sửa nhánh (trả `redraw: true`), chỉ khi chưa trận nào của nhánh có điểm (`409 KNOCKOUT_STARTED`) hoặc được gọi vào sân (`409 MATCH_CALLED`) |
| PATCH · DELETE | `/entries/:id` | BTC | Sửa · xoá đội; sửa trùng hồ sơ VĐV với đội khác cùng nội dung → `409 ATHLETE_ALREADY_ENTERED` |
| POST | `/entries/:id/disqualify` `{reason}` · `/entries/:id/reinstate` | BTC | Truất quyền theo đội (API cũ) · huỷ truất quyền theo đội |
| GET | `/matches/:id[?rallies=0]` · `/referee/queue` | công khai · trọng tài | Chi tiết trận (`isThirdPlace` cho trận tranh hạng; `rallies` là biên bản, dùng `?rallies=0` bỏ biên bản) · hàng đợi trọng tài |
| GET | `/referee/my-matches` | đã đăng nhập | Trận chưa xong mà mình thi đấu (hồ sơ VĐV gắn tài khoản), giải đang công bố / diễn ra; trận đã gọi / đang đánh lên đầu |
| POST | `/matches/:id/start` `{version}` | Trọng tài / BTC | Chỉ giữ tương thích giao diện cũ; Bàn điểm mới không sử dụng. Bắt đầu trên sân đã gán, ghi nhật ký `start_match` (migration 012) |
| PUT | `/matches/:id/score` `{action, version, games, walkoverWinner?}` | Trọng tài / BTC | Lưu điểm, xác nhận, bỏ cuộc. Trận có biên bản mà tỉ số khác biên bản → ghi mốc `override` (BTC sửa tay) |
| PUT | `/matches/:id/result` `{action, version, reason, games?, walkoverWinner?}` | BTC | Đính chính kết quả đã chốt: `finish` cần `games`, `walkover` cần `walkoverWinner`; ghi `score_correct` (migration 013) |
| POST | `/matches/:id/rallies` `{type: start\|point\|fix_server, side?, server?, receiver?, expectedSeq}` | Trọng tài / BTC | Thêm 1 sự kiện biên bản; máy chủ tự tính tỉ số + người giao, cập nhật `games` cùng giao dịch; lệch `expectedSeq` → `409 RALLY_CONFLICT` |
| DELETE | `/matches/:id/rallies/last?expectedSeq=N` | Trọng tài / BTC | Hoàn tác sự kiện cuối (chỉ khi trận chưa xác nhận) |
| POST | `/matches/:id/no-show` | Người chấm của trận, BTC | Báo VĐV đã được gọi mà chưa vào sân (`{side: 'a'|'b'|'both'}`, migration 026) |
| POST · PUT | `/matches/:id/reopen` · `/matches/:id/referee` | BTC | Mở lại trận · phân công trọng tài cho trận (`refereeUserId`, hoặc `none: true` = *Chưa có trọng tài*; trận đang đánh cần `force: true` để đổi người chấm, không thì `409 REFEREE_LOCKED`; ghi nhật ký `assign_referee`, migration 016, 025) |
| GET | `/tournaments/:id/courts` | BTC | Bảng điều phối: từng sân (trọng tài, trận đang chiếm, gợi ý) + hàng chờ |
| PUT | `/tournaments/:id/courts/:court/referee` `{refereeUserId, move?}` | BTC | Giao / bỏ trọng tài phụ trách sân. Người đang phụ trách sân khác → `409 REFEREE_BUSY {fromCourt}`; `move: true` = chuyển sang sân này |
| POST | `/matches/:id/call` `{court, refereeUserId?}` · `/matches/:id/uncall` | BTC | Gọi trận vào sân (tuỳ chọn phân công trọng tài trận) · rút về hàng chờ (cả trận đang đánh khi tỉ số còn 0-0) |
| PATCH | `/matches/:id` `{court}` | BTC | Chỉ đổi sân (trận đang ở sân: sân mới phải trống). Đổi giờ dùng `PUT /matches/:id/placement`; gửi `scheduledAt` → `422` |
| GET | `/users?q=` | BTC | Tìm tài khoản (tên / tên đăng nhập) để thêm vào giải — BTC không thấy tài khoản quản trị viên |

<sub>[↑ Back to contents](#contents)</sub>

## 11. Mô hình dữ liệu

Database riêng của web giải. Migration: `backend/migrations/001_init.sql` → `007_round_rules.sql` (`004` = tài khoản riêng, `005` = điều phối sân, `006` = hồ sơ VĐV, `007` = luật điểm theo vòng).

```mermaid
erDiagram
  users ||--o{ tournament_staff : "làm BTC / trọng tài"
  tournaments ||--o{ tournament_staff : "có"
  tournaments ||--o{ court_referees : "trọng tài sân"
  users ||--o{ court_referees : "phụ trách sân"
  tournaments ||--o{ categories : "gồm"
  categories ||--o{ entries : "đội đăng ký"
  tournaments ||--o{ athletes : "hồ sơ VĐV"
  athletes ||--o{ entries : "VĐV 1 / VĐV 2"
  categories ||--o{ groups : "chia bảng"
  groups ||--o{ group_members : "có"
  entries ||--o| group_members : "thuộc 1 bảng"
  categories ||--o{ matches : "có"
  entries ||--o{ matches : "đội A / B"
  matches ||--o{ match_score_events : "nhật ký điểm"
  matches ||--o{ match_rallies : "biên bản"
  tournaments ||--o{ tournament_events : "nhật ký BTC"
  categories |o--o{ tournament_events : "về nội dung"
  users ||--o{ tournament_events : "người làm"
  tournaments |o--o{ users : "tạo TK trọng tài"

  users {
    uuid id PK
    text username UK "a-z 0-9 . _ -"
    text role "admin user"
    text password_hash "scrypt"
    int session_version
    timestamptz disabled_at
    uuid created_for_tournament_id FK "giải đã tạo TK trọng tài này"
  }
  revoked_sessions {
    uuid jti PK "phiên đã đăng xuất"
    timestamptz expires_at "tự dọn khi hết hạn"
  }
  tournaments {
    uuid id PK
    text slug UK
    text status "draft published ongoing completed"
    int courts
    int slot_minutes
  }
  categories {
    uuid id PK
    text code "duy nhất trong giải"
    bool is_doubles
    text format "groups | knockout"
    int group_count
    int advance_per_group
    int points_to_win
    int max_points
    int games_to_win
    jsonb round_rules "luật theo vòng"
    text stage "setup groups knockout completed"
  }
  athletes {
    uuid id PK
    uuid tournament_id FK
    text full_name
    text student_id UK "MSSV, theo giải"
    text phone UK "theo giải"
    text email
  }
  entries {
    uuid id PK
    uuid player1_athlete_id FK
    uuid player2_athlete_id FK
    text player1_name
    text player2_name
    text club
    int draw_lot "bốc thăm phụ"
    timestamptz disqualified_at
    text dq_reason
  }
  matches {
    uuid id PK
    text stage "group knockout"
    text status "pending scheduled live finished walkover bye cancelled"
    jsonb games
    int court
    timestamptz scheduled_at "= giờ khung khi trận chờ"
    uuid slot_id FK "ô trên lưới lịch sân"
    timestamptz called_at "đã gọi vào sân"
    int planned_court "sân dự kiến khi đang được gọi"
    uuid next_match_id FK
    int version "khoá lạc quan"
  }
  court_referees {
    uuid tournament_id PK
    int court PK
    uuid user_id FK
  }
  tournament_events {
    bigint id PK
    text action
    jsonb details
  }
```

<sub>[↑ Back to contents](#contents)</sub>

## 12. Giới hạn hiện tại

- Kênh trực tiếp (SSE) và rate limit nằm trong bộ nhớ → đúng với **1 instance API**; chạy nhiều instance cần Postgres LISTEN/NOTIFY hoặc Redis (client vẫn có polling dự phòng nên chỉ chậm hơn, không sai).
- Bỏ cuộc tính thắng; dù trận đang ở tỉ số nào, kết quả dùng để xếp hạng là **N–0** (N là số điểm thắng theo quy định của vòng đó).
- Số bảng lẻ lấy 2 đội/bảng: có thể gặp lại đội cùng bảng ở vòng 2 của nhánh.
- Không đổi được số bảng sau khi bốc thăm (phải xoá nội dung khi chưa đánh, hoặc giữ nguyên).
- Chưa có đăng ký thi đấu online / thu phí; chưa có "quên mật khẩu" qua email (quản trị viên đặt lại).
- Nhập Excel: mỗi nội dung một giao dịch; lỗi giữa chừng khi nhập nhiều nội dung thì nội dung đã nhập vẫn giữ (nhập lại cả file an toàn vì trùng tự bỏ qua).

<sub>[↑ Back to contents](#contents)</sub>
