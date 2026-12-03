/** Chữ trên điện thoại (iPhone + Android): không bị bóp còn 1 ký tự / dòng, không mờ, ô nhập không làm iPhone phóng to. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../app", import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const tsx = walk(root).filter((f) => f.endsWith(".tsx"));

test("hàng flex-wrap không có cột chữ `min-w-0 flex-1` (cơ sở 0 → không bao giờ xuống dòng, chữ bị bóp từng ký tự)", () => {
  const bad = [];
  for (const f of tsx) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((l, i) => {
      if (!/className=[^>]*\bflex-wrap\b/.test(l)) return;
      for (let j = i + 1; j <= i + 3 && j < lines.length; j += 1) {
        if (/\bmin-w-0\b[^"]*\bflex-1\b|\bflex-1\b[^"]*\bmin-w-0\b/.test(lines[j]) && !/basis/.test(lines[j])) bad.push(`${f}:${j + 1}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

test("không dùng text-slate-200 / 300 (giao diện tối: gần trùng màu nền)", () => {
  assert.deepEqual(tsx.filter((f) => /\btext-slate-(200|300)\b/.test(readFileSync(f, "utf8"))), []);
});

test("ô nhập trên điện thoại tối thiểu 16px (iPhone không tự phóng to)", () => {
  assert.match(readFileSync(join(root, "globals.css"), "utf8"), /\(pointer: coarse\) \{\s*:is\(input[^{]*select, textarea\) \{ font-size: max\(16px, 1em\); \}/);
});

test("khung cuộn là khối chứa của phần tử absolute bên trong (sr-only không nới vùng bố cục điện thoại)", () => {
  assert.match(readFileSync(join(root, "globals.css"), "utf8"), /@layer base \{\s*:where\(\.overflow-auto, \.overflow-x-auto[^)]*\) \{ position: relative; \}/);
});
