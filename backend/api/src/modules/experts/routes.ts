import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import type { MiddlewareHandler } from 'hono';
import type { App, AppDeps, AppEnv } from '../../lib/context.js';
import { BadRequest, fail, idParam, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { sendThumb } from '../../lib/thumbs.js';
import { requireUser } from '../auth/middleware.js';
import { listExpertReviews } from '../reviews/service.js';
import { getIntake, setIntake } from './intake.js';
import { SPECIALTIES, TEACH_AGES, profileFieldsBody } from './profileFields.js';
import { studentViewSchema } from './studentView.js';
import { ANON_REASONS, cancelAnonymity, getAnonymity, listAnonymityRequests, requestAnonymity, reviewAnonymity, revokeAnonymity } from './anonymity.js';
import { listCareerEdits, reviewCareerEdit } from './careerReview.js';
import { CAREER_LINE_STATUSES, listCareerLines, reviewCareerLine } from './careerLine.js';
import type { AnonReason, AnonStatus } from './anonymity.js';
import { setBusiness } from './business.js';
import { payoutAccountOpen, selfSettlementEnabled } from '../settlements/tax.js';
import { reviewExpert } from './review.js';
import { deleteDraft, getContact, getDraft, getSetupState, publicPhotoPath, saveDraft, setContact, setPhoto } from './onboarding.js';
import { createProfile, getOwnProfile, getPublicExpert, preregistrationOpen, submitProfile, updateProfile } from './service.js';
import { CAREER_FLAGS, EXPERT_SORTS, FIT_LEVELS, FIT_MODES, SEGMENTS, getPublicExpertDetail, listExpertCategoryCounts, listOfflineRegions, listPublicExperts } from './search.js';
import type { ExpertFilters } from './search.js';

const profileBody = z
  .object({
    displayName: z.string().trim().min(1).max(30).optional(),
    headline: z.string().trim().max(100).optional(),
    bio: z.string().trim().max(2000).optional(),
    categoryIds: z.array(z.string().regex(UUID)).max(10).optional(),
    referralCode: z.string().trim().min(1).max(32).optional(),
    gender: z.enum(['female', 'male']).nullable().optional(),
    birthYear: z.number().int().min(1900).max(2100).nullable().optional(),
    landingPhoto: z.boolean().optional(),
    ...profileFieldsBody,
    studentView: studentViewSchema.nullable().optional(),
  })
  .strict();

const anonBody = z
  .object({
    reason: z.enum(Object.keys(ANON_REASONS) as [AnonReason, ...AnonReason[]]),
    detail: z.string().trim().min(10, '사유를 10자 이상 적어 주세요.').max(300),
    fileId: z.string().regex(UUID).optional(),
    agree: z.literal(true),
  })
  .strict();
const anonReviewBody = z.object({ approve: z.boolean(), note: z.string().trim().max(300).optional() }).strict();
const anonRevokeBody = z.object({ note: z.string().trim().min(1, '되돌리는 이유를 적어 주세요.').max(300) }).strict();
const careerLineReviewBody = z
  .object({ action: z.enum(['verify', 'fix']), careerLine: z.string().min(1).max(100), note: z.string().trim().max(300).optional() })
  .strict();

const careerEditReviewBody = z.object({ approve: z.boolean(), requestedAt: z.string().min(1).max(40), note: z.string().trim().max(300).optional() }).strict();

/** 관리자: 이름 가리기 신청 목록 · 승인 · 반려. /admin/* 미들웨어 뒤에서 등록 */
export function registerAdminAnonymityRoutes(app: App, deps: AppDeps) {
  app.get('/admin/anonymity-requests', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!['pending', 'approved', 'rejected', 'revoked'].includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ requests: await listAnonymityRequests(deps.db, status as AnonStatus) });
  });
  // 증빙 파일은 운영팀만 5분짜리 주소로 본다
  app.get('/admin/experts/:id/anonymity/file', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    if (!deps.storage) return fail(c, 503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const m = (
      await deps.db.query<{ storage_path: string; status: string }>(
        'select m.storage_path, m.status from expert_profiles p join media_files m on m.id = p.anon_file_id where p.user_id = $1',
        [id],
      )
    ).rows[0];
    if (!m || m.status !== 'uploaded') return fail(c, 404, 'not_found', '증빙 파일이 없어요.');
    await audit(deps.db, { actorId: c.get('user').id, action: 'anonymity.open_file', targetType: 'expert_profile', targetId: id });
    return c.json({ url: await deps.storage.createDownloadUrl(m.storage_path, { expiresInSec: 300 }), expiresInSec: 300 });
  });
  // 가입 때 올린 프로필 사진: 운영팀은 심사 중에도 5분짜리 주소로 본다
  app.get('/admin/experts/:id/photo', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    if (!deps.storage) return fail(c, 503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const m = (
      await deps.db.query<{ storage_path: string; status: string }>(
        'select m.storage_path, m.status from expert_profiles p join media_files m on m.id = p.photo_file_id where p.user_id = $1',
        [id],
      )
    ).rows[0];
    if (!m || m.status !== 'uploaded') return fail(c, 404, 'not_found', '사진이 없어요.');
    return c.json({ url: await deps.storage.createDownloadUrl(m.storage_path, { expiresInSec: 300 }), expiresInSec: 300 });
  });
  // 사업자등록증 파일도 운영팀만 5분짜리 주소로 본다
  app.get('/admin/experts/:id/business/file', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    if (!deps.storage) return fail(c, 503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const m = (
      await deps.db.query<{ storage_path: string; status: string }>(
        'select m.storage_path, m.status from expert_profiles p join media_files m on m.id = p.biz_file_id where p.user_id = $1',
        [id],
      )
    ).rows[0];
    if (!m || m.status !== 'uploaded') return fail(c, 404, 'not_found', '사업자등록증 파일이 없어요.');
    await audit(deps.db, { actorId: c.get('user').id, action: 'business.open_file', targetType: 'expert_profile', targetId: id });
    return c.json({ url: await deps.storage.createDownloadUrl(m.storage_path, { expiresInSec: 300 }), expiresInSec: 300 });
  });
  app.post('/admin/experts/:id/anonymity', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    const body = await readBody(c, anonReviewBody);
    return c.json({ anonymity: await reviewAnonymity(deps.db, c.get('user').id, id, body) });
  });
  app.post('/admin/experts/:id/anonymity/revoke', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    const body = await readBody(c, anonRevokeBody);
    return c.json({ anonymity: await revokeAnonymity(deps.db, c.get('user').id, id, body.note) });
  });
  // 대표 경력 한 줄 확인(admin v7 "악보마켓 표시")
  app.get('/admin/career-lines', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(CAREER_LINE_STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ careerLines: await listCareerLines(deps.db, status as (typeof CAREER_LINE_STATUSES)[number]) });
  });
  // 승인된 뒤 고친 학력 · 경력 확인(웹 시안 v17)
  app.get('/admin/career-edits', async (c) => {
    const expertId = c.req.query('expertId');
    if (expertId && !UUID.test(expertId)) throw new BadRequest('expertId가 올바르지 않아요.');
    return c.json({ edits: await listCareerEdits(deps.db, expertId) });
  });
  app.post('/admin/experts/:id/career-edit', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    await reviewCareerEdit(deps.db, c.get('user').id, id, await readBody(c, careerEditReviewBody));
    return c.json({ ok: true });
  });
  app.post('/admin/experts/:id/career-line', async (c) => {
    const id = idParam(c, '전문가가 없어요.');
    const body = await readBody(c, careerLineReviewBody);
    await reviewCareerLine(deps.db, c.get('user').id, id, body);
    return c.json({ ok: true });
  });
}

