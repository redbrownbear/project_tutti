import { z } from 'zod';
import { unlinkSocial } from '../auth/social.js';
import type { App, AppDeps } from '../../lib/context.js';
import { idParam, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { YMD } from '../../lib/kst.js';
import { requireUser } from '../auth/middleware.js';
import { getMyReferral } from '../referrals/service.js';
import { favoriteIds, listFavorites, setFavorite } from './favorites.js';
import { deleteMyFile, listMyFiles } from './files.js';
import { getNotificationSettings, listNotifications, markNotificationsRead, updateNotificationSettings } from './notifications.js';
import { listMyPayments } from './payments.js';
import { confirmAge, getMyProfile, markTutorialSeen, updateMyProfile, withdraw } from './service.js';
import { REPORT_TARGETS, createInquiry, createReport, listFaqs, listMyInquiries } from './support.js';

const tag = z.string().trim().min(1).max(30);
// 생년월일: 달력에 있는 날짜만(2월 30일 등은 거절)
const day = z
  .string()
  .regex(YMD, '생년월일을 확인해 주세요.')
  .refine((v) => {
    const t = Date.parse(`${v}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
  }, '생년월일을 확인해 주세요.');
const customerBody = z
  .object({
    joinedBy: z.enum(['self', 'guardian']),
    birthDate: day,
    guardianName: z.string().trim().max(50).nullable().optional(),
    // 하이픈 · 띄어쓰기는 빼고 저장한다. 해외 번호는 +국가번호로
    phone: z
      .string()
      .trim()
      .max(30)
      .transform((s) => s.replace(/[^0-9+]/g, ''))
      .pipe(z.string().regex(/^(01[0-9]{8,9}|\+[0-9]{8,15})$/, '휴대폰 번호를 확인해 주세요.')),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email('이메일을 확인해 주세요.')),
    guardianConsent: z.literal(true).optional(),
  })
  .strict();
const musicStyleBody = z.object({ music: z.array(tag).max(10), wants: z.array(tag).max(10), other: z.string().trim().max(30) }).strict();
const profileBody = z
  .object({
    displayName: z.string().trim().min(1).max(50).optional(),
    // 연락받을 이메일. 카카오 · 네이버가 주지 않았거나 바꾸고 싶을 때 직접 넣는다. null이면 지운다
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()).nullable().optional(),
    englishName: z.string().trim().min(1).max(50).nullable().optional(),
    nickname: z.string().trim().min(1).max(30).nullable().optional(),
    customer: customerBody.optional(),
    musicStyle: musicStyleBody.nullable().optional(),
    categoryIds: z.array(z.string().regex(UUID)).max(10).optional(),
    goals: z.array(tag).max(10).optional(),
    level: tag.nullable().optional(),
    genre: z.enum(['classical', 'popular', 'gugak']).nullable().optional(),
    levels: z.partialRecord(z.enum(['major', 'hobby', 'hadv']), tag).nullable().optional(),
    methods: z.array(z.enum(['comment', 'online', 'offline'])).max(3).optional(),
    region: z.string().trim().min(1).max(20).nullable().optional(),
    onboarded: z.literal(true).optional(),
  })
  .strict();
const tutorialBody = z.object({ role: z.enum(['student', 'teacher']) }).strict();
const ageBody = z.object({ birthYear: z.number().int(), guardianConsent: z.boolean().optional() }).strict();
const withdrawBody = z.object({ reason: z.string().trim().max(500).optional() }).strict();
const readBodySchema = z.object({ ids: z.array(z.string().regex(UUID)).min(1).max(100).optional() }).strict();
const settingsBody = z
  .object({ browser: z.boolean(), alimtalk: z.boolean(), marketing: z.boolean(), night: z.boolean() })
  .partial()
  .strict();
const inquiryBody = z
  .object({
    // suggestion = 건의하기(화면 구석의 작은 단추). 1:1 문의와 같은 표에 분류로만 나눈다
    category: z.enum(['order', 'payment', 'account', 'teacher', 'etc', 'suggestion']),
    title: z.string().trim().min(1).max(100),
    body: z.string().trim().min(1).max(3000),
    orderId: z.string().regex(UUID).optional(),
  })
  .strict();
const reportBody = z
  .object({
    targetType: z.enum(REPORT_TARGETS),
    targetId: z.string().regex(UUID),
    reason: z.string().trim().min(1).max(100),
    detail: z.string().trim().max(2000).optional(),
  })
  .strict();

/** 마이 페이지 · 고객센터. FAQ만 로그인 없이 본다. */
export function registerMeRoutes(app: App, deps: AppDeps) {
  app.get('/faqs', async (c) => c.json({ faqs: await listFaqs(deps.db) }));

  app.use('/me', requireUser(deps));
  app.use('/me/*', requireUser(deps));
  app.use('/reports', requireUser(deps));
  const me = (c: { get(k: 'user'): { id: string } }) => c.get('user').id;

  app.get('/me', async (c) => c.json({ profile: await getMyProfile(deps.db, me(c)) }));
  app.patch('/me', async (c) => c.json({ profile: await updateMyProfile(deps.db, me(c), await readBody(c, profileBody)) }));
  // 가입 정보: 태어난 해 · 법정대리인 동의(만 14세 미만일 수 있으면 필수)
  app.post('/me/tutorial', async (c) => c.json({ profile: await markTutorialSeen(deps.db, me(c), (await readBody(c, tutorialBody)).role) }));
  app.put('/me/age', async (c) => c.json({ age: await confirmAge(deps.db, me(c), await readBody(c, ageBody)) }));
  app.delete('/me', async (c) => {
    const { reason } = await readBody(c, withdrawBody);
    const { firebaseUid } = await withdraw(deps.db, me(c), reason);
    await unlinkSocial(deps.socialLogin, firebaseUid);
    return c.json({ status: 'deleted' });
  });

  // 친구 초대 · 추천 보상: 내 코드(처음 볼 때 만든다) · 추천한 선생님 수 · 보상 합계 · 이벤트 기간
  app.get('/me/referral', async (c) => c.json({ referral: await getMyReferral(deps.db, me(c)) }));

  app.get('/me/payments', async (c) =>
    c.json(await listMyPayments(deps.db, me(c), parseLimit(c.req.query('limit')), parseCursor(c.req.query('cursor')))),
  );

  app.get('/me/favorites', async (c) => c.json({ experts: await listFavorites(deps.db, me(c)) }));
  app.get('/me/favorites/ids', async (c) => c.json({ ids: await favoriteIds(deps.db, me(c)) }));
  app.put('/me/favorites/:expertId', async (c) =>
    c.json(await setFavorite(deps.db, me(c), idParam(c, '선생님이 없어요.', 'expertId'), true)),
  );
  app.delete('/me/favorites/:expertId', async (c) =>
    c.json(await setFavorite(deps.db, me(c), idParam(c, '선생님이 없어요.', 'expertId'), false)),
  );

  app.get('/me/notifications', async (c) =>
    c.json(await listNotifications(deps.db, me(c), parseLimit(c.req.query('limit')), parseCursor(c.req.query('cursor')))),
  );
  app.post('/me/notifications/read', async (c) => {
    const { ids } = await readBody(c, readBodySchema);
    return c.json(await markNotificationsRead(deps.db, me(c), ids));
  });
  app.get('/me/notification-settings', async (c) => c.json({ settings: await getNotificationSettings(deps.db, me(c)) }));
  app.put('/me/notification-settings', async (c) =>
    c.json({ settings: await updateNotificationSettings(deps.db, me(c), await readBody(c, settingsBody)) }),
  );

  app.get('/me/files', async (c) => c.json({ files: await listMyFiles(deps.db, me(c)) }));
  app.delete('/me/files/:id', async (c) =>
    c.json(await deleteMyFile(deps.db, deps.storage, me(c), idParam(c, '파일이 없어요.'))),
  );

  app.get('/me/inquiries', async (c) => c.json({ inquiries: await listMyInquiries(deps.db, me(c)) }));
  app.post('/me/inquiries', async (c) => c.json({ inquiry: await createInquiry(deps.db, me(c), await readBody(c, inquiryBody)) }, 201));

  app.post('/reports', async (c) => c.json({ report: await createReport(deps.db, me(c), await readBody(c, reportBody)) }, 201));
}
