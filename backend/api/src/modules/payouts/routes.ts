import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody } from '../../lib/http.js';
import { kstDate } from '../../lib/kst.js';
import { requireUser } from '../auth/middleware.js';
import { getMyPayoutAccount, savePayoutAccount } from './accounts.js';
import { getMyBankAccount, saveBankAccount } from './bank.js';
import { payoutAccountOpen, selfSettlementEnabled } from '../settlements/tax.js';
import { createPayouts, handlePayoutWebhook, listPayoutsForAdmin, syncPayout } from './service.js';
import type { PayoutStatus } from './service.js';
import {
  createPayplePayouts,
  getMyPaypleAccount,
  handlePaypleHubWebhook,
  savePaypleAccount,
  syncPayplePayout,
} from './payple-service.js';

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

const paypleAccountBody = z
  .object({
    businessType: z.enum(['INDIVIDUAL', 'INDIVIDUAL_BUSINESS', 'CORPORATE']),
    bankCode: z.string().regex(/^\d{3}$/),
    accountNumber: z.string().regex(/^\d{6,16}$/),
    holderName: z.string().trim().min(1).max(50),
    // 개인 · 개인사업자 = 생년월일 YYMMDD, 법인 = 사업자등록번호 10자리
    holderInfo: z.string().regex(/^(\d{6}|\d{10})$/),
    companyName: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const bankAccountBody = z
  .object({
    bankCode: z.string().regex(/^\d{3}$/),
    accountNumber: z.string().regex(/^\d{6,16}$/),
    holderName: z.string().trim().min(1).max(50),
    /** 계좌 수집 안내에 동의(웹). 예전 앱은 보내지 않는다 */
    consent: z.literal(true).optional(),
    /** 개인 / 사업자. 사업자는 business가 있어야 한다 */
    taxpayerKind: z.enum(['individual', 'business']).optional(),
    business: z
      .object({
        type: z.enum(['INDIVIDUAL_BUSINESS', 'CORPORATE']),
        number: z.string().max(20),
        name: z.string().trim().min(1).max(100),
        owner: z.string().trim().min(1).max(50),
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

  // 페이플 이체 결과 웹훅. 서명이 없어 본문은 믿지 않고 건별 조회로 다시 확인한다
  app.post('/payouts/payple/webhook', async (c) => {
    if (!deps.paypleHub) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    await handlePaypleHubWebhook(deps.db, deps.paypleHub, body ?? {});
    return c.json({ ok: true });
  });

  app.use('/payout-account', requireUser(deps));

  app.get('/payout-account', async (c) => {
    const uid = c.get('user').id;
    const open = await payoutAccountOpen(deps.db);
    // 자체 정산이 켜져 있으면 회사가 직접 이체할 계좌(지급대행보다 먼저)
    if (await selfSettlementEnabled(deps.db))
      return c.json({ account: await getMyBankAccount(deps.db, uid), available: open && !!deps.bankPayout, provider: 'bank' });
    if (deps.paypleHub) return c.json({ account: await getMyPaypleAccount(deps.db, uid), available: open, provider: 'payple' });
    return c.json({ account: await getMyPayoutAccount(deps.db, deps.payouts, uid), available: open && !!deps.payouts, provider: 'toss' });
  });

  app.put('/payout-account', async (c) => {
    if (!(await payoutAccountOpen(deps.db))) return fail(c, 503, 'payout.account_closed', '정산 계좌 등록은 준비 중이에요. 열리면 정산 화면에서 등록할 수 있어요.');
    if (await selfSettlementEnabled(deps.db)) {
      if (!deps.bankPayout) return fail(c, 503, 'payout.unavailable', '정산 계좌 등록은 준비 중이에요.');
      const input = await readBody(c, bankAccountBody);
      return c.json({ account: await saveBankAccount(deps.db, deps.bankPayout, c.get('user').id, input) });
    }
    if (deps.paypleHub) {
      const input = await readBody(c, paypleAccountBody);
      return c.json({ account: await savePaypleAccount(deps.db, deps.paypleHub, c.get('user').id, input) });
    }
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
    return c.json({
      payouts: await listPayoutsForAdmin(deps.db, status as PayoutStatus | undefined),
      available: !!(deps.paypleHub || deps.payouts),
      provider: deps.paypleHub ? 'payple' : 'toss',
    });
  });

  app.post('/admin/payouts', async (c) => {
    if (deps.paypleHub) {
      const input = await readBody(c, createBody);
      if (input.scheduleType !== 'EXPRESS') throw new BadRequest('페이플은 바로 지급만 돼요.');
      return c.json(await createPayplePayouts(deps.db, deps.paypleHub, c.get('user').id), 201);
    }
    if (!deps.payouts) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
    const input = await readBody(c, createBody);
    if (input.scheduleType === 'SCHEDULED') {
      if (!input.payoutDate) throw new BadRequest('예약 지급일을 골라 주세요.');
      if (input.payoutDate <= kstDate(Date.now())) throw new BadRequest('예약 지급일은 내일 이후로 골라 주세요.');
    } else if (input.payoutDate) {
      throw new BadRequest('바로 지급에는 지급일을 넣지 않아요.');
    }
    return c.json(await createPayouts(deps.db, deps.payouts, c.get('user').id, input), 201);
  });

  app.post('/admin/payouts/:id/sync', async (c) => {
    const id = idParam(c, '지급이 없어요.');
    const provider = (await deps.db.query<{ provider: string }>('select provider from payouts where id = $1', [id])).rows[0]?.provider;
    if (provider === 'payple') {
      if (!deps.paypleHub) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
      return c.json(await syncPayplePayout(deps.db, deps.paypleHub, id));
    }
    if (!deps.payouts) return fail(c, 503, 'payout.unavailable', '지급대행 준비 중이에요.');
    return c.json(await syncPayout(deps.db, deps.payouts, id));
  });
}
