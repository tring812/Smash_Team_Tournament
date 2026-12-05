'use strict';
/**
 * Nghiệp vụ giải đấu: quản lý giải, BTC / trọng tài, quyền xem, bốc thăm, xếp lịch, BXH & loại trực tiếp,
 * cùng các tiện ích dùng chung (withTx, roleIn, requireOrganizer, logEvent…).
 * Nội dung thi đấu → categoryService, đội → entryService, trận → matchService (require thẳng tệp đó).
 * Chỉ phụ thuộc interface `{ query(text, params) }` và `pool.connect()`
 * nên test được với Postgres thật mà không cần HTTP.
 *
 * Giải MỞ RỘNG (VĐV ngoài CLB): bốc thăm ngẫu nhiên, không dùng ELO/hạt giống.
 *
 * Quy ước quyền:
 *  - quản trị viên hệ thống (role = 'admin') → toàn quyền mọi giải
 *  - organizer của giải                → quản lý giải đó
 *  - referee của giải                  → chỉ nhập điểm (trận được phân công, hoặc trận chưa phân công)
 *  - còn lại                           → chỉ xem giải đã publish
 */

const crypto = require('node:crypto');
const { randomDraw, knockoutDraw, partitionKey, shuffle } = require('../domain/draw');
const { computeStandings } = require('../domain/standings');
const { effectiveRules } = require('../domain/roundRules');
const { selectGroupSeeds, buildBracket, bracketFromPairs } = require('../domain/bracket');
const { notFound, forbidden, conflict, unprocessable } = require('../errors');
const { STARTED_SQL, CALLED_SQL, runQueries, insertRoundRobin, entryPlayers, entryCode, loadCategory, clearStaffAssignments, occupyingSql, courtName, courtNamer } = require('./shared');

/**
 * Bốc lại / đổi bảng xoá trận rồi tạo lại → chặn nếu còn trận đã gọi vào sân (không thì "Mời ra sân" biến mất
 * khỏi sân và màn chiếu mà không báo). BTC rút trận về hàng chờ trước.
 * @param {Queryable} c @param {string} where điều kiện cố định trong code (không lấy từ người dùng) @param {unknown[]} params
 */
async function assertNoCalledMatch(c, where, params) {
  const { rows } = await c.query(`SELECT court FROM matches WHERE ${where} AND ${CALLED_SQL} ORDER BY court NULLS LAST LIMIT 1`, params);
  if (rows[0]) {
    throw conflict('MATCH_CALLED', `Có trận đã gọi vào sân${rows[0].court ? ` ${rows[0].court}` : ''} — rút trận về hàng chờ ở Điều phối sân trước`);
  }
}

/** @typedef {{ id: string, full_name: string, role: string }} Viewer */
/** @typedef {{ query: (text: string, params?: unknown[]) => Promise<{ rows: any[], rowCount: number|null }> }} Queryable */
/** @typedef {{ connect: () => Promise<Queryable & { release: () => void }> } & Queryable} Pool */

const FINAL_STATUSES = new Set(['finished', 'walkover', 'bye']);

/**
 * Chạy `fn` trong một transaction; rollback nếu ném lỗi.
 * @template T
 * @param {Pool} pool
 * @param {(c: Queryable) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withTx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Vai trò hiệu lực của viewer trong một giải.
 * @param {Queryable} db @param {string} tournamentId @param {Viewer|null} viewer
 * @returns {Promise<'admin'|'organizer'|'referee'|null>}
 */
async function roleIn(db, tournamentId, viewer) {
  if (!viewer) return null;
  const { rows } = await db.query(
    `SELECT t.deleted_at, s.role FROM tournaments t
       LEFT JOIN tournament_staff s ON s.tournament_id = t.id AND s.user_id = $2
      WHERE t.id = $1`,
    [tournamentId, viewer.id],
  );
  // Giải đã xoá (mềm): không ai thao tác được nữa — chỉ khôi phục (restoreTournament).
  if (rows[0]?.deleted_at) return null;
  if (viewer.role === 'admin') return 'admin';
  return rows[0]?.role ?? null;
}

/** @param {Queryable} db @param {string} tid @param {Viewer|null} viewer */
async function requireOrganizer(db, tid, viewer) {
  const role = await roleIn(db, tid, viewer);
  if (role !== 'admin' && role !== 'organizer') throw forbidden();
  return role;
}

/** Chuẩn hoá tên để làm khoá chống trùng lịch khi người chơi chưa liên kết tài khoản. */
function nameKey(name) {
  return `n:${String(name).normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/**
 * Ghi nhật ký thao tác BTC (append-only).
 * @param {Queryable} c @param {string} tid @param {string|null} categoryId @param {string} actorId
 * @param {string} action @param {Record<string, unknown>} details
 */
async function logEvent(c, tid, categoryId, actorId, action, details) {
  await c.query(
    `INSERT INTO tournament_events (tournament_id, category_id, actor_user_id, action, details) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [tid, categoryId, actorId, action, JSON.stringify(details)],
  );
}

/**
 * Khoá NGƯỜI CHƠI cho chống trùng lịch / gọi sân: hồ sơ VĐV (MSSV/SĐT) nếu có, rồi tài khoản, cuối cùng tên chuẩn hoá.
 * @param {string|null|undefined} aid athlete id @param {string|null|undefined} uid @param {string|null|undefined} name
 */
const participantKey = (aid, uid, name) => (aid ? `a:${aid}` : uid ? `u:${uid}` : name ? nameKey(name) : null);

/** Tên hiển thị của một đội. */
function entryLabel(e) {
  if (!e) return null;
  return e.player2_name ? `${e.player1_name} / ${e.player2_name}` : e.player1_name;
}

// ───────────────────────────── Quản lý giải ─────────────────────────────

/**
 * Tạo giải mới (chỉ quản trị viên hệ thống). Người tạo tự thành organizer.
 * @param {Pool} pool @param {Viewer} viewer
 * @param {{ slug: string, name: string, venue?: string, startsAt: string, courts?: number, slotMinutes?: number, maxCategoriesPerAthlete?: number|null }} input
 */
