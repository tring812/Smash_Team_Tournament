# Font tự phục vụ

Hanken Grotesk biến thiên (trục độ đậm 100–900) — font của template Atlas (`atlas-studio.html`).
Tệp WOFF2 gộp Latin cơ bản và tiếng Việt (kể cả dấu tổ hợp), dấu câu và ký hiệu thường dùng.
Ký tự ngoài tập này dùng font dự phòng của hệ điều hành. Không dùng font này cho ngôn ngữ khác mà chưa kiểm tra độ phủ.

`next/font/local` tạo preload trực tiếp trong HTML, tự phục vụ cùng tên miền, giữ `font-display: swap`.
Font dự phòng `Smash Hanken Fallback` (Arial) chỉnh `size-adjust` / `ascent-override` / `descent-override`
theo metric của Hanken (trong `globals.css`) để chữ không nhảy bố cục khi font tải xong. Không cần tải font từ Google lúc build.

## Nguồn và giấy phép

Nguồn: kho [google/fonts](https://github.com/google/fonts), thư mục `ofl/hankengrotesk`.
Giấy phép SIL Open Font License trong `HankenGrotesk-OFL.txt`.
WOFF2 là bản rút gọn để nhúng vào ứng dụng; không cài làm font hệ thống.

## Tạo lại

Tải `ofl/hankengrotesk/HankenGrotesk[wght].ttf` về một thư mục riêng, đổi tên thành `HankenGrotesk.ttf` (không commit TTF).
Từ thư mục gốc repo, chạy:

```powershell
uv run --with fonttools==4.61.1 --with brotli==1.2.0 python frontend/scripts/subset-fonts.py <thu-muc-TTF>
```

Công cụ này chỉ dùng khi cập nhật font, không phải dependency hay bước build của web.
Script kiểm tra toàn bộ chữ tiếng Việt dựng sẵn và tám dấu tổ hợp NFD ở cả font gốc và bản nén.
Tệp hiện khoảng 40 KB. Sau cập nhật, chạy test `frontend/test/fontLoading.test.mjs`, typecheck, lint và build;
nếu đổi font thì tính lại metric font dự phòng.
