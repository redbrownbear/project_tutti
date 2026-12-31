import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, readBody } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { findReferrer, listReferralPayouts, listReferralRewardsForAdmin, markReferralPayoutPaid, REFERRAL_REWARD_STATUSES } from './service.js';
import type { ReferralRewardStatus } from './service.js';

const monthText = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const paidBody = z
  .object({ referrerId: z.string().uuid(), month: monthText, amountKrw: z.number().int().positive(), note: z.string().trim().max(500).optional() })
  .strict();

/** 초대코드 확인(선생님 가입 화면에서 추천한 분 이름을 보여 줄 때). 내 추천 정보는 /me/referral. */
export function registerReferralRoutes(app: App, deps: AppDeps) {
  app.use('/referral-codes/*', requireUser(deps));
  app.get('/referral-codes/:code', async (c) => {
    const referrer = await findReferrer(deps.db, c.req.param('code'));
    if (!referrer) return fail(c, 404, 'not_found', '초대코드를 찾을 수 없어요.');
    if (referrer.id === c.get('user').id) return fail(c, 400, 'referral.self', '내 초대코드는 넣을 수 없어요.');
    return c.json({ referrer: { displayName: referrer.displayName } });
  });
}

/** 관리자 추천 보상 메뉴. /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminReferralRoutes(app: App, deps: AppDeps) {
  app.get('/admin/referral-rewards', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(REFERRAL_REWARD_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    return c.json({ rewards: await listReferralRewardsForAdmin(deps.db, status as ReferralRewardStatus | undefined) });
  });

  app.get('/admin/referral-payouts', async (c) => {
    const month = monthText.safeParse(c.req.query('month'));
    if (!month.success) throw new BadRequest('month는 YYYY-MM 형식이어야 해요.');
    return c.json({ payouts: await listReferralPayouts(deps.db, month.data) });
  });

  app.post('/admin/referral-payouts/mark-paid', async (c) => {
    const input = await readBody(c, paidBody);
    return c.json({ payout: await markReferralPayoutPaid(deps.db, c.get('user').id, input) });
  });
}
