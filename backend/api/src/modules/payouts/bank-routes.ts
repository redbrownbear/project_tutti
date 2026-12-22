import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody } from '../../lib/http.js';
import { createTaxRule, getTaxProfile, listSettlementEvents, listTaxRules, payoutAccountOpen, saveTaxProfile, selfSettlementEnabled } from '../settlements/tax.js';
import {
  approveBankPayout,
  cancelBankPayout,
  createBankPayouts,
  exportBankFile,
  listAdjustments,
  listBankPayouts,
  listMyBankPayouts,
  recordBankResult,
  reviewBankPayout,
} from './bank.js';
import type { BankPayoutStatus } from './bank.js';

const STATUSES = ['pending', 'reviewing', 'approved', 'processing', 'completed', 'failed', 'unknown', 'canceled'] as const;
const taxProfileBody = z
  .object({ incomeType: z.enum(['business', 'other']), legalName: z.string().trim().min(1).max(50), consent: z.literal(true) })
  .strict();
const taxRuleBody = z
  .object({
    incomeType: z.enum(['business', 'other']),
    incomeRateBp: z.number().int().min(0).max(5000),
    localRateBp: z.number().int().min(0).max(5000),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const cancelBody = z.object({ reason: z.string().trim().min(1).max(300) }).strict();
const resultBody = z
  .object({
    result: z.enum(['success', 'failed', 'unknown']),
    bankRef: z.string().trim().max(100).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const exportBody = z.object({ ids: z.array(z.uuid()).min(1).max(200) }).strict();

/** 선생님: 자체 정산 현황(세무 정보 · 지급 내역 · 차감). /settlements/:id보다 먼저 등록한다 */
export function registerBankSettlementRoutes(app: App, deps: AppDeps) {
  app.get('/settlements/self', async (c) => {
    const uid = c.get('user').id;
    return c.json({
      enabled: await selfSettlementEnabled(deps.db),
      registrationOpen: await payoutAccountOpen(deps.db),
      taxProfile: await getTaxProfile(deps.db, uid),
      payouts: await listMyBankPayouts(deps.db, uid),
      adjustments: await listAdjustments(deps.db, { expertId: uid }),
    });
  });

  app.put('/settlements/tax-profile', async (c) => {
    if (!(await payoutAccountOpen(deps.db))) return fail(c, 503, 'payout.account_closed', '세무 정보 등록은 준비 중이에요. 열리면 정산 화면에서 등록할 수 있어요.');
    const input = await readBody(c, taxProfileBody);
    return c.json({ taxProfile: await saveTaxProfile(deps.db, c.get('user').id, input) });
  });
}

/** 관리자: 자체 정산 지급(검토 · 승인 · 대량이체 파일 · 결과), 원천징수 세율, 조정 원장. /admin/* 뒤에서 등록 */
export function registerAdminBankPayoutRoutes(app: App, deps: AppDeps) {
  app.get('/admin/bank-payouts', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({
      enabled: await selfSettlementEnabled(deps.db),
      fileReady: !!deps.bankPayout,
      payouts: await listBankPayouts(deps.db, status as BankPayoutStatus | undefined),
    });
  });

  app.post('/admin/bank-payouts', async (c) => {
    if (!(await selfSettlementEnabled(deps.db))) return fail(c, 409, 'self_settlement.off', '자체 정산이 꺼져 있어요(정책 self_settlement_enabled).');
    return c.json(await createBankPayouts(deps.db, c.get('user').id), 201);
  });

  app.post('/admin/bank-payouts/export', async (c) => {
    if (!deps.bankPayout) return fail(c, 503, 'self_settlement.no_key', '계좌 암호화 키가 설정되지 않았어요.');
    const { ids } = await readBody(c, exportBody);
    return c.json(await exportBankFile(deps.db, deps.bankPayout, c.get('user').id, [...new Set(ids)]));
  });

  app.post('/admin/bank-payouts/:id/review', async (c) =>
    c.json({ payout: await reviewBankPayout(deps.db, c.get('user').id, idParam(c, '지급이 없어요.')) }),
  );
  app.post('/admin/bank-payouts/:id/approve', async (c) =>
    c.json({ payout: await approveBankPayout(deps.db, c.get('user').id, idParam(c, '지급이 없어요.')) }),
  );
  app.post('/admin/bank-payouts/:id/cancel', async (c) => {
    const id = idParam(c, '지급이 없어요.');
    const { reason } = await readBody(c, cancelBody);
    return c.json({ payout: await cancelBankPayout(deps.db, c.get('user').id, id, reason) });
  });
  app.post('/admin/bank-payouts/:id/result', async (c) => {
    const id = idParam(c, '지급이 없어요.');
    const input = await readBody(c, resultBody);
    return c.json({ payout: await recordBankResult(deps.db, c.get('user').id, id, input) });
  });
  app.get('/admin/bank-payouts/:id/events', async (c) =>
    c.json({ events: await listSettlementEvents(deps.db, 'payout', idParam(c, '지급이 없어요.')) }),
  );

  app.get('/admin/settlement-adjustments', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !['open', 'in_payout', 'applied', 'waived'].includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ adjustments: await listAdjustments(deps.db, { status }) });
  });

  app.get('/admin/tax-rules', async (c) => c.json({ rules: await listTaxRules(deps.db) }));
  app.post('/admin/tax-rules', async (c) => {
    const input = await readBody(c, taxRuleBody);
    return c.json({ rules: await createTaxRule(deps.db, c.get('user').id, input) }, 201);
  });
}