const businessBody = z
  .object({
    number: z.string().trim().regex(/^[0-9]{3}-?[0-9]{2}-?[0-9]{5}$/, '사업자등록번호 10자리를 넣어 주세요.'),
    name: z.string().trim().min(1).max(100),
    owner: z.string().trim().min(1).max(50),
    fileId: z.string().regex(UUID),
  })
  .strict();

const intakeBody = z
  .object({ weeklyLimit: z.number().int().min(1).max(1000).nullable().optional(), paused: z.boolean().optional() })
  .strict();

/** 내 전문가 프로필 — 상태와 관계없이 본인만 본다. `/experts/:id`보다 먼저 등록한다. */
export function registerExpertProfileRoutes(app: App, deps: AppDeps) {
  app.use('/experts/profile', requireUser(deps));
  app.use('/experts/profile/*', requireUser(deps));

  app.get('/experts/profile', async (c) => {
    const profile = await getOwnProfile(deps.db, c.get('user').id);
    // 선생님 가입 화면의 사전 등록 안내용(출시 전이면 true)
    const extra = {
      preregistrationOpen: await preregistrationOpen(deps.db),
      // 승인된 선생님만: 시작 준비(상품 · 정산 계좌)를 마쳤는지
      // 정산 계좌 등록 창구가 없는 환경(지급대행 키 없음 · 정책 payout_account_open 꺼짐)에서는 계좌 없이도 열린다(accountAvailable false)
      ...(profile?.status === 'approved'
        ? {
            setup: {
              ...(await getSetupState(deps.db, c.get('user').id)),
              accountAvailable:
                (await payoutAccountOpen(deps.db)) &&
                ((await selfSettlementEnabled(deps.db)) ? !!deps.bankPayout : !!(deps.paypleHub || deps.payouts)),
            },
          }
        : {}),
    };
    // 아직 선생님 가입 전이면 오류가 아니라 profile: null(모든 화면이 로그인할 때마다 부르므로)
    return c.json({ profile: profile ?? null, ...extra });
  });

  app.post('/experts/profile', async (c) => {
    const input = await readBody(c, profileBody);
    return c.json({ profile: await createProfile(deps.db, c.get('user').id, input) }, 201);
  });

  app.patch('/experts/profile', async (c) => {
    const input = await readBody(c, profileBody);
    return c.json({ profile: await updateProfile(deps.db, c.get('user').id, input) });
  });

  // 사업자 정보(토스 입점 조건): 사업자등록번호 · 상호 · 대표자 · 사업자등록증 파일(verification으로 올린 것)
  app.put('/experts/profile/business', async (c) => {
    const body = await readBody(c, businessBody);
    return c.json({ business: await setBusiness(deps.db, c.get('user').id, body) });
  });

  // 공개 설정 · 이름 가리기(앱 v14): 신청 · 철회/끄기
  app.get('/experts/profile/anonymity', async (c) => c.json({ anonymity: await getAnonymity(deps.db, c.get('user').id) }));
  app.post('/experts/profile/anonymity', async (c) => {
    const body = await readBody(c, anonBody);
    return c.json({ anonymity: await requestAnonymity(deps.db, c.get('user').id, body) }, 201);
  });
  app.delete('/experts/profile/anonymity', async (c) => c.json({ anonymity: await cancelAnonymity(deps.db, c.get('user').id) }));

  // 접수 설정: 주간 한도(null = 없음) · 잠시 멈춤
  app.get('/experts/profile/intake', async (c) => {
    const intake = await getIntake(deps.db, c.get('user').id);
    if (!intake) return fail(c, 404, 'not_found', '전문가 프로필이 없어요.');
    return c.json({ intake });
  });
  app.put('/experts/profile/intake', async (c) => {
    const input = await readBody(c, intakeBody);
    return c.json({ intake: await setIntake(deps.db, c.get('user').id, input) });
  });

  // 선생님 가입 v15: 연락처(학생에게 안 보임) · 임시저장
  app.get('/experts/profile/onboarding', async (c) => {
    const uid = c.get('user').id;
    return c.json({ contact: await getContact(deps.db, uid), draft: await getDraft(deps.db, uid) });
  });
  app.put('/experts/profile/contact', async (c) => {
    const body = await readBody(
      c,
      z.object({ phone: z.string().trim().min(9).max(20), email: z.email().max(200), emailPublic: z.boolean().optional() }).strict(),
    );
    return c.json({ contact: await setContact(deps.db, c.get('user').id, body) });
  });
  app.put('/experts/profile/photo', async (c) => {
    const { fileId } = await readBody(c, z.object({ fileId: z.string().regex(UUID).nullable() }).strict());
    return c.json(await setPhoto(deps.db, c.get('user').id, fileId));
  });
  app.put('/experts/profile/onboarding/draft', async (c) => {
    const raw = await c.req.text();
    if (raw.length > 100_000) throw new BadRequest('임시저장 내용이 너무 길어요.');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new BadRequest('형식이 올바르지 않아요.');
    }
    const body = z.object({ step: z.number().int().min(0).max(20), data: z.record(z.string(), z.unknown()) }).strict().safeParse(parsed);
    if (!body.success) throw new BadRequest('형식이 올바르지 않아요.');
    return c.json({ draft: await saveDraft(deps.db, c.get('user').id, body.data.step, body.data.data) });
  });
  app.delete('/experts/profile/onboarding/draft', async (c) => {
    await deleteDraft(deps.db, c.get('user').id);
    return c.json({ ok: true });
  });

  app.post('/experts/profile/submit', async (c) => {
    const uid = c.get('user').id;
    const profile = await submitProfile(deps.db, uid);
    // PG 심사용 테스트 선생님(허용 목록 · 비밀번호 로그인)은 바로 승인한다. 기록은 본인을 처리자로 남긴다
    const token = c.get('token');
    const email = token.email?.toLowerCase() ?? '';
    const listed = (xs: string[] | undefined) => (xs ?? []).some((e) => e.toLowerCase() === email);
    if (email && token.signInProvider === 'password' && listed(deps.testAutoApproveEmails) && listed(deps.testLoginEmails)) {
      await reviewExpert(deps.db, uid, uid, { approve: true, note: 'PG 심사용 테스트 계정 자동 승인' });
      return c.json({ profile: await getOwnProfile(deps.db, uid) });
    }
    return c.json({ profile });
  });
}