async function createTournament(pool, viewer, input) {
  if (viewer?.role !== 'admin') throw forbidden('Chỉ quản trị viên được tạo giải');
  return withTx(pool, async (c) => {
    try {
      const { rows } = await c.query(
        `INSERT INTO tournaments (slug, name, venue, starts_at, courts, slot_minutes, max_categories_per_athlete, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [input.slug, input.name, input.venue ?? '', input.startsAt, input.courts ?? 4, input.slotMinutes ?? 30,
          input.maxCategoriesPerAthlete ?? null, viewer.id],
      );
      await c.query(
        `INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, 'organizer')`,
        [rows[0].id, viewer.id],
      );
      return rows[0];
    } catch (err) {
      if (err.code === '23505') throw conflict('SLUG_TAKEN', 'Đường dẫn (slug) đã được dùng');
      throw err;
    }
  });
}

/**
 * Ràng buộc đổi trạng thái giải (BTC chọn tay ở trang Tổng quan):
 *  - → Đã kết thúc: không còn trận đang đánh / đã gọi vào sân (không thì trận kẹt: không ai nhập điểm được, sân vẫn bận).
 *  - → Nháp: giải chưa có trận nào được gọi vào sân hay nhập điểm (không thì khán giả mất trang, trọng tài bị khoá giữa trận).
 * @param {Queryable} c @param {string} tid @param {string} from @param {string|undefined} to
 */
/**
 * Mọi thao tác ghi trận (gọi sân, chuyển sân, xếp lịch, phân công trọng tài, thao tác hàng loạt) dùng chung: khoá dòng
 * giải và từ chối khi giải đã kết thúc. Nhập điểm kiểm ngay trong câu đọc của lockScorable (đường nóng mỗi điểm).
 * @param {Queryable} c @param {string} tid
 */
async function assertTournamentOpen(c, tid) {
  const t = (await c.query('SELECT id, status, starts_at, courts FROM tournaments WHERE id = $1 FOR UPDATE', [tid])).rows[0];
  if (!t) throw notFound('Không tìm thấy giải');
  if (t.status === 'completed') throw conflict('TOURNAMENT_CLOSED', 'Giải đã kết thúc');
  return t;
}

/**
 * Giải tự chuyển "Công bố" → "Đang diễn ra" khi trận đầu tiên bắt đầu / có điểm: ghi nhật ký để BTC thấy việc tự chuyển.
 * @param {Queryable} c @param {{ tournament_id: string, tournament_status: string }} m @param {string} actorId
 */
async function logAutoOngoing(c, m, actorId) {
  if (m.tournament_status !== 'published') return;
  await logEvent(c, m.tournament_id, null, actorId, 'tournament_update', { fields: ['status'], status: 'ongoing', auto: true });
}

async function assertStatusChange(c, tid, from, to) {
  if (to === undefined || to === from) return;
  if (to === 'completed') {
    const { rows } = await c.query(
      `SELECT court FROM matches
        WHERE tournament_id = $1 AND ${occupyingSql()}
        ORDER BY court NULLS LAST`, [tid],
    );
    if (rows.length) {
      const cn = await courtNamer(c, tid);
      const courts = [...new Set(rows.map((r) => r.court).filter((x) => x !== null))].map(cn);
      throw conflict('MATCHES_IN_PROGRESS', `Còn ${rows.length} trận đang đánh hoặc đã gọi vào sân${courts.length ? ` (sân ${courts.join(', ')})` : ''}`
        + ' — xác nhận kết quả hoặc rút trận về hàng chờ trước khi kết thúc giải');
    }
  }
  if (to === 'draft') {
    const { rows } = await c.query(
      `SELECT 1 FROM matches WHERE tournament_id = $1 AND (${STARTED_SQL} OR called_at IS NOT NULL) LIMIT 1`, [tid],
    );
    if (rows[0]) {
      throw conflict('TOURNAMENT_STARTED', 'Giải đã có trận được gọi vào sân hoặc nhập điểm — không chuyển về Nháp được');
    }
  }
}

/** Ngày (YYYY-MM-DD) theo giờ Việt Nam. @param {Date|string} d */
const vnDayOf = (d) => new Date(new Date(d).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * Đổi giờ khai mạc → dời lưới lịch sân theo cùng khoảng chênh (khung đầu luôn bắt đầu lúc khai mạc):
 *  - chỉ đổi giờ (cùng ngày) → dời các khung của NGÀY KHAI MẠC, ngày sau giữ nguyên;
 *  - đổi sang ngày khác → dời TOÀN BỘ lịch (cả giải dời đi).
 * Trận chờ trong khung dời theo; trận đã gọi / đang đánh / đã xong giữ giờ đã ghi (như khi sửa khung trên lưới).
 * @param {Queryable} c @param {string} tid @param {Date|string} oldStart @param {Date|string} newStart
 * @returns {Promise<number>} số khung đã dời
 */
async function shiftScheduleWithStart(c, tid, oldStart, newStart) {
  const deltaMs = new Date(newStart).getTime() - new Date(oldStart).getTime();
  if (!deltaMs) return 0;
  const { rows: slots } = await c.query(
    'SELECT id, starts_at, minutes FROM schedule_slots WHERE tournament_id = $1 ORDER BY starts_at FOR UPDATE', [tid],
  );
  const sameDay = vnDayOf(oldStart) === vnDayOf(newStart);
  const moved = new Set(slots.filter((s) => !sameDay || vnDayOf(s.starts_at) === vnDayOf(oldStart)).map((s) => s.id));
  if (!moved.size) return 0;
  // Kiểm tra TRƯỚC khi ghi: không khung nào chồng lên khung trước nó (vd ngày khai mạc dời muộn tràn sang ngày sau).
  const next = slots
    .map((s) => ({ start: new Date(s.starts_at).getTime() + (moved.has(s.id) ? deltaMs : 0), minutes: s.minutes }))
    .sort((a, b) => a.start - b.start);
  for (let i = 1; i < next.length; i += 1) {
    if (next[i].start < next[i - 1].start + next[i - 1].minutes * 60_000) {
      throw conflict('SLOT_OVERLAP', 'Dời giờ khai mạc làm khung giờ chồng lên ngày sau — chọn giờ sớm hơn hoặc sửa lưới lịch trước');
    }
  }
  const ids = [...moved];
  await c.query(
    'UPDATE schedule_slots SET starts_at = starts_at + make_interval(secs => $2) WHERE id = ANY($1::uuid[])',
    [ids, deltaMs / 1000],
  );
  await c.query(
    `UPDATE matches m SET scheduled_at = s.starts_at, slot_minutes = s.minutes, version = m.version + 1, updated_at = now()
       FROM schedule_slots s
      WHERE m.slot_id = s.id AND s.id = ANY($1::uuid[]) AND m.status IN ('pending', 'scheduled') AND m.called_at IS NULL
        AND (m.scheduled_at IS DISTINCT FROM s.starts_at OR m.slot_minutes IS DISTINCT FROM s.minutes)`,
    [ids],
  );
  return ids.length;
}

/**
 * Sửa thông tin giải (organizer): tên, đường dẫn (slug), địa điểm, giờ bắt đầu, số sân, phút/trận, trạng thái.
 * Đổi giờ bắt đầu → lưới lịch sân dời theo (xem shiftScheduleWithStart). Không tự xếp lại lịch khi đổi số sân /
 * phút mỗi trận — giao diện hỏi BTC có xếp lại các trận chưa đánh không.
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid
 * @param {{ name?: string, slug?: string, venue?: string, startsAt?: string, courts?: number, slotMinutes?: number, restMinutes?: number, courtLabels?: string[], maxCategoriesPerAthlete?: number|null, status?: string }} patch
 */
async function updateTournament(pool, viewer, tid, patch) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    const existing = (await c.query(
      'SELECT courts, status, starts_at FROM tournaments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [tid],
    )).rows[0];
    if (!existing) throw notFound('Không tìm thấy giải');
    await assertStatusChange(c, tid, existing.status, patch.status);
    /** @type {number} */ let unplaced = 0;
    if (patch.courts !== undefined && patch.courts < existing.courts) {
      const { rows: active } = await c.query(
        `SELECT court FROM matches
          WHERE tournament_id = $1 AND court > $2
            AND ${occupyingSql()}
          ORDER BY court DESC LIMIT 1`,
        [tid, patch.courts],
      );
      if (active[0]) {
        throw conflict('COURT_BUSY', `Đang có trận ở sân ${(await courtNamer(c, tid))(active[0].court)} — kết thúc hoặc chuyển sân trước khi giảm số sân`);
      }
      await c.query('DELETE FROM court_referees WHERE tournament_id = $1 AND court > $2', [tid, patch.courts]);
      // Trận chờ đang xếp ở sân bị bỏ → gỡ hẳn khỏi lưới về "Chưa xếp" (không để trận có khung giờ mà không có sân).
      const waiting = await c.query(
        `UPDATE matches SET court = NULL, slot_id = NULL, scheduled_at = NULL, slot_minutes = NULL,
                status = CASE WHEN status = 'scheduled' THEN 'pending' ELSE status END, version = version + 1, updated_at = now()
          WHERE tournament_id = $1 AND status IN ('pending', 'scheduled') AND called_at IS NULL AND court > $2`,
        [tid, patch.courts],
      );
      // Trận đã gọi sang sân khác nhưng ô dự kiến ở sân bị bỏ → bỏ ô dự kiến; "Rút về" sẽ đưa trận về "Chưa xếp".
      const called = await c.query(
        `UPDATE matches SET planned_court = NULL,
                slot_id = CASE WHEN status IN ('pending', 'scheduled') THEN NULL ELSE slot_id END,
                version = version + 1, updated_at = now()
          WHERE tournament_id = $1 AND planned_court > $2
          RETURNING status`,
        [tid, patch.courts],
      );
      unplaced = (waiting.rowCount ?? 0) + called.rows.filter((r) => ['pending', 'scheduled'].includes(r.status)).length;
    }
    try {
      const { rows } = await c.query(
        `UPDATE tournaments SET
           name = COALESCE($2, name), venue = COALESCE($3, venue), starts_at = COALESCE($4, starts_at),
           courts = COALESCE($5, courts), slot_minutes = COALESCE($6, slot_minutes), status = COALESCE($7, status),
           slug = COALESCE($8, slug),
           max_categories_per_athlete = CASE WHEN $9::boolean THEN $10 ELSE max_categories_per_athlete END,
           rest_minutes = COALESCE($11, rest_minutes), court_labels = COALESCE($12::jsonb, court_labels)
         WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
        [tid, patch.name ?? null, patch.venue ?? null, patch.startsAt ?? null, patch.courts ?? null,
          patch.slotMinutes ?? null, patch.status ?? null, patch.slug ?? null,
          patch.maxCategoriesPerAthlete !== undefined, patch.maxCategoriesPerAthlete ?? null, patch.restMinutes ?? null,
          patch.courtLabels ? JSON.stringify(patch.courtLabels) : null],
      );
      if (!rows[0]) throw notFound('Không tìm thấy giải');
      if (patch.courtLabels || patch.courts !== undefined) {
        const names = Array.from({ length: rows[0].courts }, (_, i) => courtName(rows[0].court_labels, i + 1).toLowerCase());
        const dup = names.find((n, i) => names.indexOf(n) !== i);
        if (dup) throw unprocessable(`Hai sân trùng số hiệu "${dup}" — mỗi sân một số hiệu`);
      }
      const shiftedSlots = patch.startsAt !== undefined
        ? await shiftScheduleWithStart(c, tid, existing.starts_at, rows[0].starts_at) : 0;
      const fields = Object.keys(patch).filter((k) => patch[k] !== undefined).sort();
      await logEvent(c, tid, null, viewer.id, 'tournament_update', {
        fields, ...(patch.status !== undefined ? { status: rows[0].status } : {}), ...(patch.slug !== undefined ? { slug: rows[0].slug } : {}),
        ...(unplaced ? { unplacedMatches: unplaced } : {}), ...(shiftedSlots ? { shiftedSlots } : {}),
      });
      return { ...rows[0], unplacedMatches: unplaced, shiftedSlots };
    } catch (err) {
      if (/** @type {any} */ (err).code === '23505') throw conflict('SLUG_TAKEN', 'Đường dẫn (slug) đã được dùng');
      throw err;
    }
  });
}

