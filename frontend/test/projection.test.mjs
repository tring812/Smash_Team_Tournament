/** Giờ dự kiến theo diễn biến thực tế (lib/projection.ts): trễ dồn theo sân và VĐV chung, khung nghỉ hấp thụ trễ. */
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
const { projectSchedule, since } = load('../app/lib/projection.ts');

const MIN = 60_000;
const T0 = Date.parse('2026-12-05T01:00:00.000Z'); // 08:00 giờ VN
const iso = (min) => new Date(T0 + min * MIN).toISOString();
const side = (...names) => ({ id: names.join('/'), name: names.join(' / '), players: names.map((n) => ({ athleteId: null, name: n })) });
let n = 0;
const match = (court, min, a, b, patch = {}) => ({
  id: `m${n += 1}`, status: 'scheduled', court, scheduledAt: iso(min), slotMinutes: 15, calledAt: null, courtSince: null,
  a: side(...a), b: side(...b), ...patch,
});

// Sân 2: trận đầu đang đánh từ 08:00, 15′. Huy đánh cả trận đó và trận 08:30 ở sân 4.
const live = match(2, 0, ['Huy', 'Long'], ['Nam', 'Đức'], { status: 'live', courtSince: iso(0) });
const next2 = match(2, 15, ['Kiên', 'Lâm'], ['Hào', 'Vinh']);
const s4 = match(4, 30, ['Hà', 'Toàn'], ['Mai', 'Huy']);
const s4After = match(4, 45, ['Phong'], ['Trí']);
const afterBreak = match(2, 75, ['Quý'], ['Thịnh']); // sau khung nghỉ 08:45–09:15 (sân 2 trống 08:30–09:15)
const all = [live, next2, s4, s4After, afterBreak];

test('đúng giờ: không trận nào trễ', () => {
  const p = projectSchedule(all, T0 + 10 * MIN, 30);
  for (const m of all) assert.equal(p.get(m.id).delay, 0, m.id);
  assert.equal(p.get(live.id).overrun, 0);
});

test('quá giờ 10′: trận sau cùng sân trễ, sân khác chưa ảnh hưởng', () => {
  const now = T0 + 25 * MIN; // trận 08:00 (15′) vẫn đang đánh lúc 08:25
  const p = projectSchedule(all, now, 30);
  assert.equal(p.get(live.id).overrun, 10);
  assert.equal(p.get(next2.id).start, now + 2 * MIN);
  assert.equal(p.get(next2.id).delay, 12);
  assert.equal(p.get(s4.id).delay, 0, 'Huy rảnh trước 08:30');
  assert.equal(p.get(afterBreak.id).delay, 0, 'khung nghỉ hấp thụ trễ');
});

test('quá giờ 25′: trễ lan sang sân 4 qua VĐV chung và dồn tiếp trên sân 4', () => {
  const now = T0 + 40 * MIN;
  const p = projectSchedule(all, now, 30);
  assert.equal(p.get(s4.id).start, now + 2 * MIN, 'chờ Huy');
  assert.equal(p.get(s4.id).delay, 12);
  assert.equal(p.get(s4After.id).start, p.get(s4.id).end);
  assert.equal(p.get(afterBreak.id).delay, 0, 'sân 2: 08:42 + 15′ + 15′ vẫn trước 09:15');
});

test('trận xong sớm không kéo trận sau lên sớm hơn kế hoạch', () => {
  const p = projectSchedule([{ ...live, status: 'finished' }, next2], T0 + 5 * MIN, 30);
  assert.equal(p.get(next2.id).start, T0 + 15 * MIN);
  assert.equal(p.has(live.id), false, 'trận đã xong không tính');
});

test('trận chưa có giờ / sân không được dự kiến; thời lượng mặc định theo giải', () => {
  const loose = match(null, 0, ['X'], ['Y'], { scheduledAt: null });
  const noMinutes = match(1, 0, ['A'], ['B'], { slotMinutes: null });
  const p = projectSchedule([loose, noMinutes], T0, 30);
  assert.equal(p.has(loose.id), false);
  assert.equal(p.get(noMinutes.id).end, T0 + 30 * MIN);
});

test('since định dạng gọn phút / giờ / ngày', () => {
  assert.equal(since(null, T0), '');
  assert.equal(since('invalid', T0), '');
  assert.equal(since(iso(10), T0), '0′');
  assert.equal(since(iso(0), T0 + 45 * MIN), '45′');
  assert.equal(since(iso(0), T0 + 120 * MIN), '2g');
  assert.equal(since(iso(0), T0 + 135 * MIN), '2g15′');
  assert.equal(since(iso(0), T0 + 9826 * MIN), '6 ngày');
});
