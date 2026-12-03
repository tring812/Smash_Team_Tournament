/** Trải nghiệm Android: nút Back đóng hộp thoại, bàn phím không che ô nhập, Bàn điểm không bị vuốt tải lại. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("Modal và menu điều hướng đóng bằng nút Back (CloseWatcher)", () => {
  const ui = read("../app/components/ui.tsx");
  assert.match(ui, /CloseWatcher/);
  assert.match(ui, /function ModalBase[\s\S]*useCloseOnBack\(open, onClose\)/);
  assert.match(read("../app/components/SiteNav.tsx"), /function useDismiss[\s\S]*useCloseOnBack\(/);
});

test("bàn phím ảo thu nhỏ vùng hiển thị; thanh tab ẩn khi đang gõ", () => {
  assert.match(read("../app/layout.tsx"), /interactiveWidget: "resizes-content"/);
  assert.match(read("../app/globals.css"), /\(pointer: coarse\)[\s\S]*:focus\)[\s\S]*\[data-tabbar\] \{ display: none; \}/);
});

test("Bàn điểm chặn vuốt tải lại trang", () => {
  assert.match(read("../app/globals.css"), /html:has\(\[data-ref-scoring\]\) \{ overscroll-behavior-y: none; \}/);
  assert.match(read("../app/ref/[matchId]/page.tsx"), /data-ref-scoring/);
});
