'use strict';
/**
 * Route categories: Nội dung thi đấu và đội: sửa, luật điểm theo vòng, thêm / sửa / truất quyền đội, bốc thăm, loại trực tiếp; đọc bảng / nhánh.
 * Gắn thẳng vào router `/api` của app.js (cùng thứ tự, cùng middleware) — chỉ tách file, không đổi hành vi.
 */
const svc = require('../services/tournamentService');
const categorySvc = require('../services/categoryService');
const entrySvc = require('../services/entryService');
const matchSvc = require('../services/matchService');
const auth = require('../auth');
const { schemas } = require('../schemas');

/**
 * @param {import('express').Router} api @param {import('./context').RouteContext} ctx
 */
module.exports = function registerCategoriesRoutes(api, { pool, id, me, touchCategory, touchEntry }) {
  // ── Nội dung ──
  const readCategory = async (req, load) => {
    const cid = id(req.params.id);
    const [, out] = await Promise.all([svc.assertCategoryVisible(pool, cid, me(req)), load(cid)]);
    return out;
  };
  api.patch('/categories/:id', auth.requireAuth, async (req, res) => {
    await touchCategory(res, id(req.params.id));
    res.json(await categorySvc.updateCategory(pool, me(req), id(req.params.id), schemas.updateCategory.parse(req.body)));
  });
  api.put('/categories/:id/round-rules', auth.requireAuth, async (req, res) => {
    const { rules } = schemas.roundRules.parse(req.body);
    await touchCategory(res, id(req.params.id));
    res.json(await categorySvc.setRoundRules(pool, me(req), id(req.params.id), rules));
  });
  api.patch('/categories/:id/groups/:groupId', auth.requireAuth, async (req, res) => {
    const { name } = schemas.renameGroup.parse(req.body);
    await touchCategory(res, id(req.params.id));
    res.json(await categorySvc.renameGroup(pool, me(req), id(req.params.id), id(req.params.groupId), name));
  });
  api.delete('/categories/:id', auth.requireAuth, async (req, res) => {
    await touchCategory(res, id(req.params.id)); // lấy giải TRƯỚC khi xoá
    await categorySvc.deleteCategory(pool, me(req), id(req.params.id));
    res.status(204).end();
  });
  api.get('/categories/:id/entries', async (req, res) => res.json(await readCategory(req, (cid) => svc.listEntries(pool, cid))));
  api.get('/categories/:id/standings', async (req, res) => res.json(await readCategory(req, (cid) => svc.groupStandings(pool, cid))));
  api.get('/categories/:id/bracket', async (req, res) => res.json(await readCategory(req, (cid) => matchSvc.getBracket(pool, cid))));
  api.post('/categories/:id/entries', auth.requireAuth, async (req, res) => {
    const { entries } = schemas.addEntries.parse(req.body);
    await touchCategory(res, id(req.params.id));
    res.status(201).json(await entrySvc.addEntries(pool, me(req), id(req.params.id), entries));
  });
  api.patch('/entries/:id', auth.requireAuth, async (req, res) => {
    await touchEntry(res, id(req.params.id));
    res.json(await entrySvc.updateEntry(pool, me(req), id(req.params.id), schemas.updateEntry.parse(req.body)));
  });
  api.post('/entries/:id/disqualify', auth.requireAuth, async (req, res) => {
    await touchEntry(res, id(req.params.id));
    res.json(await entrySvc.disqualifyEntry(pool, me(req), id(req.params.id), schemas.disqualify.parse(req.body).reason));
  });
  api.post('/entries/:id/reinstate', auth.requireAuth, async (req, res) => {
    await touchEntry(res, id(req.params.id));
    res.json(await entrySvc.reinstateEntry(pool, me(req), id(req.params.id)));
  });
  api.post('/categories/:id/swap', auth.requireAuth, async (req, res) => {
    const { entryA, entryB } = schemas.swap.parse(req.body);
    await touchCategory(res, id(req.params.id));
    res.json(await entrySvc.swapEntries(pool, me(req), id(req.params.id), entryA, entryB));
  });
  api.delete('/entries/:id', auth.requireAuth, async (req, res) => {
    await touchEntry(res, id(req.params.id)); // lấy giải TRƯỚC khi xoá
    await entrySvc.removeEntry(pool, me(req), id(req.params.id));
    res.status(204).end();
  });
  api.post('/categories/:id/draw', auth.requireAuth, async (req, res) => {
    const { groups } = schemas.draw.parse(req.body ?? {});
    await touchCategory(res, id(req.params.id));
    res.json(await svc.drawGroups(pool, me(req), id(req.params.id), groups ? { manual: groups } : {}));
  });
  api.post('/categories/:id/knockout', auth.requireAuth, async (req, res) => {
    await touchCategory(res, id(req.params.id));
    const { pairs } = schemas.knockout.parse(req.body ?? {});
    res.json(await svc.generateKnockout(pool, me(req), id(req.params.id), pairs ? { pairs } : {}));
  });
};
