import { noResponseCounts } from '../orders/noResponse.js';
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, idParam, readBody } from '../../lib/http.js';
import { requireAdmin, requireUser } from '../auth/middleware.js';
import { registerAdminCredentialRoutes } from '../experts/credentialRoutes.js';
import { registerAdminExpertOrderRoutes } from '../experts/expertOrder.js';
import { registerAdminAnonymityRoutes } from '../experts/routes.js';
import { registerAdminNoteRoutes } from '../notes/routes.js';
import { registerAdminOpsRoutes } from '../ops/routes.js';
import { registerAdminCompetitionRoutes } from '../competitions/routes.js';
import { registerAdminSettingRoutes } from '../settings/admin.js';
import { registerAdminSettlementRoutes } from '../settlements/routes.js';
import { registerAdminPayoutRoutes } from '../payouts/routes.js';
import { registerAdminBankPayoutRoutes } from '../payouts/bank-routes.js';
import { registerAdminReferralRoutes } from '../referrals/routes.js';
import { registerAdminOrderRoutes } from './orders.js';
import { registerAdminDashboardRoutes } from './dashboard.js';
import { registerAdminFileRoutes } from './files.js';
import { expertMetrics, registerAdminOverviewRoutes } from './overview.js';
import { registerAdminStatsRoutes } from './stats.js';
import { registerAdminSalesRoutes } from './sales.js';
import { registerAdminLessonRoutes } from './lessons.js';
import { launchChecks } from './launch.js';
import { listExpertsForReview, reviewExpert, revokeExpert, setExpertHidden } from '../experts/review.js';
import { registerAdminSupportRoutes } from './support.js';
import { registerAdminNoticeRoutes } from './notices.js';
import { registerAdminUserRoutes } from './users.js';
import { registerAdminTextRoutes } from '../texts/routes.js';
import { registerAdminAccountRoutes } from './admins.js';

const approveBody = z.object({ note: z.string().trim().max(500).optional() }).strict();
const rejectBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

const EXPERT_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'suspended'] as const;

/** 관리자 — 관리자 역할(user_roles)만. */
export function registerAdminRoutes(app: App, deps: AppDeps) {
  app.use('/admin/*', requireUser(deps, { adminRoute: true }), requireAdmin(deps));

  // 관리자 웹이 '들어올 수 있는지' 확인할 때 부른다(역할 · 로그인 방법을 서버가 판단)
  app.get('/admin/me', (c) => {
    const u = c.get('user');
    return c.json({ id: u.id, email: u.email, displayName: u.displayName, roles: u.roles });
  });

  registerAdminDashboardRoutes(app, deps);
  registerAdminStatsRoutes(app, deps);
  registerAdminOverviewRoutes(app, deps);
  registerAdminFileRoutes(app, deps);
  registerAdminSalesRoutes(app, deps);
  registerAdminTextRoutes(app, deps);

  // 오픈 점검: 결제사 키만 넣으면 열 수 있는지(읽기 전용)
  app.get('/admin/launch-check', async (c) => c.json({ checks: await launchChecks(deps) }));

  app.get('/admin/experts', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(EXPERT_STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    // preregistered=1: 사전 등록 선생님만
    const pre = c.req.query('preregistered');
    if (pre !== undefined && pre !== '1') throw new BadRequest('preregistered가 올바르지 않아요.');
    const experts = await listExpertsForReview(deps.db, status as (typeof EXPERT_STATUSES)[number], 500, {
      preregisteredOnly: pre === '1',
    });
    // 기한 안에 응답하지 않은 횟수(내부 기록, 공개하지 않음)
    const ids = experts.map((e) => e.id);
    const [noResp, metrics] = await Promise.all([noResponseCounts(deps.db, ids), expertMetrics(deps.db, ids)]);
    return c.json({ experts: experts.map((e) => ({ ...e, noResponseCount: noResp.get(e.id) ?? 0, metrics: metrics.get(e.id) ?? null })) });
  });

  app.post('/admin/experts/:id/approve', async (c) => {
    const id = idParam(c, '전문가 프로필이 없어요.');
    const { note } = await readBody(c, approveBody);
    return c.json(await reviewExpert(deps.db, c.get('user').id, id, { approve: true, note }));
  });

  app.post('/admin/experts/:id/reject', async (c) => {
    const id = idParam(c, '전문가 프로필이 없어요.');
    const { reason } = await readBody(c, rejectBody);
    return c.json(await reviewExpert(deps.db, c.get('user').id, id, { approve: false, reason }));
  });

  // 선생님 자격 해제 → 학생(일반 회원)으로. 사유 필수
  app.post('/admin/experts/:id/revoke', async (c) => {
    const id = idParam(c, '전문가 프로필이 없어요.');
    const { reason } = await readBody(c, rejectBody);
    return c.json(await revokeExpert(deps.db, c.get('user').id, id, reason));
  });

  // 노출 중지(사유 필수) · 노출 다시 켜기. 자격은 그대로라 진행 중인 주문은 이어진다
  app.post('/admin/experts/:id/hide', async (c) => {
    const id = idParam(c, '전문가 프로필이 없어요.');
    const { reason } = await readBody(c, rejectBody);
    return c.json(await setExpertHidden(deps.db, c.get('user').id, id, reason));
  });
  app.post('/admin/experts/:id/show', async (c) => c.json(await setExpertHidden(deps.db, c.get('user').id, idParam(c, '전문가 프로필이 없어요.'), null)));

  registerAdminUserRoutes(app, deps);
  registerAdminAccountRoutes(app, deps);
  registerAdminCredentialRoutes(app, deps);
  registerAdminAnonymityRoutes(app, deps);
  registerAdminExpertOrderRoutes(app, deps);
  registerAdminOpsRoutes(app, deps);
  registerAdminCompetitionRoutes(app, deps);
  registerAdminOrderRoutes(app, deps);
  registerAdminLessonRoutes(app, deps);
  registerAdminSupportRoutes(app, deps);
  registerAdminNoticeRoutes(app, deps);
  registerAdminSettlementRoutes(app, deps);
  registerAdminPayoutRoutes(app, deps);
  registerAdminBankPayoutRoutes(app, deps);
  registerAdminReferralRoutes(app, deps);
  registerAdminNoteRoutes(app, deps);
  registerAdminSettingRoutes(app, deps);
}
