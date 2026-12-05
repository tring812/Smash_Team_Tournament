'use strict';
/** Schema zod cho mọi body/query tại biên HTTP (zod v4). */
const { z } = require('zod');

const name = (max) => z.string().trim().min(1).max(max);
const score = z.number().int().min(0).max(60);
const reason = z.string().trim().min(3).max(300);
const password = z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(128);
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Tên đăng nhập 3–40 ký tự: chữ thường, số, . _ -');

const schemas = {
  login: z.object({
    username: z.string().trim().min(1).max(40),
    password: z.string().min(1).max(128),
  }),
  createUser: z.object({
    username,
    fullName: name(255),
    password,
    role: z.enum(['admin', 'user']).default('user'),
    // Thêm ngay làm trọng tài của các giải này (cùng giao dịch) — để tài khoản tạo ở trang Tài khoản
    // xuất hiện trong ô phân công trọng tài mà không phải vào Ban tổ chức thêm lần nữa.
    refereeTournamentIds: z.array(z.uuid()).max(50).optional(),
  }),
  updateUser: z.object({
    username: username.optional(), // chỉ đặt được cho tài khoản CHƯA có (user từ bản SSO cũ)
    fullName: name(255).optional(),
    role: z.enum(['admin', 'user']).optional(),
    password: password.optional(),
    disabled: z.boolean().optional(),
    refereeTournamentIds: z.array(z.uuid()).max(50).optional(),
  }).refine((o) => Object.values(o).some((v) => v !== undefined), { message: 'Không có gì để cập nhật' }),
  // Tài khoản trọng tài do BTC tạo trong trang quản trị giải (luôn là tài khoản thường).
  createReferee: z.object({ username, fullName: name(255), password }),
  updateReferee: z.object({
    fullName: name(255).optional(),
    password: password.optional(),
    disabled: z.boolean().optional(),
  }).refine((o) => Object.values(o).some((v) => v !== undefined), { message: 'Không có gì để cập nhật' }),
  changePassword: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }),
  uuidParam: z.uuid(),
  // GET /matches/:id?rallies=0 — màn hình trực tiếp (lịch, TV) không cần biên bản: bỏ truy vấn + giảm payload mỗi điểm.
  matchView: z.object({ rallies: z.enum(['0', '1']).optional() }),

  createTournament: z.object({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80),
    name: name(200).min(3),
    venue: z.string().trim().max(200).optional(),
    startsAt: z.iso.datetime({ offset: true }),
    courts: z.number().int().min(1).max(50).optional(),
    slotMinutes: z.number().int().min(5).max(240).optional(),
    maxCategoriesPerAthlete: z.number().int().min(1).max(20).nullable().optional(),
  }),
  updateTournament: z.object({
    name: name(200).min(3).optional(),
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80).optional(),
    venue: z.string().trim().max(200).optional(),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    courts: z.number().int().min(1).max(50).optional(),
    slotMinutes: z.number().int().min(5).max(240).optional(),
    restMinutes: z.number().int().min(0).max(60).optional(),
    // Số hiệu sân: phần tử i là tên sân i+1 ('' = dùng số sân).
    courtLabels: z.array(z.string().trim().max(10)).max(50).optional(),
    maxCategoriesPerAthlete: z.number().int().min(1).max(20).nullable().optional(),
    status: z.enum(['draft', 'published', 'ongoing', 'completed']).optional(),
  }),
  deleteTournament: z.object({ confirmSlug: z.string().max(80).optional(), force: z.boolean().optional() }),
  staff: z.object({ role: z.enum(['organizer', 'referee']) }),

  createCategory: z.object({
    code: z.string().regex(/^[A-Z0-9]{1,10}$/),
    name: name(100),
    isDoubles: z.boolean(),
    format: z.enum(['groups', 'knockout']).optional(),
    groupCount: z.number().int().min(1).max(32).optional(),
    advancePerGroup: z.number().int().min(1).max(4).optional(),
    thirdPlace: z.boolean().optional(),
    pointsToWin: z.number().int().min(5).max(50).optional(),
    maxPoints: z.number().int().min(5).max(60).optional(),
    gamesToWin: z.number().int().min(1).max(3).optional(),
  }),
  updateCategory: z.object({
    code: z.string().regex(/^[A-Z0-9]{1,10}$/).optional(),
    name: name(100).optional(),
    isDoubles: z.boolean().optional(),
    format: z.enum(['groups', 'knockout']).optional(),
    groupCount: z.number().int().min(1).max(32).optional(),
    advancePerGroup: z.number().int().min(1).max(4).optional(),
    thirdPlace: z.boolean().optional(),
    pointsToWin: z.number().int().min(5).max(50).optional(),
    maxPoints: z.number().int().min(5).max(60).optional(),
    gamesToWin: z.number().int().min(1).max(3).optional(),
  }).refine((o) => Object.values(o).some((v) => v !== undefined), { message: 'Không có gì để cập nhật' }),
  addEntries: z.object({
    entries: z.array(z.object({
      player1Name: name(120),
      player2Name: name(120).nullable().optional(),
      club: z.string().trim().max(120).optional(),
      rating: z.number().int().min(0).max(5000).nullable().optional(),
      seed: z.number().int().min(1).max(64).nullable().optional(),
      // Định danh VĐV (thẻ sinh viên / SĐT) — chuẩn hoá & kiểm tra kỹ ở athleteService.
      player1StudentId: z.string().trim().max(30).nullable().optional(),
      player1Phone: z.string().trim().max(30).nullable().optional(),
      // Email không dùng để định danh → sai định dạng thì athleteService bỏ qua, KHÔNG làm hỏng cả lô nhập.
      player1Email: z.string().trim().max(254).nullable().optional(),
      // true = người KHÁC dù trùng tên với hồ sơ đã có (BTC xác nhận ở bước xem trước khi nhập).
      player1NewAthlete: z.boolean().optional(),
      player2StudentId: z.string().trim().max(30).nullable().optional(),
      player2Phone: z.string().trim().max(30).nullable().optional(),
      player2Email: z.string().trim().max(254).nullable().optional(),
      player2NewAthlete: z.boolean().optional(),
    })).min(1).max(256),
  }),
  // Lưới lịch sân: thêm khung (sau một khung / lúc startAt / nối cuối lịch), sửa khung, đặt trận vào ô.
  createSlots: z.object({
    afterSlotId: z.uuid().optional(),
    startAt: z.iso.datetime({ offset: true }).optional(),
    count: z.number().int().min(1).max(60).default(1),
    minutes: z.number().int().min(5).max(240),
    kind: z.enum(['play', 'break']).default('play'),
    label: z.string().trim().max(60).nullable().optional(),
  }).refine((o) => !(o.afterSlotId && o.startAt), { message: 'Chọn chèn sau một khung HOẶC giờ bắt đầu, không cả hai' }),
  updateSlot: z.object({
    startAt: z.iso.datetime({ offset: true }).optional(),
    minutes: z.number().int().min(5).max(240).optional(),
    kind: z.enum(['play', 'break']).optional(),
    label: z.string().trim().max(60).nullable().optional(),
  }).refine((o) => Object.values(o).some((v) => v !== undefined), { message: 'Không có gì để cập nhật' }),
  // Chọn nhiều trận trên lưới: gỡ khỏi lịch / rút về hàng chờ, cả lô một giao dịch.
  // Logo: ảnh raster đã thu nhỏ trên trình duyệt, gửi dạng data URL (vừa giới hạn body 64 KB của API).
  sponsor: z.object({
    name: name(80),
    logo: z.string().max(60000, 'Logo quá lớn — chọn ảnh nhỏ hơn').regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Logo phải là ảnh PNG, JPEG hoặc WebP'),
  }),
  sponsorOrder: z.object({ ids: z.array(z.uuid()).max(12) }),
  bulkMatches: z.object({ action: z.enum(['unplace', 'uncall']), matchIds: z.array(z.uuid()).min(1).max(100) }),
  placeMatch: z.object({
    slotId: z.uuid().nullable(),
    court: z.number().int().min(1).max(50).optional(),
  }).refine((o) => o.slotId === null || o.court !== undefined, { message: 'Chọn sân' }),
  disqualify: z.object({ reason }),
  disqualifyAthlete: z.discriminatedUnion('scope', [
    z.object({ scope: z.literal('category'), categoryId: z.uuid(), reason }),
    z.object({ scope: z.literal('tournament'), reason }),
  ]),
  swap: z.object({ entryA: z.uuid(), entryB: z.uuid() }),
  renameGroup: z.object({ name: z.string().trim().min(1).max(20) }),
  updateEntry: z.object({
    player1Name: name(120),
    player2Name: name(120).nullable().optional(),
    club: z.string().trim().max(120).optional(),
  }),
  devLogin: z.object({
    name: name(100).default('Admin Dev'),
    role: z.enum(['admin', 'user']).default('admin'),
  }),

  startMatch: z.object({ version: z.number().int().min(1) }),
  score: z.object({
    action: z.enum(['save', 'finish', 'walkover']),
    version: z.number().int().min(1),
    games: z.array(z.tuple([score, score])).max(5).optional(),
    walkoverWinner: z.enum(['a', 'b']).optional(),
  }),
  reopenMatch: z.object({ reason: reason.optional() }),
  correctResult: z.discriminatedUnion('action', [
    z.object({ action: z.literal('finish'), version: z.number().int().min(1), reason, games: z.array(z.tuple([score, score])).min(1).max(5) }),
    z.object({ action: z.literal('walkover'), version: z.number().int().min(1), reason, walkoverWinner: z.enum(['a', 'b']) }),
  ]),
  // Biên bản: ô VĐV a1/a2/b1/b2; expectedSeq = seq của sự kiện sắp thêm (chống 2 máy cùng bấm).
  rally: z.object({
    type: z.enum(['start', 'point', 'fix_server']),
    side: z.enum(['a', 'b']).optional(),
    server: z.enum(['a1', 'a2', 'b1', 'b2']).optional(),
    receiver: z.enum(['a1', 'a2', 'b1', 'b2']).optional(),
    expectedSeq: z.number().int().min(1).max(10_000),
  }),
  rallyUndo: z.object({ expectedSeq: z.coerce.number().int().min(1).max(10_000) }),
  // none: true = "Chưa có trọng tài" (không theo trọng tài sân, chỉ BTC nhập điểm); khi đó refereeUserId phải là null.
  // force: true = BTC đã xác nhận đổi người chấm của trận đang đánh (không thì 409 REFEREE_LOCKED).
  referee: z.object({ refereeUserId: z.uuid().nullable(), none: z.boolean().optional(), force: z.boolean().optional() })
    .refine((b) => !(b.none && b.refereeUserId), { message: 'Chọn "Chưa có trọng tài" thì không gửi kèm trọng tài' }),
  courtReferee: z.object({ refereeUserId: z.uuid().nullable(), move: z.boolean().optional() }),
  noShow: z.object({ side: z.enum(['a', 'b', 'both']) }),
  callMatch: z.object({ court: z.number().int().min(1).max(50), refereeUserId: z.uuid().nullable().optional() }),
  roundRules: z.object({
    // stage 'group' = vòng bảng; 'knockout' + fromEnd (1 = chung kết, 2 = bán kết, 3 = tứ kết…), fromEnd null = mọi vòng loại.
    rules: z.array(z.object({
      stage: z.enum(['group', 'knockout']),
      fromEnd: z.union([z.number().int().min(1).max(6), z.literal('third')]).nullable().optional(),
      pointsToWin: z.number().int().min(5).max(50),
      maxPoints: z.number().int().min(5).max(60),
      gamesToWin: z.number().int().min(1).max(3),
    })).max(9),
  }),
  // Nhánh thủ công: các cặp vòng đầu theo thứ tự trên nhánh, null = miễn đấu. Bỏ trống = xếp tự động theo bảng.
  knockout: z.object({
    pairs: z.array(z.tuple([z.uuid().nullable(), z.uuid().nullable()])).min(1).max(32).optional(),
  }),
  draw: z.object({
    // Bảng có sẵn (từ file / lễ bốc thăm). Bỏ trống = bốc thăm ngẫu nhiên.
    groups: z.array(z.object({ name: z.string().trim().min(1).max(20), entryIds: z.array(z.uuid()).min(1).max(64) })).min(1).max(32).optional(),
  }),
  updateAthlete: z.object({
    fullName: name(120).optional(),
    studentId: z.string().trim().max(30).nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    email: z.email().max(254).nullable().optional().or(z.literal('')),
    club: z.string().trim().max(120).optional(),
    /** Tài khoản trọng tài / BTC của giải mà VĐV này cũng là (null = bỏ gắn). */
    userId: z.uuid().nullable().optional(),
  }).refine((o) => Object.values(o).some((v) => v !== undefined), { message: 'Không có gì để cập nhật' }),
  // Chỉ đổi sân. Đổi giờ đi qua lưới ô (PUT /matches/:id/placement) để trận không "lơ lửng" ngoài lưới.
  moveMatch: z.strictObject({
    court: z.number().int().min(1).max(50).nullable(),
  }),
  courtParam: z.coerce.number().int().min(1).max(50),

  matchFilter: z.object({
    court: z.coerce.number().int().min(1).max(50).optional(),
    status: z.enum(['pending', 'scheduled', 'live', 'finished', 'walkover', 'bye']).optional(),
    categoryId: z.uuid().optional(),
  }),
  userSearch: z.object({ q: z.string().trim().min(1).max(60) }),
  userList: z.object({ q: z.string().trim().max(60).optional() }),
};

module.exports = { schemas };
