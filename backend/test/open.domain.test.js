'use strict';
/** Test thuần cho giải mở rộng: bốc thăm ngẫu nhiên tách CLB. */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomDraw, partitionKey, clubKey } = require('../src/domain/draw');

/** RNG có hạt giống (mulberry32) để test lặp lại được. */
function seeded(seed) {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

const mk = (n, clubOf = () => '') => Array.from({ length: n }, (_, i) => ({ id: `e${String(i).padStart(2, '0')}`, club: clubOf(i) }));

describe('randomDraw', () => {
  test('mọi đội vào đúng 1 bảng, kích thước lệch tối đa 1', () => {
    const r = randomDraw(mk(11), 3, { rng: seeded(1) });
    const all = r.groups.flatMap((g) => g.entryIds).sort();
    assert.deepEqual(all, mk(11).map((e) => e.id).sort());
    const sizes = r.groups.map((g) => g.entryIds.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    assert.deepEqual(r.groups.map((g) => g.name), ['A', 'B', 'C']);
  });

  test('bốc thăm phụ là hoán vị 1..n', () => {
    const r = randomDraw(mk(8), 2, { rng: seeded(2) });
    assert.deepEqual([...r.lots.values()].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('ngẫu nhiên: các lần bốc cho nhiều kết quả khác nhau', () => {
    const keys = new Set();
    for (let s = 0; s < 30; s += 1) keys.add(partitionKey(randomDraw(mk(8), 2, { rng: seeded(100 + s) }).groups.map((g) => g.entryIds)));
    assert.ok(keys.size > 10, `chỉ có ${keys.size} cách chia khác nhau`);
  });

  test('bốc lại luôn khác lần trước khi tồn tại cách chia khác', () => {
    const entries = mk(4);
    const first = randomDraw(entries, 2, { rng: seeded(7) });
    const avoid = partitionKey(first.groups.map((g) => g.entryIds));
    for (let s = 0; s < 20; s += 1) {
      const again = randomDraw(entries, 2, { rng: seeded(s), avoid });
      assert.notEqual(partitionKey(again.groups.map((g) => g.entryIds)), avoid);
      assert.equal(again.sameAsBefore, false);
    }
  });

  test('chỉ có 1 cách chia (1 bảng) → trả về kèm sameAsBefore', () => {
    const entries = mk(3);
    const avoid = partitionKey([entries.map((e) => e.id)]);
    assert.equal(randomDraw(entries, 1, { rng: seeded(3), avoid }).sameAsBefore, true);
  });

  test('tách CLB: 4 đội cùng CLB / 4 bảng → mỗi bảng 1 đội', () => {
    for (let s = 0; s < 20; s += 1) {
      const r = randomDraw(mk(12, (i) => (i < 4 ? 'Smash Team' : i < 8 ? `CLB ${i}` : '')), 4, { rng: seeded(s) });
      for (const g of r.groups) {
        const smash = g.entryIds.filter((id) => Number(id.slice(1)) < 4).length;
        assert.equal(smash, 1);
      }
    }
  });

  test('CLB đông hơn số bảng → chia đều (chênh tối đa 1)', () => {
    const r = randomDraw(mk(9, (i) => (i < 5 ? ' smash  TEAM ' : '')), 2, { rng: seeded(9) });
    const counts = r.groups.map((g) => g.entryIds.filter((id) => Number(id.slice(1)) < 5).length).sort();
    assert.deepEqual(counts, [2, 3]);
  });

  test('clubKey chuẩn hoá hoa thường & khoảng trắng', () => {
    assert.equal(clubKey('  Smash   Team '), clubKey('smash team'));
    assert.equal(clubKey(null), '');
  });

  test('thiếu đội → RangeError', () => {
    assert.throws(() => randomDraw(mk(3), 2), RangeError);
  });
});