/** Số ngày được khôi phục giải đã xoá. */
const RESTORE_DAYS = 7;

/**
 * Chỉ quản trị viên hoặc người tạo giải được xoá / khôi phục.
 * @param {{ created_by: string }} t @param {Viewer|null} viewer
 */
const canDelete = (t, viewer) => Boolean(viewer) && (viewer?.role === 'admin' || t.created_by === viewer?.id);

/**
 * XOÁ giải (mềm): giải biến khỏi mọi danh sách / đường dẫn; khôi phục được trong 7 ngày, sau đó xoá hẳn.
 * Mặc định phải gõ lại đúng slug và không xoá giải "Đang diễn ra"; truyền `{ force: true }` để xoá không cần điều kiện.
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid
 * @param {string | { confirmSlug?: string, force?: boolean }} confirmSlugOrOpts
 */
async function deleteTournament(pool, viewer, tid, confirmSlugOrOpts) {
  const opts = typeof confirmSlugOrOpts === 'string'
    ? { confirmSlug: confirmSlugOrOpts, force: false }
    : (confirmSlugOrOpts ?? {});
  const force = Boolean(opts.force);
  return withTx(pool, async (c) => {
    const t = (await c.query('SELECT * FROM tournaments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [tid])).rows[0];
    if (!t) throw notFound('Không tìm thấy giải');
    if (!canDelete(t, viewer)) throw forbidden('Chỉ quản trị viên hoặc người tạo giải được xoá giải');
    if (!force) {
      if (t.status === 'ongoing') throw conflict('TOURNAMENT_ONGOING', 'Giải đang diễn ra — chuyển trạng thái khác rồi mới xoá được');
      if (opts.confirmSlug !== t.slug) throw unprocessable(`Gõ đúng đường dẫn "${t.slug}" để xác nhận xoá`);
    }
    await c.query('UPDATE tournaments SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [tid, viewer.id]);
    await logEvent(c, tid, null, viewer.id, 'tournament_delete', {
      slug: t.slug, name: t.name, ...(force ? { force: true, status: t.status } : {}),
    });
    return { id: t.id, slug: t.slug, restoreDays: RESTORE_DAYS };
  });
}

/**
 * Khôi phục giải đã xoá (trong 7 ngày).
 * @param {Pool} pool @param {Viewer} viewer @param {string} tid
 */
async function restoreTournament(pool, viewer, tid) {
  return withTx(pool, async (c) => {
    const t = (await c.query('SELECT * FROM tournaments WHERE id = $1 AND deleted_at IS NOT NULL FOR UPDATE', [tid])).rows[0];
    if (!t) throw notFound('Không tìm thấy giải đã xoá');
    if (!canDelete(t, viewer)) throw forbidden('Chỉ quản trị viên hoặc người tạo giải được khôi phục');
    if (Date.now() - new Date(t.deleted_at).getTime() > RESTORE_DAYS * 86_400_000) {
      throw conflict('RESTORE_EXPIRED', `Đã quá ${RESTORE_DAYS} ngày, không khôi phục được`);
    }
    const { rows } = await c.query('UPDATE tournaments SET deleted_at = NULL, deleted_by = NULL WHERE id = $1 RETURNING *', [tid]);
    await logEvent(c, tid, null, viewer.id, 'tournament_restore', { slug: t.slug, name: t.name });
    return rows[0];
  });
}

/**
 * Giải đã xoá còn khôi phục được: quản trị viên thấy tất cả, người khác thấy giải mình tạo.
 * @param {Queryable} db @param {Viewer} viewer
 */
async function listDeletedTournaments(db, viewer) {
  const { rows } = await db.query(
    `SELECT t.id, t.slug, t.name, t.starts_at, t.deleted_at, t.deleted_at + make_interval(days => $3) AS purge_at,
            u.full_name AS deleted_by
       FROM tournaments t LEFT JOIN users u ON u.id = t.deleted_by
      WHERE t.deleted_at IS NOT NULL AND t.deleted_at > now() - make_interval(days => $3)
        AND ($1::boolean OR t.created_by = $2)
      ORDER BY t.deleted_at DESC`,
    [viewer.role === 'admin', viewer.id, RESTORE_DAYS],
  );
  return rows;
}

/**
 * Xoá HẲN các giải đã xoá mềm quá 7 ngày (dây chuyền qua mọi bảng con). Gọi định kỳ từ server.
 * @param {Queryable} db @param {Date} [now]
 * @returns {Promise<number>} số giải đã xoá hẳn
 */
async function purgeDeletedTournaments(db, now = new Date()) {
  const { rowCount } = await db.query(
    'DELETE FROM tournaments WHERE deleted_at IS NOT NULL AND deleted_at < $1::timestamptz - make_interval(days => $2)',
    [now.toISOString(), RESTORE_DAYS],
  );
  return rowCount ?? 0;
}

/**
 * Thêm/đổi vai trò BTC hoặc trọng tài. Người được thêm phải có tài khoản (admin tạo ở Quản lý tài khoản).
 * @param {Queryable} db @param {Viewer} viewer @param {string} tid
 * @param {{ userId: string, role: 'organizer'|'referee' }} input
 */
/**
 * Giải phải luôn còn ít nhất 1 BTC (kể cả khi quản trị viên thao tác) — không thì chỉ quản trị viên vào quản lý được.
 * @param {Queryable} c @param {string} tid @param {string} userId BTC sắp bị gỡ / hạ vai trò
 */
async function assertOtherOrganizer(c, tid, userId) {
  const { rows } = await c.query(
    `SELECT 1 FROM tournament_staff s JOIN users u ON u.id = s.user_id
      WHERE s.tournament_id = $1 AND s.role = 'organizer' AND s.user_id <> $2 AND u.disabled_at IS NULL LIMIT 1`, [tid, userId],
  );
  if (!rows[0]) throw conflict('LAST_ORGANIZER', 'Giải phải còn ít nhất 1 BTC — thêm BTC khác trước khi gỡ / đổi vai trò người này');
}

async function upsertStaff(pool, viewer, tid, input) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    await c.query('SELECT id FROM tournaments WHERE id = $1 FOR UPDATE', [tid]); // tuần tự hoá thay đổi nhân sự
    const u = await c.query(
      `SELECT u.full_name, s.role AS before FROM users u
         LEFT JOIN tournament_staff s ON s.user_id = u.id AND s.tournament_id = $2
        WHERE u.id = $1 AND u.disabled_at IS NULL`, [input.userId, tid],
    );
    if (!u.rows[0]) throw unprocessable('Tài khoản không tồn tại hoặc đã bị khoá');
    if (u.rows[0].before === 'organizer' && input.role !== 'organizer') await assertOtherOrganizer(c, tid, input.userId);
    await c.query(
      `INSERT INTO tournament_staff (tournament_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (tournament_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [tid, input.userId, input.role],
    );
    await logEvent(c, tid, null, viewer.id, 'staff_upsert', {
      userId: input.userId, name: u.rows[0].full_name, role: input.role, before: u.rows[0].before ?? null,
    });
    return { tournamentId: tid, userId: input.userId, role: input.role };
  });
}

/** @param {Queryable} db @param {Viewer} viewer @param {string} tid @param {string} userId */
async function removeStaff(pool, viewer, tid, userId) {
  return withTx(pool, async (c) => {
    await requireOrganizer(c, tid, viewer);
    await c.query('SELECT id FROM tournaments WHERE id = $1 FOR UPDATE', [tid]); // tuần tự hoá thay đổi nhân sự
    const cur = await c.query('SELECT role FROM tournament_staff WHERE tournament_id = $1 AND user_id = $2', [tid, userId]);
    if (cur.rows[0]?.role === 'organizer') await assertOtherOrganizer(c, tid, userId);
    const { rows } = await c.query(
      `DELETE FROM tournament_staff s USING users u
        WHERE s.tournament_id = $1 AND s.user_id = $2 AND u.id = s.user_id RETURNING s.role, u.full_name`, [tid, userId],
    );
    if (rows[0]) {
      const unassignedMatches = await clearStaffAssignments(c, tid, userId, viewer.id);
      await logEvent(c, tid, null, viewer.id, 'staff_remove', {
        userId, name: rows[0].full_name, role: rows[0].role, ...(unassignedMatches ? { unassignedMatches } : {}),
      });
    }
  });
}

// ───────────────────────────── Bốc thăm & lịch ─────────────────────────────

/**
 * Kiểm tra & chuẩn hoá bảng có sẵn. Tên bảng: bỏ tiền tố "Bảng", viết hoa, 1–4 ký tự.
 * Bốc thăm phụ (draw_lot, phá hoà cuối cùng) vẫn ngẫu nhiên.
 * @param {{ id: string }[]} entries đội đang thi đấu @param {{ name: string, entryIds: string[] }[]} manual
 * @param {(n: number) => number} [rng]
 */
function manualGroups(entries, manual, rng) {
  const active = new Set(entries.map((e) => e.id));
  const seen = new Set();
  const names = new Set();
  const groups = manual.map((g) => {
    const name = String(g.name).replace(/^\s*bảng\s*/i, '').trim().toUpperCase();
    if (!/^[\p{L}0-9]{1,4}$/u.test(name)) throw unprocessable(`Tên bảng "${g.name}" không hợp lệ (1–4 chữ/số, vd A, B, 1)`);
    if (names.has(name)) throw unprocessable(`Bảng ${name} bị lặp`);
    names.add(name);
    if (g.entryIds.length < 1) throw unprocessable(`Bảng ${name} chưa có đội nào`);
    for (const id of g.entryIds) {
      if (!active.has(id)) throw unprocessable(`Bảng ${name}: có đội không thuộc nội dung hoặc đã bị truất quyền`);
      if (seen.has(id)) throw unprocessable(`Bảng ${name}: một đội nằm ở 2 bảng`);
      seen.add(id);
    }
    return { name, entryIds: [...g.entryIds] };
  });
  if (seen.size !== active.size) throw unprocessable(`Còn ${active.size - seen.size} đội chưa được xếp vào bảng nào`);
  if (groups.length > 32) throw unprocessable('Tối đa 32 bảng');
  // CSPRNG như bốc thăm ngẫu nhiên; rng chỉ truyền khi test.
  const lots = new Map(shuffle(entries.map((e) => e.id), rng ?? ((n) => crypto.randomInt(n))).map((id, i) => [id, i + 1]));
  return { groups, lots, sameAsBefore: false };
}

/**
 * Bốc thăm NGẪU NHIÊN chia bảng (giải mở rộng: không dùng ELO/hạt giống, tách đội cùng CLB) và sinh trận vòng tròn.
 * Gọi lại khi đã bốc = BỐC LẠI: chỉ được khi chưa trận vòng bảng nào bắt đầu; kết quả mới luôn khác lần trước
 * (nếu tồn tại cách chia khác).
 * @param {Pool} pool @param {Viewer} viewer @param {string} categoryId
 * `opts.manual`: BẢNG CÓ SẴN (lễ bốc thăm trực tiếp / BTC tự chia) — [{ name, entryIds }], phải phủ đúng mọi
 * đội đang thi đấu của nội dung, mỗi đội 1 lần, mỗi bảng ≥ 1 đội; số bảng của nội dung đổi theo.
 * @param {{ rng?: (n: number) => number, manual?: { name: string, entryIds: string[] }[] }} [opts]  rng chỉ để test
 */
async function drawGroups(pool, viewer, categoryId, opts = {}) {
  return withTx(pool, async (c) => {
    const cat = await loadCategory(c, categoryId, true);
    await requireOrganizer(c, cat.tournament_id, viewer);
    if (cat.format === 'knockout') {
      if (opts.manual) throw unprocessable('Nội dung loại trực tiếp không chia bảng — dùng Nhánh thủ công');
      return drawKnockout(c, viewer, cat, { rng: opts.rng });
    }
    if (cat.stage !== 'setup' && cat.stage !== 'groups') {
      throw conflict('KNOCKOUT_STARTED', 'Đã tạo nhánh loại trực tiếp, không thể bốc thăm lại');
    }
    const redraw = cat.stage === 'groups';
    let avoid = null;
    if (redraw) {
      const started = await c.query(
        `SELECT 1 FROM matches WHERE category_id = $1 AND stage = 'group' AND ${STARTED_SQL} LIMIT 1`, [categoryId],
      );
      if (started.rows[0]) throw conflict('GROUPS_STARTED', 'Đã có trận vòng bảng được nhập điểm, không thể bốc thăm lại');
      await assertNoCalledMatch(c, `category_id = $1 AND stage = 'group'`, [categoryId]);
      const { rows: prev } = await c.query(
        `SELECT gm.group_id, gm.entry_id FROM group_members gm JOIN groups g ON g.id = gm.group_id
          JOIN entries e ON e.id = gm.entry_id WHERE g.category_id = $1 AND e.disqualified_at IS NULL`, [categoryId],
      );
      /** @type {Map<string, string[]>} */
      const byGroup = new Map();
      for (const r of prev) byGroup.set(r.group_id, [...(byGroup.get(r.group_id) ?? []), r.entry_id]);
      avoid = partitionKey([...byGroup.values()]);
      await c.query(`DELETE FROM matches WHERE category_id = $1 AND stage = 'group'`, [categoryId]);
      await c.query('DELETE FROM groups WHERE category_id = $1', [categoryId]);
    }
    const { rows: entries } = await c.query(
      'SELECT id, club FROM entries WHERE category_id = $1 AND disqualified_at IS NULL', [categoryId],
    );
    let result;
    if (opts.manual) {
      result = manualGroups(entries, opts.manual, opts.rng);
      await c.query('UPDATE categories SET group_count = $2 WHERE id = $1', [categoryId, result.groups.length]);
    } else {
      try {
        result = randomDraw(entries, cat.group_count, { avoid, rng: opts.rng });
      } catch (err) {
        if (err instanceof RangeError) throw unprocessable(err.message);
        throw err;
      }
    }
    if (result.lots.size) {
      const lots = [...result.lots.entries()];
      await c.query(
        `UPDATE entries AS e SET draw_lot = v.lot FROM unnest($1::uuid[], $2::int[]) AS v(id, lot) WHERE e.id = v.id`,
        [lots.map(([id]) => id), lots.map(([, lot]) => lot)],
      );
    }
    let matchCount = 0;
    for (const [idx, g] of result.groups.entries()) {
      const { rows } = await c.query(
        'INSERT INTO groups (category_id, name, sort_order) VALUES ($1, $2, $3) RETURNING id',
        [categoryId, g.name, idx],
      );
      // Vị trí trong bảng (1, 2…) theo thứ tự BTC xếp → mã đội "<nội dung>-<bảng><vị trí>".
      if (g.entryIds.length) {
        await c.query(
          `INSERT INTO group_members (group_id, entry_id, position)
           SELECT $1, eid, pos FROM unnest($2::uuid[], $3::int[]) AS v(eid, pos)`,
          [rows[0].id, g.entryIds, g.entryIds.map((_, pos) => pos + 1)],
        );
      }
      matchCount += await insertRoundRobin(c, cat, rows[0].id, g.entryIds);
    }
    await c.query(`UPDATE categories SET stage = 'groups' WHERE id = $1`, [categoryId]);
    await logEvent(c, cat.tournament_id, categoryId, viewer.id, redraw ? 'redraw' : 'draw', {
      groups: result.groups.map((g) => ({ name: g.name, entryIds: g.entryIds })), sameAsBefore: result.sameAsBefore,
      ...(opts.manual ? { manual: true } : {}),
    });
    return {
      redraw,
      sameAsBefore: result.sameAsBefore,
      groups: result.groups.map((g) => ({ name: g.name, size: g.entryIds.length })),
      matchCount,
    };
  });
}

// ───────────────────────────── BXH & loại trực tiếp ─────────────────────────────

/**
 * BXH từng bảng của một nội dung.
 * @param {Queryable} db @param {string} categoryId
 */
async function groupStandings(db, categoryId) {
  return (await standingsOf(db, { categoryId })).map(({ categoryId: _c, ...g }) => g);
}

/**
 * BXH vòng bảng của MỌI nội dung trong giải — 3 truy vấn cho cả giải, thay cho 1 request (3 truy vấn + kiểm quyền) mỗi nội dung.
 * Chỉ nội dung đã bốc thăm (có bảng); thứ tự nội dung theo mã như trang giải.
 * @param {Queryable} db @param {string} tid
 * @returns {Promise<{ categoryId: string, groups: any[] }[]>}
 */
async function tournamentStandings(db, tid) {
  const all = await standingsOf(db, { tournamentId: tid });
  /** @type {Map<string, any[]>} */ const byCat = new Map();
  for (const { categoryId, ...g } of all) {
    if (!byCat.has(categoryId)) byCat.set(categoryId, []);
    byCat.get(categoryId)?.push(g);
  }
  return [...byCat.entries()].map(([categoryId, groups]) => ({ categoryId, groups }));
}

/**
 * Tính BXH theo nội dung HOẶC theo cả giải (cùng một cách tính, chỉ khác phạm vi truy vấn).
 * @param {Queryable} db @param {{ categoryId: string } | { tournamentId: string }} scope
 */
async function standingsOf(db, scope) {
  const byCategory = 'categoryId' in scope;
  // Hai mệnh đề cố định do mã chọn (không ghép chuỗi từ người dùng); giá trị luôn là tham số $1.
  const groupWhere = byCategory ? 'g.category_id = $1' : 'c.tournament_id = $1';
  const param = [byCategory ? scope.categoryId : scope.tournamentId];
  const [{ rows: groups }, { rows: members }, { rows: matches }] = await runQueries(db, [
    [`SELECT g.id, g.name, g.category_id, c.points_to_win, c.max_points, c.games_to_win, c.round_rules
        FROM groups g JOIN categories c ON c.id = g.category_id
       WHERE ${groupWhere} ORDER BY c.code, g.sort_order`, param],
    [`SELECT gm.group_id, e.* FROM group_members gm JOIN entries e ON e.id = gm.entry_id
        JOIN groups g ON g.id = gm.group_id JOIN categories c ON c.id = g.category_id WHERE ${groupWhere}`, param],
    [`SELECT group_id, entry_a_id, entry_b_id, winner_entry_id, games, status, round FROM matches
       WHERE ${byCategory ? 'category_id' : 'tournament_id'} = $1 AND stage = 'group'`, param],
  ]);
  return groups.map((g) => ({ categoryId: g.category_id, ...standingsOfGroup(g, members, matches) }));
}

/** BXH một bảng từ các dòng đã tải sẵn. @param {any} g @param {any[]} members @param {any[]} matches */
function standingsOfGroup(g, members, matches) {
  const mem = members.filter((m) => m.group_id === g.id);
  const active = mem.filter((e) => !e.disqualified_at);
  // Chỉ trận đã huỷ không tính. Kết quả đã chốt trước khi truất quyền vẫn tính cho đối thủ.
  const ms = matches.filter((m) => m.group_id === g.id && m.status !== 'cancelled');
  const finished = ms.filter((m) => m.status === 'finished' || m.status === 'walkover').map((m) => ({
    a: m.entry_a_id,
    b: m.entry_b_id,
    winner: /** @type {'a'|'b'} */ (m.winner_entry_id === m.entry_a_id ? 'a' : 'b'),
    games: m.games,
    walkover: m.status === 'walkover',
    walkoverPoints: effectiveRules(g, 'group', m.round).pointsToWin,
  }));
  // Phá hoà cuối cùng: bốc thăm phụ (lot nhỏ xếp trên) — giải mở rộng không dùng ELO.
  const tiebreak = Object.fromEntries(active.map((e) => [e.id, -(e.draw_lot ?? 1e6)]));
  const byId = new Map(mem.map((e) => [e.id, e]));
  const unranked = mem.filter((e) => e.disqualified_at);
  const rows = computeStandings(active.map((e) => e.id), finished, tiebreak, unranked.map((e) => e.id)).map((r) => ({
    ...r, name: entryLabel(byId.get(r.entryId)), club: byId.get(r.entryId)?.club ?? '', disqualified: false, dqReason: null,
    players: entryPlayers(byId.get(r.entryId)),
  }));
  const dq = unranked.map((e) => ({
    entryId: e.id, rank: null, played: 0, won: 0, lost: 0, gamesFor: 0, gamesAgainst: 0, pointsFor: 0, pointsAgainst: 0, pointDiff: 0,
    name: entryLabel(e), club: e.club ?? '', disqualified: true, dqReason: e.dq_reason, players: entryPlayers(e),
  }));
  // Bảng còn < 2 đội thi đấu (đội kia bị truất quyền) không có trận nào để đánh: không coi là "đã xong",
  // nhưng đội còn lại vẫn đứng đầu bảng và đi tiếp (thắng W.O.) — `solo` cho phép tạo nhánh dù bảng chưa "xong".
  const solo = active.length < 2;
  return { groupId: g.id, name: g.name, complete: !solo && finished.length === ms.length, solo, standings: [...rows, ...dq] };
}

/**
 * Ghi cây nhánh vào bảng matches (kèm trận tranh hạng Ba–Tư nếu nội dung bật) và đưa đội miễn đấu vào vòng sau.
 * @param {Queryable} c @param {any} cat hàng categories
 * @param {import('../domain/bracket').BracketMatch[]} bracket
 * @returns {Promise<{ totalRounds: number, thirdPlaceId: string|null }>}
 */
async function insertBracket(c, cat, bracket) {
  const totalRounds = Math.max(...bracket.map((b) => b.round));
  const thirdPlaceId = cat.third_place ? (await c.query(
    `INSERT INTO matches (tournament_id, category_id, stage, round, position, is_third_place)
      VALUES ($1, $2, 'knockout', $3, 1, TRUE) RETURNING id`,
    [cat.tournament_id, cat.id, totalRounds],
  )).rows[0].id : null;

  // Chèn từ chung kết ngược về vòng 1 để có sẵn id trận kế tiếp.
  /** @type {Map<string, string>} */
  const idOf = new Map();
  const ordered = [...bracket].sort((x, y) => y.round - x.round || x.position - y.position);
  for (const b of ordered) {
    const nextId = b.next ? idOf.get(`${b.next.round}:${b.next.position}`) : null;
    const isBye = b.bye;
    const winner = isBye ? (b.a ?? b.b) : null;
    const { rows } = await c.query(
      `INSERT INTO matches (tournament_id, category_id, stage, round, position, entry_a_id, entry_b_id,
                             status, winner_entry_id, next_match_id, next_slot, finished_at, loser_next_match_id)
       VALUES ($1, $2, 'knockout', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [cat.tournament_id, cat.id, b.round, b.position, b.a, b.b, isBye ? 'bye' : 'pending', winner,
         nextId ?? null, b.next ? b.next.slot : null, isBye ? new Date().toISOString() : null,
         b.round === totalRounds - 1 ? thirdPlaceId : null],
    );
    idOf.set(`${b.round}:${b.position}`, rows[0].id);
  }
  // Đưa đội được miễn đấu (bye) vào vòng sau.
  for (const b of bracket.filter((x) => x.bye && x.next)) {
    const nextId = idOf.get(`${b.next.round}:${b.next.position}`);
    await c.query(
      `UPDATE matches SET ${b.next.slot === 'a' ? 'entry_a_id' : 'entry_b_id'} = $2, version = version + 1 WHERE id = $1`,
      [nextId, b.a ?? b.b],
    );
  }
  return { totalRounds, thirdPlaceId };
}

/**
 * Nội dung LOẠI TRỰC TIẾP (format = 'knockout', không chia bảng): xếp thẳng MỌI đội còn thi đấu vào nhánh.
 * Không có `pairs` → bốc thăm ngẫu nhiên (tách đội cùng CLB xa nhau trên nhánh); có `pairs` → nhánh thủ công, phải
 * xếp đủ mọi đội. Gọi lại khi đã có nhánh = BỐC LẠI: chỉ được khi chưa trận nào của nhánh bắt đầu (lịch đã xếp bị xoá).
 * Chạy trong transaction của hàm gọi (drawGroups / generateKnockout) — đã kiểm tra quyền BTC.
 * @param {Queryable} c @param {Viewer} viewer @param {any} cat hàng categories (đã khoá FOR UPDATE)
 * @param {{ pairs?: [string|null, string|null][], rng?: (n: number) => number }} opts
 */
async function drawKnockout(c, viewer, cat, opts) {
  if (cat.stage !== 'setup' && cat.stage !== 'knockout') throw conflict('CATEGORY_COMPLETED', 'Nội dung đã kết thúc');
  const redraw = cat.stage === 'knockout';
  if (redraw) {
    const started = await c.query(
      `SELECT 1 FROM matches WHERE category_id = $1 AND stage = 'knockout' AND ${STARTED_SQL} LIMIT 1`, [cat.id],
    );
    if (started.rows[0]) throw conflict('KNOCKOUT_STARTED', 'Đã có trận của nhánh được nhập điểm, không thể bốc thăm lại');
    await assertNoCalledMatch(c, `category_id = $1 AND stage = 'knockout'`, [cat.id]);
  }
  const { rows: entries } = await c.query(
    'SELECT id, club FROM entries WHERE category_id = $1 AND disqualified_at IS NULL', [cat.id],
  );
  let bracket;
  if (opts.pairs) {
    try {
      bracket = bracketFromPairs(opts.pairs);
    } catch (err) {
      if (err instanceof RangeError) throw unprocessable(err.message);
      throw err;
    }
    const picked = new Set(opts.pairs.flat().filter((x) => x !== null));
    if (picked.size !== entries.length || entries.some((e) => !picked.has(e.id))) {
      throw unprocessable('Nhánh thủ công phải xếp đủ mọi đội của nội dung (không chia bảng), mỗi đội một lần');
    }
    const semisShort = opts.pairs.length < 2 || (opts.pairs.length === 2 && opts.pairs.some(([a, b]) => a === null || b === null));
    if (cat.third_place && semisShort) {
      throw conflict('THIRD_PLACE_NEEDS_SEMIFINALS', 'Tranh hạng Ba–Tư cần hai trận bán kết có đủ đội — thêm cặp hoặc bỏ ô miễn đấu ở bán kết');
    }
  } else {
    if (entries.length < 2) throw unprocessable('Cần ít nhất 2 đội để bốc thăm nhánh đấu');
    if (cat.third_place && entries.length < 4) {
      throw conflict('THIRD_PLACE_NEEDS_SEMIFINALS', 'Tranh hạng Ba–Tư cần hai trận bán kết có đủ đội (ít nhất 4 đội)');
    }
    bracket = buildBracket(knockoutDraw(entries, { rng: opts.rng }));
  }
  if (redraw) await c.query(`DELETE FROM matches WHERE category_id = $1 AND stage = 'knockout'`, [cat.id]);
  const { totalRounds, thirdPlaceId } = await insertBracket(c, cat, bracket);
  await c.query(`UPDATE categories SET stage = 'knockout' WHERE id = $1`, [cat.id]);
  await logEvent(c, cat.tournament_id, cat.id, viewer.id, redraw ? 'redraw' : 'knockout_create', {
    code: cat.code, qualifiers: entries.length, rounds: totalRounds, thirdPlace: Boolean(thirdPlaceId), direct: true,
    ...(opts.pairs ? { manual: true } : {}),
  });
  return {
    redraw, sameAsBefore: false, qualifiers: entries.length, rounds: totalRounds,
    matches: bracket.length + Number(Boolean(thirdPlaceId)), ...(thirdPlaceId ? { thirdPlaceId } : {}),
  };
}

/**
 * Sinh nhánh loại trực tiếp khi vòng bảng đã xong hết.
 * Mặc định xếp theo thứ hạng các bảng; `opts.pairs` = nhánh THỦ CÔNG (BTC nhập cặp vòng đầu, null = miễn đấu).
 * Nội dung bật tranh hạng Ba–Tư → thêm trận tranh 3–4 cho hai đội thua bán kết (cả hai cách).
 * @param {Pool} pool @param {Viewer} viewer @param {string} categoryId
 * @param {{ pairs?: [string|null, string|null][] }} [opts]
 */
async function generateKnockout(pool, viewer, categoryId, opts = {}) {
  return withTx(pool, async (c) => {
    const cat = await loadCategory(c, categoryId, true);
    await requireOrganizer(c, cat.tournament_id, viewer);
    if (cat.format === 'knockout') return drawKnockout(c, viewer, cat, { pairs: opts.pairs });
    if (cat.stage !== 'groups' && cat.stage !== 'knockout') throw conflict('WRONG_STAGE', 'Chỉ tạo nhánh khi đang ở vòng bảng');
    // Đã tạo nhánh → được tạo lại / sửa (tự động hoặc thủ công) khi chưa trận nào của nhánh có điểm hay đang gọi ra sân.
    const redraw = cat.stage === 'knockout';
    if (redraw) {
      const started = await c.query(
        `SELECT 1 FROM matches WHERE category_id = $1 AND stage = 'knockout' AND ${STARTED_SQL} LIMIT 1`, [categoryId],
      );
      if (started.rows[0]) throw conflict('KNOCKOUT_STARTED', 'Đã có trận của nhánh được nhập điểm, không thể tạo lại nhánh');
      await assertNoCalledMatch(c, `category_id = $1 AND stage = 'knockout'`, [categoryId]);
    }
    const standings = await groupStandings(c, categoryId);
    const pending = standings.filter((g) => !g.complete && !g.solo).map((g) => g.name);
    if (pending.length) throw conflict('GROUPS_NOT_FINISHED', `Bảng ${pending.join(', ')} chưa đánh xong`);
    let bracket;
    /** @type {number} */ let qualifiers;
    if (opts.pairs) {
      try {
        bracket = bracketFromPairs(opts.pairs);
      } catch (err) {
        if (err instanceof RangeError) throw unprocessable(err.message);
        throw err;
      }
      const picked = opts.pairs.flat().filter((x) => x !== null);
      const { rows: ok } = await c.query(
        'SELECT id FROM entries WHERE category_id = $1 AND disqualified_at IS NULL AND id = ANY($2::uuid[])', [categoryId, picked],
      );
      if (ok.length !== picked.length) throw unprocessable('Có đội không thuộc nội dung này hoặc đã bị truất quyền');
      qualifiers = picked.length;
      // Tranh 3–4 cần HAI trận bán kết đủ đội: có vòng bán kết, và nếu vòng đầu chính là bán kết thì không ô nào miễn đấu.
      const semisShort = opts.pairs.length < 2 || (opts.pairs.length === 2 && opts.pairs.some(([a, b]) => a === null || b === null));
      if (cat.third_place && semisShort) {
        throw conflict('THIRD_PLACE_NEEDS_SEMIFINALS', 'Tranh hạng Ba–Tư cần hai trận bán kết có đủ đội — thêm cặp hoặc bỏ ô miễn đấu ở bán kết');
      }
    } else {
      const seeds = selectGroupSeeds(standings, { advancePerGroup: cat.advance_per_group, thirdPlace: Boolean(cat.third_place) });
      if (seeds.length < 2) throw conflict('NOT_ENOUGH_QUALIFIERS', 'Cần ít nhất 2 đội vào vòng loại trực tiếp');
      if (cat.third_place && seeds.length < 4) {
        throw conflict('THIRD_PLACE_NEEDS_SEMIFINALS', 'Tranh hạng Ba–Tư cần hai trận bán kết có đủ đội (ít nhất 4 đội vào nhánh)');
      }
      bracket = buildBracket(seeds);
      qualifiers = seeds.length;
    }
    if (redraw) await c.query(`DELETE FROM matches WHERE category_id = $1 AND stage = 'knockout'`, [categoryId]);
    const { totalRounds, thirdPlaceId } = await insertBracket(c, cat, bracket);
    await c.query(`UPDATE categories SET stage = 'knockout' WHERE id = $1`, [categoryId]);
    await logEvent(c, cat.tournament_id, categoryId, viewer.id, redraw ? 'redraw' : 'knockout_create', {
      code: cat.code, qualifiers, rounds: totalRounds, thirdPlace: Boolean(thirdPlaceId),
      ...(opts.pairs ? { manual: true } : {}), ...(redraw ? { knockout: true } : {}),
    });
    return {
      redraw,
      qualifiers, rounds: totalRounds, matches: bracket.length + Number(Boolean(thirdPlaceId)),
      ...(thirdPlaceId ? { thirdPlaceId } : {}),
    };
  });
}

/**
 * Nhật ký thao tác BTC (mới nhất trước).
 * @param {Queryable} db @param {Viewer} viewer @param {string} tid
 */
async function listEvents(db, viewer, tid) {
  await requireOrganizer(db, tid, viewer);
  const { rows } = await db.query(
    `SELECT ev.id::text AS id, ev.action, ev.details, ev.created_at, u.full_name AS actor, c.code AS category_code
       FROM tournament_events ev JOIN users u ON u.id = ev.actor_user_id LEFT JOIN categories c ON c.id = ev.category_id
      WHERE ev.tournament_id = $1 ORDER BY ev.id DESC LIMIT 100`, [tid],
  );
  return rows;
}

// ───────────────────────────── Đọc (công khai) ─────────────────────────────

/**
 * Giải theo slug; giải draft chỉ BTC/admin xem được.
 * @param {Queryable} db @param {string} slug @param {Viewer|null} viewer
 */
async function getTournament(db, slug, viewer) {
  // Song song lấy thông tin giải + danh sách nội dung (giảm còn 1 RTT), rồi kiểm tra quyền xem trước khi trả.
  const [tRes, cRes] = await runQueries(db, [
    [`SELECT t.*, s.role AS staff_role FROM tournaments t
        LEFT JOIN tournament_staff s ON s.tournament_id = t.id AND s.user_id = $2::uuid
       WHERE t.slug = $1 AND t.deleted_at IS NULL`, [slug, viewer?.id ?? null]],
    [`SELECT c.*, (SELECT count(*)::int FROM entries e WHERE e.category_id = c.id) AS entry_count
        FROM categories c JOIN tournaments t ON t.id = c.tournament_id
       WHERE t.slug = $1 AND t.deleted_at IS NULL ORDER BY c.code`, [slug]],
  ]);
  const t = tRes.rows[0];
  if (!t) throw notFound('Không tìm thấy giải');
  const role = viewerRole(viewer, t.staff_role);
  if (t.status === 'draft' && role !== 'admin' && role !== 'organizer') throw notFound('Không tìm thấy giải');
  const { deleted_at: _deletedAt, deleted_by: _deletedBy, staff_role: _staffRole, ...info } = t;
  return { ...info, viewerRole: role, canDelete: canDelete(t, viewer), categories: cRes.rows };
}

/** @param {Queryable} db @param {Viewer|null} viewer */
async function listTournaments(db, viewer) {
  const isAdmin = viewer?.role === 'admin';
  // my_role: vai trò của người xem trong giải (BTC / trọng tài), null với khán giả.
  // is_referee: có nhiệm vụ trọng tài (vai trò referee, phụ trách một sân, hoặc được gán riêng một trận)
  //   → thanh điều hướng chỉ hiện mục "Trọng tài" cho những tài khoản này.
  const { rows } = await db.query(
    `SELECT t.id, t.slug, t.name, t.venue, t.starts_at, t.status,
            s.role AS my_role,
            ($2::uuid IS NOT NULL AND (
               s.role = 'referee'
               OR EXISTS (SELECT 1 FROM court_referees cr WHERE cr.tournament_id = t.id AND cr.user_id = $2::uuid)
               OR EXISTS (SELECT 1 FROM matches m WHERE m.tournament_id = t.id AND m.referee_user_id = $2::uuid)
            )) AS is_referee
       FROM tournaments t
       LEFT JOIN tournament_staff s ON s.tournament_id = t.id AND s.user_id = $2::uuid
      WHERE t.deleted_at IS NULL AND (t.status <> 'draft' OR $1::boolean OR s.user_id IS NOT NULL)
      ORDER BY t.starts_at DESC LIMIT 100`,
    [isAdmin, viewer?.id ?? null],
  );
  return rows.map((r) => ({ ...r, my_role: r.my_role ?? null, is_referee: Boolean(r.is_referee) }));
}

/**
 * Vai trò của người xem trong giải, từ vai trò hệ thống + dòng tournament_staff (giống roleIn nhưng không truy vấn).
 * @param {Viewer|null} viewer @param {string|null|undefined} staffRole
 */
function viewerRole(viewer, staffRole) {
  if (!viewer) return null;
  if (viewer.role === 'admin') return 'admin';
  return staffRole ?? null;
}

/**
 * Ném 404 nếu giải không có / đã xoá, hoặc là draft mà người xem không phải BTC/admin (không lộ sự tồn tại).
 * @param {{ status: string, deleted_at: unknown, staff_role: string|null }|undefined} t @param {Viewer|null} viewer
 */
function checkVisible(t, viewer) {
  if (!t || t.deleted_at) throw notFound('Không tìm thấy giải');
  if (t.status !== 'draft') return;
  const role = viewerRole(viewer, t.staff_role);
  if (role !== 'admin' && role !== 'organizer') throw notFound('Không tìm thấy giải');
}

/**
 * Ném 404 nếu giải là draft và viewer không phải BTC/admin (không lộ sự tồn tại). Một truy vấn.
 * @param {Queryable} db @param {string} tid @param {Viewer|null} viewer
 */
async function assertVisible(db, tid, viewer) {
  const { rows } = await db.query(
    `SELECT t.status, t.deleted_at, s.role AS staff_role FROM tournaments t
       LEFT JOIN tournament_staff s ON s.tournament_id = t.id AND s.user_id = $2::uuid
      WHERE t.id = $1`,
    [tid, viewer?.id ?? null],
  );
  checkVisible(rows[0], viewer);
}

/**
 * Như assertVisible nhưng đi từ nội dung thi đấu; trả id giải. Một truy vấn thay cho loadCategory + assertVisible.
 * @param {Queryable} db @param {string} categoryId @param {Viewer|null} viewer @returns {Promise<string>}
 */
async function assertCategoryVisible(db, categoryId, viewer) {
  const { rows } = await db.query(
    `SELECT c.tournament_id, t.status, t.deleted_at, s.role AS staff_role FROM categories c
       JOIN tournaments t ON t.id = c.tournament_id
       LEFT JOIN tournament_staff s ON s.tournament_id = t.id AND s.user_id = $2::uuid
      WHERE c.id = $1`,
    [categoryId, viewer?.id ?? null],
  );
  if (!rows[0]) throw notFound('Không tìm thấy nội dung thi đấu');
  checkVisible(rows[0], viewer);
  return rows[0].tournament_id;
}

/** @param {Queryable} db @param {string} categoryId @returns {Promise<string>} tournament id */
async function tournamentOfCategory(db, categoryId) {
  return (await loadCategory(db, categoryId)).tournament_id;
}

/** @param {Queryable} db @param {string} categoryId */
async function listEntries(db, categoryId) {
  const { rows } = await db.query(
    `SELECT e.id, e.player1_name, e.player2_name, e.club, e.draw_lot, e.disqualified_at, e.dq_reason,
            e.player1_athlete_id, e.player2_athlete_id,
            g.id AS group_id, g.name AS group_name, gm.position AS group_position, cat.code AS category_code,
            EXISTS (SELECT 1 FROM matches m WHERE e.id IN (m.entry_a_id, m.entry_b_id) AND ${STARTED_SQL}) AS has_played
       FROM entries e JOIN categories cat ON cat.id = e.category_id
       LEFT JOIN group_members gm ON gm.entry_id = e.id LEFT JOIN groups g ON g.id = gm.group_id
      WHERE e.category_id = $1
      ORDER BY g.sort_order NULLS LAST, gm.position NULLS LAST, e.draw_lot NULLS LAST, e.created_at, e.player1_name`,
    [categoryId],
  );
  return rows.map(({ category_code: catCode, ...e }) => ({
    ...e, name: entryLabel(e), code: entryCode(catCode, e.group_name, e.group_position),
  }));
}

/** @param {Queryable} db @param {Viewer} viewer @param {string} tid */
async function listStaff(db, viewer, tid) {
  await requireOrganizer(db, tid, viewer);
  const { rows } = await db.query(
    `SELECT s.user_id, s.role, u.full_name FROM tournament_staff s JOIN users u ON u.id = s.user_id
      WHERE s.tournament_id = $1 ORDER BY s.role, u.full_name`, [tid],
  );
  return rows;
}

/**
 * Tìm tài khoản đang hoạt động (để thêm BTC / trọng tài). Chỉ admin hoặc BTC của ít nhất 1 giải.
 * @param {Queryable} db @param {Viewer} viewer @param {string} q
 */
async function searchUsers(db, viewer, q) {
  if (viewer.role !== 'admin') {
    const r = await db.query(`SELECT 1 FROM tournament_staff WHERE user_id = $1 AND role = 'organizer' LIMIT 1`, [viewer.id]);
    if (!r.rows[0]) throw forbidden();
  }
  // Escape ký tự đại diện của LIKE để input người dùng chỉ là chuỗi thường.
  const pattern = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const { rows } = await db.query(
    `SELECT id, username, full_name, role FROM users
      WHERE disabled_at IS NULL AND (full_name ILIKE $1 OR username ILIKE $1)
        AND ($2::boolean OR role <> 'admin') -- BTC không cần (và không được liệt kê) tài khoản quản trị viên
      ORDER BY full_name LIMIT 20`, [pattern, viewer.role === 'admin'],
  );
  return rows;
}

module.exports = {
  tournamentStandings, assertVisible, assertCategoryVisible, tournamentOfCategory, listEntries, listStaff, searchUsers, listEvents,
  withTx, roleIn, requireOrganizer, logEvent, assertNoCalledMatch, assertTournamentOpen, logAutoOngoing, nameKey, participantKey, entryLabel, FINAL_STATUSES,
  createTournament, updateTournament, deleteTournament, restoreTournament, listDeletedTournaments, purgeDeletedTournaments, upsertStaff, removeStaff,
  drawGroups, groupStandings, generateKnockout,
  getTournament, listTournaments,
};
