import { Hono } from 'hono';
import type { AppDeps, AppEnv } from './lib/context.js';
import { ApiError } from './lib/errors.js';
import { BadRequest, fail } from './lib/http.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerCategoryRoutes } from './modules/categories/routes.js';
import { registerCommentRoutes } from './modules/comments/routes.js';
import { registerExpertProfileRoutes, registerPublicExpertRoutes } from './modules/experts/routes.js';
import { registerOrderRoutes } from './modules/orders/routes.js';
import { registerServiceRoutes } from './modules/services/routes.js';
import { registerSubmissionRoutes } from './modules/submissions/routes.js';
import { registerUploadRoutes } from './modules/uploads/routes.js';

export type { AppDeps, VerifiedToken, VerifyIdToken } from './lib/context.js';

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof BadRequest) return fail(c, 400, 'validation', err.message);
    if (err instanceof ApiError) return fail(c, err.status, err.code, err.message);
    console.error(err);
    return fail(c, 500, 'internal', '잠시 후 다시 시도해 주세요.');
  });
  app.notFound((c) => fail(c, 404, 'not_found', '찾을 수 없어요.'));

  app.get('/healthz', (c) => c.json({ status: 'ok' }));

  // 등록 순서가 곧 우선순위다: 내 프로필(/experts/profile)을 공개 상세(/experts/:id)보다 먼저
  registerAuthRoutes(app, deps);
  registerCategoryRoutes(app, deps);
  registerExpertProfileRoutes(app, deps);
  registerServiceRoutes(app, deps);
  registerPublicExpertRoutes(app, deps);
  registerOrderRoutes(app, deps);
  registerSubmissionRoutes(app, deps);
  registerCommentRoutes(app, deps);
  registerUploadRoutes(app, deps);
  registerAdminRoutes(app, deps);

  return app;
}
