'use strict';
/**
 * Bảng chỉ còn 1 đội thi đấu (đội kia bị truất quyền, trận bị huỷ): không có trận nào để đánh nên
 * KHÔNG được coi là "đã xong", nhưng đội còn lại vẫn đứng đầu bảng và đi tiếp vào nhánh (thắng W.O.).
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let hasPglite = true;
try { require.resolve('@electric-sql/pglite'); } catch { hasPglite = false; }

const ORG = { id: '00000000-0000-4000-8000-0000000000d1', role: 'admin', full_name: 'BTC' };
const WIN_A = [[21, 4], [21, 5]];
const future = (days) => new Date(Date.now() + days * 86400000).toISOString();

describe('bảng chỉ còn 1 đội (PGlite)', { skip: hasPglite ? false : 'chưa cài @electric-sql/pglite' }, () => {
  const tournaments = require('../src/services/tournamentService');
  const categories = require('../src/services/categoryService');
  const entries = require('../src/services/entryService');
  const matches = require('../src/services/matchService');
  /** @type {any} */ let pool;
  let seq = 0;

  before(async () => {
    pool = require('../src/db').createPool('pglite:memory');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await pool.query('INSERT INTO users (id, full_name, role) VALUES ($1, $2, $3)', [ORG.id, ORG.full_name, ORG.role]);
  });
  after(async () => { await pool?.end(); });

  /** Bảng A = đội 0, 1; bảng B = đội 2, 3; mỗi bảng 1 đội đi tiếp. */
  async function fixture() {
    const t = await tournaments.createTournament(pool, ORG, { slug: `bang-le-${++seq}`, name: 'Bảng lẻ', startsAt: future(5), courts: 2 });
    const cat = await categories.createCategory(pool, ORG, t.id, { code: 'MS', name: 'Đơn nam', isDoubles: false, groupCount: 2, advancePerGroup: 1 });
    const list = await entries.addEntries(pool, ORG, cat.id, ['An', 'Bình', 'Cường', 'Dũng'].map((player1Name) => ({ player1Name })));
    const ids = list.map((e) => e.id);
    await tournaments.drawGroups(pool, ORG, cat.id, { manual: [{ name: 'A', entryIds: [ids[0], ids[1]] }, { name: 'B', entryIds: [ids[2], ids[3]] }] });
    return { t, cat, ids };
  }
  /** Đánh xong mọi trận còn chờ (trận của bảng 1 đội đã bị huỷ khi truất quyền). */
  const finishPending = async (tid) => {
    for (const m of await matches.listMatches(pool, tid)) {
      if (m.status !== 'pending' && m.status !== 'scheduled') continue;
      const cur = await matches.getMatch(pool, m.id);
      await matches.recordScore(pool, ORG, m.id, { action: 'finish', version: cur.version, games: WIN_A });
    }
  };
  const byName = async (catId) => Object.fromEntries((await tournaments.groupStandings(pool, catId)).map((g) => [g.name, g]));

  test('đội kia bị truất quyền → bảng không "đã xong", đội còn lại vẫn hạng 1', async () => {
    const { cat, ids } = await fixture();
    await entries.disqualifyEntry(pool, ORG, ids[1], 'Bỏ giải');
    const { A } = await byName(cat.id);
    assert.equal(A.solo, true);
    assert.equal(A.complete, false, 'không có trận nào được đánh thì không phải "đã xong"');
    const lone = A.standings.find((r) => r.entryId === ids[0]);
    assert.equal(lone.rank, 1);
    assert.equal(lone.played, 0);
  });

  test('bảng thường vẫn chặn tạo nhánh; bảng 1 đội không chặn và đội đó vào nhánh', async () => {
    const { t, cat, ids } = await fixture();
    await entries.disqualifyEntry(pool, ORG, ids[1], 'Bỏ giải');
    await assert.rejects(tournaments.generateKnockout(pool, ORG, cat.id), (err) => {
      assert.equal(err.code, 'GROUPS_NOT_FINISHED');
      assert.match(err.message, /Bảng B chưa/, 'chỉ bảng B (bảng thường) bị coi là chưa đánh xong');
      return true;
    });
    await finishPending(t.id);
    const { A, B } = await byName(cat.id);
    assert.equal(B.complete, true);
    assert.equal(B.solo, false);
    assert.equal(A.complete, false);
    const out = await tournaments.generateKnockout(pool, ORG, cat.id);
    assert.equal(out.qualifiers, 2);
    const { rounds } = await matches.getBracket(pool, cat.id);
    assert.deepEqual([rounds[0].matches[0].a.id, rounds[0].matches[0].b.id].sort(), [ids[0], ids[2]].sort());
  });
});