/** 쉼표로 여러 값 */
const csvOf = <T extends z.ZodType>(item: T) =>
  z
    .string()
    .transform((v) => [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))] as unknown[])
    .pipe(z.array(item).min(1).max(20))
    .optional();

const filtersQuery = z
  .object({
    q: z.string().trim().min(1).max(60).optional(),
    schoolId: z.string().regex(UUID).optional(),
    relation: z.enum(['alumni', 'teaching']).optional(),
    gender: z.enum(['female', 'male']).optional(),
    ageBand: z.coerce.number().int().min(10).max(90).multipleOf(10).optional(),
    professor: z.enum(['1']).optional(),
    verified: z.enum(['1']).optional(),
    sort: z.enum(EXPERT_SORTS).optional(),
    genre: z.enum(['classical', 'popular', 'gugak']).optional(),
    goal: z.enum(['major', 'hobby', 'hadv']).optional(),
    teachAge: z.enum(TEACH_AGES).optional(),
    // 앱 v14 필터 시트(모두 기본 무관): 최종 학위(이상) · 경력(쉼표, 모두 만족) · 레슨 방식(쉼표, 모두 가능) · 코멘트 가격대
    degree: z.enum(['un', 'ms', 'dr']).optional(),
    career: csvOf(z.enum(CAREER_FLAGS)),
    method: csvOf(z.enum(FIT_MODES)),
    priceMin: z.coerce.number().int().min(0).max(10_000_000).optional(),
    priceMax: z.coerce.number().int().min(0).max(10_000_000).optional(),
    segment: z.enum(SEGMENTS).optional(),
    // 웹 v17 필터(모두 쉼표로 여러 개, 하나라도 맞으면)
    specialties: csvOf(z.enum(SPECIALTIES)),
    degrees: csvOf(z.enum(['un', 'ms', 'dr'])),
    careerAny: csvOf(z.enum(CAREER_FLAGS)),
    ageBands: csvOf(z.coerce.number().int().min(10).max(90).multipleOf(10)),
    stages: csvOf(z.string().max(20)),
    learnerAges: csvOf(z.enum(TEACH_AGES)),
    styles: csvOf(z.string().max(30)),
    sido: z.string().trim().min(1).max(20).optional(),
    sigungu: z.string().trim().min(1).max(20).optional(),
    favorites: z.enum(['1']).optional(),
    // 맞춤 추천 3문항(모두 선택): 단계 · 곡(30자) · 방식(쉼표로 여러 개)
    level: z.enum(FIT_LEVELS).optional(),
    piece: z.string().trim().min(1).max(30).optional(),
    modes: csvOf(z.enum(FIT_MODES)),
  })
  .strict();
