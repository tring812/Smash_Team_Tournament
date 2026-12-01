/** Kiểm tra nhận diện và các thuộc tính truy cập của thành phần giao diện. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const load = createRequire(import.meta.url);
Module._extensions[".tsx"] = (mod, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  mod._compile(outputText, filename);
};
const { RedLineBrand, StartingCourt } = load("../app/components/RedLineBrand.tsx");
const { AtlasBrand } = load("../app/components/AtlasBrand.tsx");
const { Button, PageHeader, Card, Field, Notice } = load("../app/components/ui.tsx");
const render = (component, props) => renderToStaticMarkup(createElement(component, props));

test("nhận diện có tên Red Line và ngữ cảnh cầu lông", () => {
  const html = render(RedLineBrand);
  assert.match(html, /Red /);
  assert.match(html, /Line/);
  assert.match(html, /Smash Team · Cầu lông/);
  assert.match(html, /aria-hidden="true"/);
});
test("minh hoạ là véc-tơ trang trí, không gọi ảnh từ xa", () => {
  const html = render(StartingCourt);
  assert.match(html, /<svg/);
  assert.match(html, /aria-hidden="true"/);
  assert.doesNotMatch(html, /<image|<img|https?:/);
});
test("nút mới vẫn khoá khi bận và không tự gửi biểu mẫu", () => {
  const html = render(Button, { loading: true, children: "Xác nhận kết quả" });
  assert.match(html, /type="button"/);
  assert.match(html, /disabled=""/);
  assert.match(html, /Đang xử lý/);
  assert.match(html, /min-h-11/);
});
test("tiêu đề, thẻ và thông báo vẫn có cấu trúc ngữ nghĩa", () => {
  assert.match(render(PageHeader, { title: "Bàn trọng tài", eyebrow: "Trọng tài" }), /<h1[^>]*>Bàn trọng tài<\/h1>/);
  assert.match(render(Card, { title: "Tổng quan", children: "Lịch đấu" }), /<section/);
  assert.match(render(Notice, { kind: "error", children: "Sân đang bận" }), /role="alert"/);
});

test("nhận diện Atlas giữ tên thương hiệu và ẩn ký hiệu trang trí khỏi trình đọc màn hình", () => {
  assert.match(render(AtlasBrand), /src="\/smash-team-logo\.png".*aria-hidden="true".*<span>Smash Team<\/span>/);
  assert.doesNotMatch(render(AtlasBrand, { compact: true }), /Smash Team/);
});

test("banner Atlas có tiêu đề chính, mô tả và thao tác; tiêu đề thường dùng khung gọn", () => {
  const html = render(PageHeader, {
    variant: "atlas", title: "Giải Smash Team", eyebrow: "Giải cầu lông",
    desc: "Sân số 1", actions: createElement("a", { href: "/t/demo/tv" }, "Chiếu màn hình"),
  });
  assert.match(html, /atlas-band theme-fixed/);
  assert.match(html, /<h1[^>]*>Giải Smash Team<\/h1>/);
  assert.match(html, /Sân số 1/);
  assert.match(html, /href="\/t\/demo\/tv"/);
  assert.doesNotMatch(render(PageHeader, { title: "Điều phối sân" }), /theme-fixed/);
});

test("thẻ, trường nhập và nút chính dùng bảng màu Atlas", () => {
  assert.match(render(Card, { title: "Tổng quan" }), /atlas-card bg-surface/);
  assert.match(render(Field, { label: "Tên giải" }), /<input[^>]*class="atlas-field /);
  assert.match(render(Button, { variant: "primary" }), /bg-primary text-on-primary/);
});

test("màu chữ chính, chữ phụ và trạng thái đạt tương phản AA trên nền tương ứng", () => {
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const palette = new Map(Array.from(css.matchAll(/--color-([\w-]+): #([\da-f]{6});/g), ([, key, color]) => [key, color]));
  const luminance = (key) => {
    const hex = palette.get(key);
    assert.ok(hex, `Thiếu màu ${key}`);
    const [r, g, b] = hex.match(/../g).map((channel) => {
      const v = parseInt(channel, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const [fg, bg] of [
    ["foreground", "background"], ["muted", "surface"], ["slate-400", "surface-2"],
    ["on-primary", "primary"], ["primary", "surface"], ["red-700", "red-50"],
    ["emerald-800", "emerald-50"], ["amber-800", "amber-50"], ["sky-800", "sky-50"],
  ]) {
    const values = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    assert.ok((values[0] + 0.05) / (values[1] + 0.05) >= 4.5, `${fg} / ${bg}`);
  }
});
