'use strict';
/**
 * Nhánh loại trực tiếp (single elimination) từ kết quả vòng bảng — thuần logic.
 */

/**
 * Thứ tự vị trí hạt giống chuẩn cho nhánh kích thước `size` (luỹ thừa 2):
 * size 8 → [1,8,4,5,2,7,3,6]. Hạt giống 1 và 2 chỉ gặp nhau ở chung kết.
 * @param {number} size
 * @returns {number[]}
 */
function seedOrder(size) {
  if (size < 1 || (size & (size - 1)) !== 0) throw new RangeError('size phải là luỹ thừa của 2');
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/**
 * Xếp danh sách hạt giống từ vòng bảng: nhất các bảng trước, rồi nhì (đặt vào nửa nhánh đối diện
 * với đội nhất cùng bảng theo `seedOrder` và tránh gặp lại ngay vòng 1), rồi ba...
 * @param {string[][]} groupRankings  mỗi phần tử: danh sách entryId đã xếp hạng của 1 bảng
 * @param {number} advancePerGroup
 * @returns {string[]}  entryId theo thứ tự hạt giống 1..N
 */
function seedsFromGroups(groupRankings, advancePerGroup) {
  const g = groupRankings.length;
  /** @type {{ grpIdx: number, entry: string }[][]} */
  const tiers = [];
  let total = 0;
  for (let place = 0; place < advancePerGroup; place += 1) {
    const shift = place % 2 === 1 ? Math.floor(g / 2) : 0;
    /** @type {{ grpIdx: number, entry: string }[]} */
    const raw = [];
    for (let k = 0; k < g; k += 1) {
      const grpIdx = (k + shift) % g;
      const entry = groupRankings[grpIdx][place];
      if (entry !== undefined) raw.push({ grpIdx, entry });
    }
    tiers.push(place % 2 === 1 ? raw.reverse() : raw);
    total += raw.length;
  }
  if (total < 2) return tiers.flat().map((x) => x.entry);
  let size = 1;
  while (size < total) size *= 2;
  const order = seedOrder(size);
  const slotPos = new Map(order.map((s, idx) => [s, idx]));
  const halfOf = (/** @type {number} */ seed) => (/** @type {number} */ (slotPos.get(seed)) < size / 2 ? 0 : 1);
  const oppOf = (/** @type {number} */ seed) => order[/** @type {number} */ (slotPos.get(seed)) ^ 1];
  const groupHalves = Array.from({ length: g }, () => [0, 0]);
  /** @type {Map<number, number>} */
  const seedGroup = new Map();
  /** @type {string[]} */
  const seeds = [];
  let seedNum = 1;
  for (const tier of tiers) {
    const remaining = [...tier];
    for (let i = 0; i < tier.length; i += 1) {
      const s = seedNum + i;
      const h = halfOf(s);
      const oppGrp = seedGroup.get(oppOf(s));
      let bestIdx = 0;
      let bestScore = Infinity;
      for (let j = 0; j < remaining.length; j += 1) {
        const cand = remaining[j];
        const score = (oppGrp === cand.grpIdx ? 100 : 0) + groupHalves[cand.grpIdx][h] * 10;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }
      const [picked] = remaining.splice(bestIdx, 1);
      groupHalves[picked.grpIdx][h] += 1;
      seedGroup.set(s, picked.grpIdx);
      seeds.push(picked.entry);
    }
    seedNum += tier.length;
  }
  return seeds;
}

/**
 * @typedef {Object} BracketMatch
 * @property {number} round        1 = vòng đầu
 * @property {number} position     0-based trong vòng
 * @property {string|null} a
 * @property {string|null} b
 * @property {boolean} bye         một bên trống → bên kia tự đi tiếp
 * @property {{ round: number, position: number, slot: 'a'|'b' }|null} next
 */

/**
 * Sinh toàn bộ cây nhánh. Đội thiếu (khi N không phải luỹ thừa 2) thành "bye" cho seed cao.
 * @param {string[]} seeds  entryId theo thứ tự hạt giống
 * @returns {BracketMatch[]}
 */
function buildBracket(seeds) {
  if (seeds.length < 2) throw new RangeError('Cần ít nhất 2 đội vào vòng loại trực tiếp');
  let size = 1;
  while (size < seeds.length) size *= 2;
  const order = seedOrder(size);
  const rounds = Math.log2(size);
  /** @type {BracketMatch[]} */
  const out = [];
  for (let r = 1; r <= rounds; r += 1) {
    const count = size / 2 ** r;
    for (let p = 0; p < count; p += 1) {
      const next = r < rounds ? { round: r + 1, position: Math.floor(p / 2), slot: /** @type {'a'|'b'} */ (p % 2 === 0 ? 'a' : 'b') } : null;
      if (r === 1) {
        const a = seeds[order[2 * p] - 1] ?? null;
        const b = seeds[order[2 * p + 1] - 1] ?? null;
        out.push({ round: r, position: p, a, b, bye: a === null || b === null, next });
      } else {
        out.push({ round: r, position: p, a: null, b: null, bye: false, next });
      }
    }
  }
  return out;
}

/**
 * Tên vòng hiển thị.
 * @param {number} round @param {number} totalRounds @returns {string}
 */
/**
 * Nhánh THỦ CÔNG: BTC nhập các cặp vòng đầu theo đúng thứ tự trên nhánh (cặp 1 và 2 → trận 1 vòng sau…).
 * `null` = ô miễn đấu, đội còn lại đi thẳng. Cùng dạng kết quả với buildBracket.
 * @param {[string|null, string|null][]} pairs số cặp là luỹ thừa của 2 (1 = chỉ có chung kết)
 */
function bracketFromPairs(pairs) {
  const size = pairs.length;
  if (size < 1 || (size & (size - 1)) !== 0) throw new RangeError('Số trận vòng đầu phải là 1, 2, 4, 8, 16 hoặc 32 (luỹ thừa của 2)');
  const seen = new Set();
  pairs.forEach(([a, b], i) => {
    if (a === null && b === null) throw new RangeError(`Trận ${i + 1} chưa có đội nào`);
    for (const id of [a, b]) {
      if (id === null) continue;
      if (seen.has(id)) throw new RangeError(`Một đội được xếp 2 lần (trận ${i + 1})`);
      seen.add(id);
    }
  });
  if (seen.size < 2) throw new RangeError('Cần ít nhất 2 đội vào vòng loại trực tiếp');
  const rounds = Math.log2(size) + 1;
  const out = [];
  for (let r = 1; r <= rounds; r += 1) {
    const count = size / 2 ** (r - 1);
    for (let p = 0; p < count; p += 1) {
      const next = r < rounds ? { round: r + 1, position: Math.floor(p / 2), slot: /** @type {'a'|'b'} */ (p % 2 === 0 ? 'a' : 'b') } : null;
      if (r === 1) {
        const [a, b] = pairs[p];
        out.push({ round: r, position: p, a, b, bye: a === null || b === null, next });
      } else {
        out.push({ round: r, position: p, a: null, b: null, bye: false, next });
      }
    }
  }
  return out;
}

/**
 * Tên vòng hiển thị. Vòng đầu có ô miễn đấu (số đội không phải luỹ thừa 2, vd 5 đội vào bán kết)
 * thực chất là **trận phụ** chọn đội vào vòng sau → gọi "Trận phụ" thay vì "Tứ kết".
 * @param {number} round @param {number} totalRounds @param {boolean} [playIn] vòng 1 có trận miễn đấu
 * @returns {string}
 */
function roundLabel(round, totalRounds, playIn = false) {
  if (playIn && round === 1 && totalRounds > 1) return 'Trận phụ';
  const left = totalRounds - round;
  if (left === 0) return 'Chung kết';
  if (left === 1) return 'Bán kết';
  if (left === 2) return 'Tứ kết';
  return `Vòng 1/${2 ** left}`;
}

/** So sánh đội ứng viên suất vớt (wildcard) qua các bảng khác nhau theo tỉ lệ trận thắng / game / điểm (nhân chéo số nguyên). */
function compareWildcard(x, y) {
  const rx = x.row;
  const ry = y.row;
  const playedDiff = (ry.played > 0 ? 1 : 0) - (rx.played > 0 ? 1 : 0);
  if (playedDiff) return playedDiff;
  const rankDiff = (rx.rank ?? 999) - (ry.rank ?? 999);
  if (rankDiff) return rankDiff;
  const px = rx.played || 1;
  const py = ry.played || 1;
  const winDiff = ry.won * px - rx.won * py;
  if (winDiff) return winDiff;
  const gx = (rx.gamesFor ?? 0) - (rx.gamesAgainst ?? 0);
  const gy = (ry.gamesFor ?? 0) - (ry.gamesAgainst ?? 0);
  const gameDiff = gy * px - gx * py;
  if (gameDiff) return gameDiff;
  const pointDiff = (ry.pointDiff ?? 0) * px - (rx.pointDiff ?? 0) * py;
  if (pointDiff) return pointDiff;
  const pfDiff = (ry.pointsFor ?? 0) * px - (rx.pointsFor ?? 0) * py;
  if (pfDiff) return pfDiff;
  return rx.entryId < ry.entryId ? -1 : rx.entryId > ry.entryId ? 1 : 0;
}

/**
 * Chọn hạt giống vào nhánh loại trực tiếp từ BXH các bảng.
 * Khi bật Tranh hạng Ba–Tư ở giải nhiều bảng nhưng số đội vào thẳng < 4 (vd 3 bảng · 1 đội/bảng đi tiếp),
 * tự lấy thêm đội xếp kế tiếp thành tích tốt nhất (đội nhì bảng tốt nhất) cho đủ 4 đội đánh 2 trận bán kết,
 * đồng thời xếp tránh hai đội cùng bảng gặp nhau ngay ở bán kết nếu có thể.
 * @param {{ standings: Array<{ entryId: string, rank: number|null, played: number, won: number, gamesFor?: number, gamesAgainst?: number, pointsFor?: number, pointDiff?: number, disqualified?: boolean }> }[]} groups
 * @param {{ advancePerGroup: number, thirdPlace?: boolean }} opts
 * @returns {string[]}
 */
function selectGroupSeeds(groups, { advancePerGroup, thirdPlace = false }) {
  const rankings = groups.map((g) => g.standings.filter((r) => !r.disqualified).map((r) => r.entryId));
  const base = seedsFromGroups(rankings, advancePerGroup);
  if (!thirdPlace || groups.length <= 1 || base.length >= 4) return base;

  const picked = new Set(base);
  const candidates = groups.flatMap((g, grpIdx) => g.standings
    .filter((r) => !r.disqualified && !picked.has(r.entryId))
    .map((row) => ({ grpIdx, row }))).sort(compareWildcard);

  const extras = candidates.slice(0, 4 - base.length);
  if (base.length + extras.length < 4) return [...base, ...extras.map((x) => x.row.entryId)];

  // seedOrder(4) = [1, 4, 2, 3]: BK1 = seeds[0] vs seeds[3], BK2 = seeds[1] vs seeds[2].
  const grpOf = new Map();
  groups.forEach((g, idx) => g.standings.forEach((r) => grpOf.set(r.entryId, idx)));
  const out = [...base, ...extras.map((x) => x.row.entryId)];
  if (base.length === 3 && grpOf.get(out[0]) === grpOf.get(out[3])) {
    [out[0], out[1]] = [out[1], out[0]];
  } else if (base.length === 2 && grpOf.get(out[0]) === grpOf.get(out[3])) {
    [out[2], out[3]] = [out[3], out[2]];
  }
  return out;
}

module.exports = { seedOrder, seedsFromGroups, selectGroupSeeds, buildBracket, bracketFromPairs, roundLabel };
