'use strict';
/**
 * Route matches: Trận: xem, bắt đầu, nhập điểm, biên bản, mở lại, phân công trọng tài; điều phối sân; hàng đợi trọng tài; tìm tài khoản.
 * Gắn thẳng vào router `/api` của app.js (cùng thứ tự, cùng middleware) — chỉ tách file, không đổi hành vi.
 */
const svc = require('../services/tournamentService');
const matchSvc = require('../services/matchService');
const courts = require('../services/courtService');
const slots = require('../services/slotService');
const rallies = require('../services/rallyService');
const auth = require('../auth');
const { schemas } = require('../schemas');
const { log } = require('../log');

/**
 * @param {import('express').Router} api @param {import('./context').RouteContext} ctx
 */
module.exports = function registerMatchesRoutes(api, { pool, id, me, touch }) {
  // ── Trận & trọng tài ──
  api.get('/matches/:id', async (req, res) => {
    const mid = id(req.params.id);
    const { rallies: withLog } = schemas.matchView.parse(req.query);
    const [m, logRows] = await Promise.all([
      matchSvc.getMatch(pool, mid),
      withLog === '0' ? Promise.resolve(null) : rallies.listRallies(pool, mid),
    ]);
    await svc.assertVisible(pool, m.tournamentId, me(req));
    res.json(logRows === null ? m : { ...m, rallies: logRows });
  });
  // ── Biên bản diễn biến điểm ──
  /** @param {boolean} [onlyThisMatch] true = chỉ tỉ số / biên bản trận này đổi (mỗi điểm); false = thay đổi cấu trúc */
  const withRallies = async (res, mid, onlyThisMatch = true) => {
    const [m, logRows] = await Promise.all([matchSvc.getMatch(pool, mid), rallies.listRallies(pool, mid)]);
    touch(res, m.tournamentId, onlyThisMatch ? mid : undefined);
    res.json({ ...m, rallies: logRows });
  };
  api.post('/matches/:id/start', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    const started = await matchSvc.startMatch(pool, me(req), mid, schemas.startMatch.parse(req.body));
    // Chỉ trận này đổi — trừ trận ĐẦU TIÊN của giải (giải chuyển sang "đang diễn ra") → tải lại toàn bộ.
    await withRallies(res, mid, !started.tournament_started);
  });
  // Mỗi điểm: service trả sẵn trận + biên bản đã cập nhật (đọc trong cùng giao dịch) → không đọc lại DB.
  /** @param {{ tournament_started: boolean, score_only: boolean, view: any }} out */
  const sendRallyView = (res, mid, out) => {
    touch(res, out.view.tournamentId, out.tournament_started ? undefined : mid, undefined, out.score_only);
    res.json(out.view);
  };
  api.post('/matches/:id/rallies', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    sendRallyView(res, mid, await rallies.addRally(pool, me(req), mid, schemas.rally.parse(req.body)));
  });
  api.delete('/matches/:id/rallies/last', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    sendRallyView(res, mid, await rallies.undoRally(pool, me(req), mid, schemas.rallyUndo.parse(req.query).expectedSeq));
  });
  api.put('/matches/:id/score', auth.requireAuth, async (req, res) => {
    const body = schemas.score.parse(req.body);
    const mid = id(req.params.id);
    const out = await matchSvc.recordScore(pool, me(req), mid, body);
    log('info', 'score_recorded', { request_id: req.id, match_id: mid, action: body.action, user_id: me(req).id });
    const m = await matchSvc.getMatch(pool, mid);
    // Lưu tạm: chỉ trận này. Xác nhận / bỏ cuộc: trận này + các trận được đưa đội thắng vào, và bảng xếp hạng / nhánh
    // của nội dung → màn hình tải riêng các phần đó thay vì cả lịch. Giải vừa chuyển "đang diễn ra" → toàn bộ.
    if (out.tournament_started) touch(res, m.tournamentId);
    else if (body.action === 'save') touch(res, m.tournamentId, mid, undefined, out.score_only);
    else touch(res, m.tournamentId, out.changed_match_ids, m.category.id);
    res.json(m);
  });
  api.post('/matches/:id/reopen', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    await matchSvc.reopenMatch(pool, me(req), mid, schemas.reopenMatch.parse(req.body ?? {}));
    const m = await matchSvc.getMatch(pool, mid);
    touch(res, m.tournamentId);
    res.json(m);
  });
  api.put('/matches/:id/result', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    const { tournament_id } = await matchSvc.correctResult(pool, me(req), mid, schemas.correctResult.parse(req.body));
    touch(res, tournament_id);
    res.json(await matchSvc.getMatch(pool, mid));
  });
  // Trọng tài / BTC báo VĐV đã được gọi mà chưa vào sân → bảng điều phối sân của BTC nhận ngay qua kênh trực tiếp.
  api.post('/matches/:id/no-show', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    const out = await matchSvc.reportNoShow(pool, me(req), mid, schemas.noShow.parse(req.body));
    touch(res, out.tournamentId, mid);
    res.json(await matchSvc.getMatch(pool, mid));
  });
  api.put('/matches/:id/referee', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    const body = schemas.referee.parse(req.body);
    await matchSvc.assignReferee(pool, me(req), mid, body.refereeUserId, { none: body.none === true, force: body.force === true });
    const m = await matchSvc.getMatch(pool, mid);
    touch(res, m.tournamentId, mid);
    res.json(m);
  });
  // ── Điều phối sân ──
  api.get('/tournaments/:id/courts', auth.requireAuth, async (req, res) => {
    res.json(await courts.courtBoard(pool, me(req), id(req.params.id)));
  });
  api.put('/tournaments/:id/courts/:court/referee', auth.requireAuth, async (req, res) => {
    const court = schemas.courtParam.parse(req.params.court);
    touch(res, req.params.id);
    const body = schemas.courtReferee.parse(req.body);
    res.json(await courts.setCourtReferee(pool, me(req), id(req.params.id), court, body.refereeUserId, body.move));
  });
  api.post('/matches/:id/call', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    await courts.callMatch(pool, me(req), mid, schemas.callMatch.parse(req.body));
    const m = await matchSvc.getMatch(pool, mid);
    touch(res, m.tournamentId, mid); // chỉ trận này đổi sân / trạng thái gọi
    res.json(m);
  });
  api.post('/matches/:id/uncall', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    await courts.uncallMatch(pool, me(req), mid);
    const m = await matchSvc.getMatch(pool, mid);
    touch(res, m.tournamentId, mid); // chỉ trận này đổi sân / trạng thái gọi
    res.json(m);
  });
  api.patch('/matches/:id', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    await courts.moveMatch(pool, me(req), mid, schemas.moveMatch.parse(req.body));
    const m = await matchSvc.getMatch(pool, mid);
    touch(res, m.tournamentId, mid); // chỉ trận này đổi giờ / sân
    res.json(m);
  });
  // ── Lưới lịch sân (BTC tự xếp từng trận vào ô khung giờ × sân) ──
  api.get('/tournaments/:id/slots', async (req, res) => {
    const tid = id(req.params.id);
    const [, out] = await Promise.all([svc.assertVisible(pool, tid, me(req)), slots.listSlots(pool, tid)]);
    res.json(out);
  });
  api.post('/tournaments/:id/slots', auth.requireAuth, async (req, res) => {
    const tid = id(req.params.id);
    const out = await slots.createSlots(pool, me(req), tid, schemas.createSlots.parse(req.body));
    touch(res, tid);
    res.status(201).json(out);
  });
  api.patch('/slots/:id', auth.requireAuth, async (req, res) => {
    const out = await slots.updateSlot(pool, me(req), id(req.params.id), schemas.updateSlot.parse(req.body));
    touch(res, out.tournamentId); // giờ các trận trong khung dời theo
    res.json(out.slots);
  });
  api.delete('/slots/:id', auth.requireAuth, async (req, res) => {
    const out = await slots.deleteSlot(pool, me(req), id(req.params.id));
    touch(res, out.tournamentId);
    res.json(out.slots);
  });
  api.post('/tournaments/:id/matches/bulk', auth.requireAuth, async (req, res) => {
    const out = await slots.bulkMatches(pool, me(req), id(req.params.id), schemas.bulkMatches.parse(req.body));
    touch(res, out.tournamentId, out.matchIds);
    res.json(out);
  });
  api.put('/matches/:id/placement', auth.requireAuth, async (req, res) => {
    const mid = id(req.params.id);
    const out = await slots.placeMatch(pool, me(req), mid, schemas.placeMatch.parse(req.body));
    if (out.matchIds.length) touch(res, out.tournamentId, out.matchIds); // chỉ trận này (và trận đổi chỗ)
    res.json(await matchSvc.getMatch(pool, mid));
  });
  api.get('/referee/queue', auth.requireAuth, async (req, res) => res.json(await matchSvc.refereeQueue(pool, me(req))));
  // Người kiêm VĐV: trận mình thi đấu (nhắc trên Bàn trọng tài khi được gọi ra sân).
  api.get('/referee/my-matches', auth.requireAuth, async (req, res) => res.json(await matchSvc.myPlayerMatches(pool, me(req))));
  api.get('/users', auth.requireAuth, async (req, res) => {
    res.json(await svc.searchUsers(pool, me(req), schemas.userSearch.parse(req.query).q));
  });
};
