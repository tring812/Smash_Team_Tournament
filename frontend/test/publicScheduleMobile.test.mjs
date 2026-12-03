/** Lịch công khai trên điện thoại: không tràn ngang (iOS thu nhỏ cả trang), chip một hàng, lịch không lẫn trận đã đấu. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const views = read("../app/components/ScheduleViews.tsx");
const hub = read("../app/t/[slug]/TournamentHub.tsx");
const css = read("../app/globals.css");
const atlas = read("../app/atlas.css");
const nav = read("../app/components/SiteNav.tsx");

test("html chặn tràn ngang (clip, dự phòng hidden); body không dùng hidden để giữ position: sticky", () => {
  assert.match(css, /html \{ overflow-x: hidden; overflow-x: clip; \}/);
  assert.doesNotMatch(css, /body \{[^}]*overflow-x: hidden/);
  assert.match(atlas, /\.atlas-glow \{[^}]*overflow: hidden; overflow: clip;/);
});

test("mục Chưa xếp lịch bỏ trận đã đấu / huỷ / miễn đấu", () => {
  assert.match(views, /const PLAYED = new Set\(\["finished", "walkover", "cancelled", "bye"\]\);/);
  assert.match(views, /!m\.scheduledAt && !PLAYED\.has\(m\.status\)/);
});

test("lưới theo sân chỉ hiện sân có trận", () => {
  assert.match(views, /\.filter\(\(c\) => used\.has\(c\)\)/);
});

test("chip nội dung cuộn ngang một hàng trên điện thoại, xuống dòng từ sm", () => {
  assert.match(hub, /aria-label="Chọn nội dung"\s+className="flex w-full min-w-0 gap-2 overflow-x-auto[^"]*sm:flex-wrap[^"]*\[&>button\]:whitespace-nowrap"/);
});

test("popup tra cứu không rộng cố định quá màn hình", () => {
  assert.doesNotMatch(nav, /\bw-\[360px\]/);
  assert.match(nav, /w-\[min\(360px,calc\(100vw-2rem\)\)\]/);
});
