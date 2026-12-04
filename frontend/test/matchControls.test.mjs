/** Kiểm tra cổng hai nút bằng bộ biên dịch TypeScript đã có, không thêm thư viện chạy test. */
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
const { matchControls, completeScore, canViewerScoreMatch } = load('../app/lib/matchControls.ts');
const rules = { pointsToWin: 21, maxPoints: 30, gamesToWin: 2 };
const match = { status: 'pending', tournamentStatus: 'published', a: { id: 'a' }, b: { id: 'b' }, court: 1, rules };
const win = [[21, 10], [21, 15]];
const controls = (patch = {}, games = [], pending = 0, busy = false, sync = 'saved') => matchControls({ ...match, ...patch }, games, pending, busy, sync);

test('trận đang chờ mở chọn giao/ghi điểm trực tiếp, không có cổng bắt đầu riêng', () => {
  assert.equal(controls().ready, true);
  assert.equal(controls().canScore, true);
  assert.equal(controls().canFinish, false);
  assert.equal('canStart' in controls(), false);
});
test('ghi điểm không yêu cầu gán sân; thiếu đội vẫn khoá thao tác', () => {
  assert.equal(controls({ court: null }).canScore, true);
  assert.equal(controls({ b: null }).canScore, false);
});
test('trận đang đánh mở ghi điểm; đủ điểm thì chỉ mở hoàn thành', () => {
  assert.equal(controls({ status: 'live' }).canScore, true);
  assert.equal(controls({ status: 'live' }, win).canScore, false);
  assert.equal(controls({ status: 'live' }, win).canFinish, true);
});
test('điểm chưa gửi, đang gửi, mất mạng hoặc lỗi thì khoá hoàn thành', () => {
  assert.equal(controls({ status: 'live' }, win, 1).canFinish, false);
  for (const sync of ['saving', 'offline', 'error']) assert.equal(controls({ status: 'live' }, win, 0, false, sync).canFinish, false);
});
test('đang gửi xác nhận thì không cho bấm lặp hoặc cộng điểm', () => {
  assert.equal(controls({}, [], 0, true).canScore, false);
  assert.equal(controls({ status: 'live' }, [], 0, true).canScore, false);
  assert.equal(controls({ status: 'live' }, win, 0, true).canFinish, false);
});
test('đã huỷ, đã xong hoặc giải đóng thì mọi thao tác bị khoá', () => {
  for (const status of ['finished', 'walkover', 'bye', 'cancelled']) {
    const result = controls({ status }, win);
    assert.equal(result.ready || result.canScore || result.canFinish, false);
  }
  const result = controls({ status: 'live', tournamentStatus: 'completed' }, win);
  assert.equal(result.ready || result.canScore || result.canFinish, false);
});
test('chỉ công nhận tỉ số hợp lệ, đủ game thắng, không có game dư', () => {
  assert.equal(completeScore(win, rules), true);
  for (const games of [[], [[21, 10]], [[25, 10], [21, 0]], [[21, 0], [21, 0], [0, 0]], [[21, 0], [0, 21], [5, 0]]]) {
    assert.equal(completeScore(games, rules), false);
  }
  assert.equal(completeScore([[11, 5]], { pointsToWin: 11, maxPoints: 15, gamesToWin: 1 }), true);
});

test('chỉ trọng tài được BTC chọn (hoặc phụ trách sân) mới có quyền chọn/chấm trận', () => {
  const refA = { id: 'r1', username: 'tt1', full_name: 'Trọng tài 1', role: 'user' };
  const refB = { id: 'r2', username: 'tt2', full_name: 'Trọng tài 2', role: 'user' };
  const admin = { id: 'a1', username: 'admin', full_name: 'Admin', role: 'admin' };
  const refTours = [{ id: 't1', slug: 's', name: 'S', venue: '', starts_at: '', status: 'ongoing', my_role: 'referee', is_referee: true }];
  const orgTours = [{ id: 't1', slug: 's', name: 'S', venue: '', starts_at: '', status: 'ongoing', my_role: 'organizer', is_referee: false }];

  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: 1, referee: null, courtReferee: null }, refA, refTours).code, 'UNASSIGNED');
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: 1, referee: { id: 'r2', name: 'TT 2' }, courtReferee: null }, refA, refTours).code, 'OTHER_REFEREE');
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: 1, referee: { id: 'r1', name: 'TT 1' }, courtReferee: { id: 'r2', name: 'TT 2' } }, refB, refTours).code, 'OTHER_REFEREE');
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: 1, referee: { id: 'r1', name: 'TT 1' }, courtReferee: { id: 'r2', name: 'TT 2' } }, refA, refTours).allowed, true);
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: 1, referee: null, courtReferee: { id: 'r2', name: 'TT 2' } }, refB, refTours).allowed, true);
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: 1, referee: null, courtReferee: { id: 'r2', name: 'TT 2' }, noReferee: true }, refB, refTours).code, 'UNASSIGNED');
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: null, referee: null, courtReferee: null }, refA, orgTours).allowed, true);
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: null, referee: null, courtReferee: null }, admin, refTours).allowed, true);
  assert.equal(canViewerScoreMatch({ tournamentId: 't1', court: null, referee: { id: 'r1', name: 'TT 1' }, courtReferee: null }, null, refTours).code, 'UNAUTHENTICATED');
});

test('trọng tài chỉ điều khiển trận sau khi BTC gọi vào sân; BTC / quản trị không bị chặn', () => {
  const refA = { id: 'r1', username: 'tt1', full_name: 'Trọng tài 1', role: 'user' };
  const admin = { id: 'a1', username: 'admin', full_name: 'Admin', role: 'admin' };
  const refTours = [{ id: 't1', slug: 's', name: 'S', venue: '', starts_at: '', status: 'ongoing', my_role: 'referee', is_referee: true }];
  const orgTours = [{ id: 't1', slug: 's', name: 'S', venue: '', starts_at: '', status: 'ongoing', my_role: 'organizer', is_referee: false }];
  const mine = { tournamentId: 't1', court: 1, referee: { id: 'r1', name: 'TT 1' }, courtReferee: null };

  for (const status of ['pending', 'scheduled']) {
    const r = canViewerScoreMatch({ ...mine, status, calledAt: null }, refA, refTours);
    assert.equal(r.allowed, false);
    assert.equal(r.code, 'NOT_CALLED');
  }
  assert.equal(canViewerScoreMatch({ ...mine, status: 'scheduled', calledAt: '2026-12-04T13:15:00Z' }, refA, refTours).allowed, true);
  assert.equal(canViewerScoreMatch({ ...mine, status: 'live', calledAt: '2026-12-04T13:15:00Z' }, refA, refTours).allowed, true);
  // Trận của trọng tài khác: báo lỗi phân công trước, không phải "chờ gọi".
  assert.equal(canViewerScoreMatch({ ...mine, referee: { id: 'r2', name: 'TT 2' }, status: 'pending', calledAt: null }, refA, refTours).code, 'OTHER_REFEREE');
  assert.equal(canViewerScoreMatch({ ...mine, status: 'pending', calledAt: null }, refA, orgTours).allowed, true);
  assert.equal(canViewerScoreMatch({ ...mine, status: 'pending', calledAt: null }, admin, refTours).allowed, true);
});