const FILTER_KEYS = [
  'q', 'schoolId', 'relation', 'gender', 'ageBand', 'professor', 'verified', 'sort', 'genre',
  'goal', 'segment', 'sido', 'sigungu', 'favorites', 'level', 'piece', 'modes',
  'degree', 'career', 'method', 'priceMin', 'priceMax', 'teachAge',
  'specialties', 'degrees', 'careerAny', 'ageBands', 'stages', 'learnerAges', 'styles',
] as const;
function filtersFrom(get: (k: string) => string | undefined, userId: string | undefined): ExpertFilters {
  const raw = Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k) || undefined]).filter(([, v]) => v !== undefined));
  const r = filtersQuery.safeParse(raw);
  if (!r.success) throw new BadRequest('검색 조건이 올바르지 않아요.');
  const f = r.data;
  return {
    q: f.q,
    schoolId: f.schoolId,
    relation: f.relation,
    gender: f.gender,
    ageBand: f.ageBand,
    professorOnly: f.professor === '1',
    verifiedOnly: f.verified === '1',
    sort: f.sort,
    genre: f.genre,
    goal: f.goal,
    teachAge: f.teachAge,
    segment: f.segment,
    sido: f.sido,
    sigungu: f.sido ? f.sigungu : undefined,
    favoritesOf: f.favorites === '1' ? userId : undefined,
    degree: f.degree,
    career: f.career,
    methods: f.method,
    specialties: f.specialties,
    degrees: f.degrees,
    careerAny: f.careerAny,
    ageBands: f.ageBands,
    stages: f.stages,
    learnerAges: f.learnerAges,
    styles: f.styles,
    priceMin: f.priceMin,
    priceMax: f.priceMax,
    fit: f.level || f.piece || f.modes ? { level: f.level, piece: f.piece, modes: f.modes } : undefined,
  };
}

