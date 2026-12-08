import { timingSafeEqual } from 'node:crypto';
import type { App, AppDeps } from '../../lib/context.js';
import { fail } from '../../lib/http.js';
import { runOrderJobs } from './service.js';

/**
 * 예약 작업 — Cloud Scheduler가 X-Jobs-Token 헤더(비밀 값)를 붙여 부른다. 토큰이 설정되지 않았으면 503.
 * 사용자 로그인과는 따로다(사람이 부르는 API가 아님).
 */
export function registerJobRoutes(app: App, deps: AppDeps) {
  app.post('/jobs/orders', async (c) => {
    if (!deps.jobsToken) return fail(c, 503, 'jobs.unavailable', '예약 작업이 설정되지 않았어요.');
    const given = Buffer.from(c.req.header('x-jobs-token') ?? '');
    const want = Buffer.from(deps.jobsToken);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      return fail(c, 401, 'auth.unauthorized', '토큰이 올바르지 않아요.');
    }
    return c.json(await runOrderJobs(deps.db, deps.payments?.toss));
  });
}
