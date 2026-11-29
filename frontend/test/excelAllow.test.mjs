/** Nhập Excel: dòng lỗi cho qua được → BTC chọn "Vẫn nhập" / chọn nội dung; mặc định vẫn bỏ qua như trước. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import ts from 'typescript';
const load = createRequire(import.meta.url);
Module._extensions['.ts'] = (mod, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  mod._compile(outputText, filename);
};
const { planImport } = load('../app/lib/excel.ts');

const cat = (id, code, name, isDoubles = false) => ({ id, code, name, is_doubles: isDoubles, stage: 'setup', group_count: 2 });
const MS = cat('c-ms', 'MS', 'Đơn nam');
const MDA = cat('c-mda', 'MDA', 'Đôi nam A', true);
const MDB = cat('c-mdb', 'MDB', 'Đôi nam B', true);
const cats = [MS, MDA, MDB];
const sheet = (rows) => [{ sheet: 'DS', data: [['Nội dung', 'Họ tên', 'MSSV', 'Họ tên đồng đội', 'CLB'], ...rows] }];
const plan = (rows, allow) => planImport(sheet(rows), cats, undefined, {}, [], {}, {}, allow);
const names = (p, c) => (p.byCategory.find((g) => g.category.id === c.id)?.rows ?? []).map((r) => (r.p2 ? `${r.p1.name}/${r.p2.name}` : r.p1.name));

test('MSSV sai: mặc định bỏ qua dòng, lỗi có khoá + cách xử lý', () => {
  const p = plan([['MS', 'Trần Bình', '12', '', 'UIT'], ['MS', 'Lê An', '21520001', '', 'UIT']]);
  assert.deepEqual(names(p, MS), ['Lê An']);
  assert.equal(p.errors.length, 1);
  assert.equal(p.errors[0].key, 'DS|2|p1|sid');
  assert.match(p.errors[0].fix, /không có MSSV/);
  assert.equal(p.allowed.length, 0);
});

test('MSSV sai + "Vẫn nhập": nhập không có MSSV, dòng chuyển sang allowed', () => {
  const p = plan([['MS', 'Trần Bình', '12', '', 'UIT']], { 'DS|2|p1|sid': true });
  assert.deepEqual(names(p, MS), ['Trần Bình']);
  assert.equal(p.byCategory[0].rows[0].p1.studentId, null);
  assert.equal(p.errors.length, 0);
  assert.equal(p.allowed.length, 1);
});

test('nội dung đơn có đồng đội + "Vẫn nhập": bỏ đồng đội', () => {
  const sheets = [{ sheet: 'MS', data: [['Họ tên', 'Họ tên đồng đội'], ['Ngô Cường', 'Phạm Dũng']] }];
  const off = planImport(sheets, cats, undefined, {}, [], {}, {});
  assert.equal(off.errors[0].key, 'MS|2|solo|MS');
  const on = planImport(sheets, cats, undefined, {}, [], {}, {}, { 'MS|2|solo|MS': true });
  assert.deepEqual(names(on, MS), ['Ngô Cường']);
});

test('không rõ nội dung: BTC chọn nội dung để nhập; "true" không đủ', () => {
  const rows = [['Đôi nam', 'Hồ Hải', '', 'Vũ Sơn', 'VLU']];
  const p = plan(rows);
  const issue = p.errors.find((e) => e.key === 'DS|2|cat');
  assert.ok(issue, 'có lỗi chọn nội dung');
  assert.deepEqual(issue.choices.map((c) => c.code), ['MS', 'MDA', 'MDB']);
  assert.equal(plan(rows, { 'DS|2|cat': true }).byCategory.length, 0);
  const picked = plan(rows, { 'DS|2|cat': 'c-mdb' });
  assert.deepEqual(names(picked, MDB), ['Hồ Hải/Vũ Sơn']);
  assert.equal(picked.errors.length, 0);
});

test('lỗi chặn (thiếu đồng đội nội dung đôi) không có khoá — không cho qua', () => {
  const p = plan([['MDA', 'Đỗ Khoa', '', '', 'UIT']]);
  assert.equal(p.errors.length, 1);
  assert.equal(p.errors[0].key, undefined);
});

test('không còn nội dung nhận đăng ký → dòng không rõ nội dung là lỗi chặn', () => {
  const drawn = cats.map((c) => ({ ...c, stage: 'groups' }));
  const p = planImport(sheet([['Đôi nam', 'Hồ Hải', '', 'Vũ Sơn', 'VLU']]), drawn, undefined, {}, [], {}, {});
  assert.equal(p.errors.length, 1);
  assert.equal(p.errors[0].key, undefined);
});
