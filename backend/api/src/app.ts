import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import type { AppDeps, AppEnv } from './lib/context.js';
import { ApiError } from './lib/errors.js';
import { BadRequest, fail } from './lib/http.js';
import { isoTimes } from './lib/isoTimes.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerChatRoutes } from './modules/chat/routes.js';
import { registerCategoryRoutes } from './modules/categories/routes.js';
import { registerCommentRoutes } from './modules/comments/routes.js';
import { registerCredentialRoutes, registerPublicCredentialRoutes } from './modules/experts/credentialRoutes.js';
import { registerExpertProfileRoutes, registerPublicExpertRoutes } from './modules/experts/routes.js';
import { registerJobRoutes } from './modules/jobs/routes.js';
import { registerMeRoutes } from './modules/me/routes.js';
import { registerReferralRoutes } from './modules/referrals/routes.js';
import { registerPushRoutes } from './modules/push/routes.js';
import { registerNoteRoutes } from './modules/notes/routes.js';
import { registerOpsRoutes } from './modules/ops/routes.js';
import { registerOrderRoutes } from './modules/orders/routes.js';
import { registerLessonRoutes } from './modules/lessons/routes.js';
import { registerLessonMaterialRoutes } from './modules/lessons/materialRoutes.js';
import { registerPaymentRoutes } from './modules/payments/routes.js';
import { registerSettlementRoutes } from './modules/settlements/routes.js';
import { registerPayoutRoutes } from './modules/payouts/routes.js';
import { registerServiceRoutes } from './modules/services/routes.js';
import { registerSubmissionRoutes } from './modules/submissions/routes.js';
import { registerUploadRoutes } from './modules/uploads/routes.js';

export type { AppDeps, VerifiedToken, VerifyIdToken } from './lib/context.js';

/** 이 Firebase 프로젝트의 호스팅 주소(<프로젝트>.web.app 등)와 로컬 개발 주소 */
export function baseCorsOrigins(projectId: string): RegExp[] {
  const id = projectId.replace(/[^a-z0-9-]/g, '');
  return [
    new RegExp(`^https://${id}(-[a-z0-9-]+)?\\.(web\\.app|firebaseapp\\.com)$`),
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
  ];
}

/** corsOrigins를 넘기지 않았을 때(테스트 등). 서버는 index.ts에서 프로젝트 + CORS_ORIGINS로 만든다 */
export const defaultCorsOrigins: (string | RegExp)[] = [
  ...baseCorsOrigins('project-masters-dev'),
  // 정식 도메인(웹 · www · 관리자)
  /^https:\/\/((www|admin)\.)?lesson-link\.co$/,
];

const shortCache: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.res.status === 200) c.header('Cache-Control', 'public, max-age=60');
};

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof BadRequest) return fail(c, 400, 'validation', err.message);
    if (err instanceof ApiError) return fail(c, err.status, err.code, err.message);
    console.error(err);
    return fail(c, 500, 'internal', '잠시 후 다시 시도해 주세요.');
  });
  // 주소에 널 문자가 들어 있으면 DB까지 보내지 않는다(검색어 · 거르기 값 모두)
  app.use('*', async (c, next) => (/%00/.test(c.req.url) ? fail(c, 400, 'validation', '주소에 쓸 수 없는 글자가 있어요.') : next()));
  // 웹 · 관리자(Firebase Hosting)와 로컬 개발 주소만 허용한다. 추가 주소는 CORS_ORIGINS(쉼표 구분)로.
  const origins = deps.corsOrigins ?? defaultCorsOrigins;
  app.use(
    '*',
    cors({
      origin: (origin) => (origins.some((o) => (o instanceof RegExp ? o.test(origin) : o === origin)) ? origin : null),
      allowHeaders: ['Authorization', 'Content-Type'],
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      // 브라우저가 주소마다 먼저 묻는 확인(preflight)을 2시간 기억하게 한다(크롬이 받아 주는 최대)
      maxAge: 7200,
    }),
  );

  // Cloud Run은 응답을 압축해 주지 않는다. JSON · 글자만 압축하고 1KB보다 짧으면 그대로 보낸다
  app.use('*', compress());
  app.use('*', isoTimes);
  // 누가 물어도 같고 자주 바뀌지 않는 공개 값은 브라우저가 1분 동안 다시 묻지 않는다(화면을 옮길 때마다 부른다)
  for (const path of ['/categories', '/experts/regions', '/experts/category-counts', '/policies/*', '/faqs']) app.use(path, shortCache);

  app.notFound((c) => fail(c, 404, 'not_found', '찾을 수 없어요.'));

  // Cloud Run 앞단이 /healthz를 가로채므로 /health도 둔다
  app.get('/healthz', (c) => c.json({ status: 'ok' }));
  app.get('/health', (c) => c.json({ status: 'ok' }));

  // 등록 순서가 곧 우선순위다: 내 프로필(/experts/profile)을 공개 상세(/experts/:id)보다 먼저
  registerAuthRoutes(app, deps);
  registerCategoryRoutes(app, deps);
  registerExpertProfileRoutes(app, deps);
  registerCredentialRoutes(app, deps);
  registerPublicCredentialRoutes(app, deps);
  registerServiceRoutes(app, deps);
  registerPublicExpertRoutes(app, deps);
  registerOrderRoutes(app, deps);
  registerLessonRoutes(app, deps);
  registerLessonMaterialRoutes(app, deps);
  registerPaymentRoutes(app, deps);
  registerSubmissionRoutes(app, deps);
  registerCommentRoutes(app, deps);
  registerUploadRoutes(app, deps);
  registerSettlementRoutes(app, deps);
  registerPayoutRoutes(app, deps);
  registerNoteRoutes(app, deps);
  registerMeRoutes(app, deps);
  registerReferralRoutes(app, deps);
  registerChatRoutes(app, deps);
  registerOpsRoutes(app, deps);
  registerPushRoutes(app, deps);
  registerAdminRoutes(app, deps);
  registerJobRoutes(app, deps);

  return app;
}
