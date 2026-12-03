'use strict';
/** Quy tắc "người chấm hiệu lực" dùng chung (SQL + JS) phải cho cùng kết quả. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { effectiveRef, effectiveRefSql } = require('../src/services/shared');

test('effectiveRef: chưa có trọng tài → null; gán riêng thắng trọng tài sân; không gán → trọng tài sân', () => {
  assert.equal(effectiveRef(true, 'u1', 'c1'), null);
  assert.equal(effectiveRef(false, 'u1', 'c1'), 'u1');
  assert.equal(effectiveRef(false, null, 'c1'), 'c1');
  assert.equal(effectiveRef(false, null, undefined), null);
});

test('effectiveRefSql dựng đúng bí danh', () => {
  assert.equal(effectiveRefSql('m', 'cr.user_id'), 'CASE WHEN m.no_referee THEN NULL ELSE COALESCE(m.referee_user_id, cr.user_id) END');
});
