import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { createPayouts, getMyPayoutAccount, handlePayoutWebhook, listPayoutsForAdmin, savePayoutAccount, syncPayout } from './service.js';
import type { PayoutStatus } from './service.js';

const accountBody = z
  .object({
    businessType: z.enum(['INDIVIDUAL', 'INDIVIDUAL_BUSINESS', 'CORPORATE']),
    bankCode: z.string().regex(/^\d{3}$/),
    accountNumber: z.string().regex(/^\d{6,14}$/),
    holderName: z.string().trim().min(1).max(50),
    email: z.email().max(100),
    phone: z.string().regex(/^01\d{8,9}$/),
    company: z
      .object({
        name: z.string().trim().min(1).max(100),
        representativeName: z.string().trim().min(1).max(50),
        businessRegistrationNumber: z.string().regex(/^\d{10}$/),
      })
      .strict()
      .optional(),
  })
  .strict();

const createBody = z
  .object({
    scheduleType: z.enum(['EXPRESS', 'SCHEDULED']),
    payoutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

const STATUSES = ['creating', 'approval_pending', 'requested', 'in_progress', 'completed', 'failed', 'canceled'] as const;

/** 한국 시간 오늘 yyyy-MM-dd */
function seoulToday(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 선생님 정산 계좌 · 지급대행 웹훅. 지급대행 키가 없으면(계약 전) 등록 · 웹훅은 503. */
export function registerPayoutRoutes(app: App, deps: AppDeps) {
  app.post('/payouts/webhook', async (c) => {
    if (!deps.payouts) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
    await handlePayoutWebhook(deps.db, deps.payouts, await c.req.text(), {
      signature: c.req.header('tosspayments-webhook-signature'),
      transmissionTime: c.req.header('tosspayments-webhook-transmission-time'),
    });
    return c.json({ ok: true });
  });

  app.use('/payout-account', requireUser(deps));

  app.get('/payout-account', async (c) =>
    c.json({ account: await getMyPayoutAccount(deps.db, deps.payouts, c.get('user').id), available: !!deps.payouts }),
  );

  app.put('/payout-account', async (c) => {
    if (!deps.payouts) return fail(c, 503, 'payout.unavailable', '정산 계좌 등록은 준비 중이에요.');
    const input = await readBody(c, accountBody);
    if (input.businessType !== 'INDIVIDUAL' && !input.company) throw new BadRequest('사업자 정보를 입력해 주세요.');
    return c.json({ account: await savePayoutAccount(deps.db, deps.payouts, c.get('user').id, input) });
  });
}

/** 관리자 지급 메뉴. /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminPayoutRoutes(app: App, deps: AppDeps) {
  app.get('/admin/payouts', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ payouts: await listPayoutsForAdmin(deps.db, status as PayoutStatus | undefined), available: !!deps.payouts });
  });

  app.post('/admin/payouts', async (c) => {
    if (!deps.payouts) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
    const input = await readBody(c, createBody);
    if (input.scheduleType === 'SCHEDULED') {
      if (!input.payoutDate) throw new BadRequest('예약 지급일을 골라 주세요.');
      if (input.payoutDate <= seoulToday()) throw new BadRequest('예약 지급일은 내일 이후로 골라 주세요.');
    } else if (input.payoutDate) {
      throw new BadRequest('바로 지급에는 지급일을 넣지 않아요.');
    }
    return c.json(await createPayouts(deps.db, deps.payouts, c.get('user').id, input), 201);
  });

  app.post('/admin/payouts/:id/sync', async (c) => {
    if (!deps.payouts) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
    const id = idParam(c, '지급이 없어요.');
    return c.json(await syncPayout(deps.db, deps.payouts, id));
  });
}
