'use strict';
const matchSvc = require('../../src/services/matchService');
const courts = require('../../src/services/courtService');

/**
 * Chuẩn bị trận live cho test nghiệp vụ: BTC gọi trận vào sân (trọng tài chỉ điều khiển trận đã được gọi),
 * rồi `viewer` bắt đầu trận.
 */
async function beginMatch(pool, organizer, viewer, match) {
  let fresh = await matchSvc.getMatch(pool, match.id);
  if (fresh.status === 'live') return fresh;
  if (!fresh.calledAt) {
    await courts.callMatch(pool, organizer, fresh.id, { court: fresh.court ?? 1 });
    fresh = await matchSvc.getMatch(pool, fresh.id);
  }
  await matchSvc.startMatch(pool, viewer, fresh.id, { version: fresh.version });
  return matchSvc.getMatch(pool, fresh.id);
}

module.exports = { beginMatch };