/** 공개 전문가 목록 · 상세 — 승인된 전문가만, 로그인 없이 볼 수 있다. */
export function registerPublicExpertRoutes(app: App, deps: AppDeps) {
  // 찜한 선생님만(favorites=1)은 로그인한 사용자 기준 — 그때만 토큰을 확인한다
  const loginForFavorites: MiddlewareHandler<AppEnv> = async (c, next) =>
    c.req.query('favorites') === '1' ? requireUser(deps)(c, next) : next();
  app.get('/experts', loginForFavorites, async (c) => {
    const categoryId = c.req.query('categoryId');
    if (categoryId !== undefined && !UUID.test(categoryId)) throw new BadRequest('categoryId가 올바르지 않아요.');
    const limit = parseLimit(c.req.query('limit'));
    const cursor = parseCursor(c.req.query('cursor'));
    const userId = c.get('user')?.id as string | undefined;
    const rawOffset = c.req.query('offset');
    const offset = rawOffset === undefined ? undefined : Number(rawOffset);
    if (offset !== undefined && (!Number.isInteger(offset) || offset < 0 || offset > 10_000)) throw new BadRequest('offset이 올바르지 않아요.');
    const count = c.req.query('count') === '1';
    return c.json(await listPublicExperts(deps.db, { categoryId, limit, cursor, offset, count, ...filtersFrom((k) => c.req.query(k), userId) }));
  });

  // 대면 지역 필터 목록(선생님이 고른 시/도 · 구). /experts/:id 보다 먼저
  app.get('/experts/regions', async (c) => c.json({ regions: await listOfflineRegions(deps.db) }));
  app.get('/experts/category-counts', async (c) => c.json({ counts: await listExpertCategoryCounts(deps.db) }));

  // 공개 프로필 사진: <img src>로 바로 쓰도록 잠깐 쓰는 주소로 넘긴다(승인 · 이름 안 가린 선생님만). ?w=320 · 640이면 줄인 사진을 바로 준다
  app.get('/experts/:id/photo', async (c) => {
    const id = idParam(c, '사진이 없어요.');
    const path = await publicPhotoPath(deps.db, id);
    if (!path) return fail(c, 404, 'not_found', '사진이 없어요.');
    if (!deps.storage) return fail(c, 503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const small = await sendThumb(c, deps.storage, path);
    if (small) return small;
    c.header('Cache-Control', 'public, max-age=240');
    return c.redirect(await deps.storage.createDownloadUrl(path, { expiresInSec: 300 }), 302);
  });

  // 공개 상세: 프로필 · 숫자 · 취미 카드 가격 · 서비스 안내 정책값
  app.get('/experts/:id', async (c) => {
    const id = idParam(c, '찾을 수 없어요.');
    const expert = await getPublicExpertDetail(deps.db, id);
    if (!expert) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ expert });
  });

  // 지금 코멘트 접수를 받는지(멈춤 · 이번 주 마감). 한도 숫자는 공개하지 않는다
  app.get('/experts/:id/intake', async (c) => {
    const id = idParam(c, '찾을 수 없어요.');
    if (!(await getPublicExpert(deps.db, id))) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    const i = (await getIntake(deps.db, id))!;
    return c.json({ accepting: i.accepting, paused: i.paused });
  });

  // 공개 리뷰 · 평균 별점 · 받은 코멘트 수
  app.get('/experts/:id/reviews', async (c) => {
    const id = idParam(c, '찾을 수 없어요.');
    if (!(await getPublicExpert(deps.db, id))) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json(await listExpertReviews(deps.db, id));
  });
}
