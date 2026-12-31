import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import {
  createFeePolicy,
  getMySettlement,
  listFeePolicies,
  listMySettlements,
  listSettlementsForAdmin,
  markSettlementPaid,
} from './service.js';
import type { SettlementStatus } from './service.js';
import { registerBankSettlementRoutes, registerIdentityReturnRoute } from '../payouts/bank-routes.js';

const STATUSES = ['pending', 'payable', 'processing', 'paid', 'adjusted', 'failed', 'held', 'cancelled'] as const;
const paidBody = z.object({ note: z.string().trim().max(500).optional() }).strict();
const feeBody = z
  .object({
    productType: z.enum(['crit', 'lesson', 'note']).nullable(),
    rateBp: z.number().int().min(0).max(10000),
    fixedKrw: z.number().int().min(0).max(10_000_000),
    /** 변경 사유 */
    note: z.string('변경 사유를 적어 주세요.').trim().min(1, '변경 사유를 적어 주세요.').max(500),
    /** 적용 시작일(한국 날짜). 오늘이거나 없으면 지금부터 */
    startsOn: z.string().date().optional(),
    /** 수수료를 받지 않는 값(0% · 0원)이 맞다고 확인함 */
    confirmZero: z.literal(true).optional(),
  })
  .strict();

/** 정산 — 선생님은 내 정산, 관리자는 전체 · 지급 완료 기록 · 수수료 정책. */
export function registerSettlementRoutes(app: App, deps: AppDeps) {
  registerIdentityReturnRoute(app, deps);
  app.use('/settlements', requireUser(deps));
  app.use('/settlements/*', requireUser(deps));

  app.get('/settlements', async (c) => c.json(await listMySettlements(deps.db, c.get('user').id)));
  registerBankSettlementRoutes(app, deps);

  app.get('/settlements/:id', async (c) => {
    const id = idParam(c, '정산이 없어요.');
    const st = await getMySettlement(deps.db, c.get('user').id, id);
    if (!st) return fail(c, 404, 'not_found', '정산이 없어요.');
    return c.json({ settlement: st });
  });
}

/** 관리자 정산 메뉴. /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminSettlementRoutes(app: App, deps: AppDeps) {
  app.get('/admin/settlements', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ settlements: await listSettlementsForAdmin(deps.db, status as SettlementStatus | undefined) });
  });

  app.post('/admin/settlements/:id/mark-paid', async (c) => {
    const id = idParam(c, '정산이 없어요.');
    const { note } = await readBody(c, paidBody);
    return c.json({ settlement: await markSettlementPaid(deps.db, c.get('user').id, id, note) });
  });

  app.get('/admin/fee-policies', async (c) => c.json({ policies: await listFeePolicies(deps.db) }));

  app.post('/admin/fee-policies', async (c) => {
    const { confirmZero, ...input } = await readBody(c, feeBody);
    // 칸을 비워 0으로 저장되는 실수를 막는다
    if (input.rateBp === 0 && input.fixedKrw === 0 && !confirmZero) return fail(c, 400, 'fee_policy.zero_unconfirmed', '수수료가 0%예요. 맞는지 확인해 주세요.');
    return c.json({ policies: await createFeePolicy(deps.db, c.get('user').id, input) }, 201);
  });
}

