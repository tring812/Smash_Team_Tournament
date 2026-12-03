/** Chặn việc đưa font ngoài và tệp quá lớn trở lại đường tải ban đầu. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const layout = fs.readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("Hanken Grotesk tự phục vụ, preload và swap, biến thiên 100–900", () => {
  assert.match(layout, /from "next\/font\/local"/);
  assert.doesNotMatch(layout, /next\/font\/google/);
  assert.equal((layout.match(/display: "swap"/g) ?? []).length, 1);
  assert.equal((layout.match(/preload: true/g) ?? []).length, 1);
  assert.match(layout, /weight: "100 900"/);
  assert.match(css, /--font-sans: var\(--font-hanken\)/);
});

test("font dự phòng chỉnh metric theo Hanken để tránh nhảy bố cục khi swap", () => {
  assert.match(layout, /adjustFontFallback: false/);
  assert.ok(layout.includes('"Smash Hanken Fallback"'));
  assert.match(css, /font-family: "Smash Hanken Fallback";[^}]*size-adjust: 109\.36%/s);
});

test("một WOFF2 gộp Latin/tiếng Việt, dưới 60 KB", () => {
  const paths = [...layout.matchAll(/path: "(\.\/fonts\/[^"\s]+\.woff2)"/g)].map((m) => m[1]);
  assert.deepEqual(paths, ["./fonts/HankenGrotesk-latin-vietnamese.woff2"]);
  const bytes = fs.readFileSync(new URL(`../app/${paths[0]}`, import.meta.url));
  assert.equal(bytes.subarray(0, 4).toString(), "wOF2");
  assert.ok(bytes.length < 60000, `Font vượt ngân sách: ${bytes.length} byte`);
});

test("màu nhấn đỏ #ff484e, không còn tông cam", () => {
  assert.match(css, /--color-primary: #ff484e;/);
  assert.doesNotMatch(css, /#ff4210|#ff6a40|#ff6975|#fca5a5|#dc2626/);
  const atlas = fs.readFileSync(new URL("../app/atlas.css", import.meta.url), "utf8");
  assert.doesNotMatch(atlas, /ff4210|#ff2a0a|#ff7a1a/);
});
