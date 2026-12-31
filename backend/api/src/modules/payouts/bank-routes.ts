import { z } from 'zod';
import { audit } from '../../lib/audit.js';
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
import { exportTaxReport, getTaxReport, setTaxFiling } from '../settlements/taxReport.js';
import { rrnOpen } from '../settlements/rrn.js';
import { ApiError } from '../../lib/errors.js';
import {
  SETTLEMENT_DOC_TYPES,
  listSettlementDocSlots,
  listSettlementDocsForAdmin,
  reviewSettlementDoc,
  settlementDocFilePath,
  settlementKind,
  submitSettlementDoc,
} from '../settlements/documents.js';
import type { SettlementDocStatus } from '../settlements/documents.js';
import type { BankPayoutStatus } from './bank.js';
import { autoTransferReady, sendBankPayout, syncBankTransfers } from './bankTransfer.js';
import { completeIdentity, currentIdentity, finishIdentityReturn, identityRequired, lastIdentityRequest, startIdentity } from './identity.js';

const STATUSES = ['pending', 'reviewing', 'approved', 'processing', 'completed', 'failed', 'unknown', 'canceled'] as const;
const taxProfileBody = z
  .object({
    incomeType: z.enum(['business', 'other']),
    legalName: z.string().trim().min(1).max(50),
    consent: z.literal(true),
    taxpayerKind: z.enum(['individual', 'business']).optional(),
    rrn: z.string().max(20).optional(),
    bizNumber: z.string().max(20).optional(),
    bizName: z.string().trim().min(1).max(100).optional(),
    bizType: z.enum(['INDIVIDUAL_BUSINESS', 'CORPORATE']).optional(),
    bizOwner: z.string().trim().min(1).max(50).optional(),
  })
  .strict();
const taxRuleBody = z
  .object({
    incomeType: z.enum(['business', 'other']),
    incomeRateBp: z.number().int().min(0).max(5000),
    localRateBp: z.number().int().min(0).max(5000),
    /** 세율 0%가 맞다고 확인함 */
    confirmZero: z.literal(true).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const settlementDocBody = z.object({ type: z.enum(SETTLEMENT_DOC_TYPES), fileId: z.uuid() }).strict();
const docReasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const DOC_STATUSES = ['pending', 'verified', 'rejected'] as const;
// 인증 업체가 화면에 돌려준 값(업체마다 다르다). 연습용(test)은 이름만
const identityBody = z.record(z.string().max(40), z.union([z.string().max(2000), z.number(), z.boolean()]));
const cancelBody = z.object({ reason: z.string().trim().min(1).max(300) }).strict();
const resultBody = z
  .object({
    result: z.enum(['success', 'failed', 'unknown']),
    bankRef: z.string().trim().max(100).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const reportExportBody = z.object({ reason: z.string().trim().min(1).max(200) }).strict();
const filingBody = z.object({ filed: z.boolean(), note: z.string().trim().max(300).optional() }).strict();
const exportBody = z.object({ ids: z.array(z.uuid()).min(1).max(200) }).strict();

/**
 * 본인인증 업체 창이 결과를 보내는 곳. 로그인 전 단계라 인증 미들웨어보다 먼저 등록한다(누구의 인증인지는 거래 번호로 안다).
 * 팝업이면 스스로 닫고, 팝업이 막혀 같은 창에서 열었으면 단추로 정산 화면에 돌아간다.
 */
export function registerIdentityReturnRoute(app: App, deps: AppDeps) {
  app.on(['GET', 'POST'], '/settlements/identity/return/:id', async (c) => {
    const form = c.req.method === 'POST' ? await c.req.parseBody().catch(() => ({})) : c.req.query();
    const ok = await finishIdentityReturn(deps.db, deps.bankPayout?.identity, c.req.param('id'), form);
    c.header('Cache-Control', 'no-store');
    c.header('X-Robots-Tag', 'noindex');
    c.header('Referrer-Policy', 'no-referrer');
    return c.html(identityReturnPage(ok, deps.bankPayout?.webBaseUrl ?? ''));
  });
}

const identityReturnPage = (ok: boolean, web: string) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>본인인증</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;padding:24px;font:16px/1.6 -apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;text-align:center;color:#1c1c1c}h1{font-size:20px;margin:0}p{margin:0;color:#666}a{margin-top:12px;padding:12px 22px;border-radius:999px;background:#f26a1b;color:#fff;text-decoration:none;font-weight:700}</style></head>
<body><h1>${ok ? '본인인증을 마쳤어요' : '본인인증을 마치지 못했어요'}</h1><p>${ok ? '이 창을 닫고 계좌 등록을 이어서 해 주세요.' : '이 창을 닫고 다시 시도해 주세요.'}</p>
<a href="${web.replace(/["<>&]/g, '')}/pro/settle">정산 화면으로</a><script>window.close()</script></body></html>`;

/** 선생님: 자체 정산 현황(세무 정보 · 지급 내역 · 차감). /settlements/:id보다 먼저 등록한다 */
export function registerBankSettlementRoutes(app: App, deps: AppDeps) {
  app.get('/settlements/self', async (c) => {
    const uid = c.get('user').id;
    const kind = await settlementKind(deps.db, uid);
    const [documents, enabled, registrationOpen, rrn, identity, taxProfile, payouts, adjustments] = await Promise.all([
      listSettlementDocSlots(deps.db, uid, kind),
      selfSettlementEnabled(deps.db),
      payoutAccountOpen(deps.db),
      rrnOpen(deps.db),
      identityRequired(deps.db),
      getTaxProfile(deps.db, uid),
      listMyBankPayouts(deps.db, uid),
      listAdjustments(deps.db, { expertId: uid }),
    ]);
    return c.json({
      /** 개인 / 사업자(세무 정보 → 계좌 순으로 본다)와 그 구분에서 받는 정산 서류 */
      taxpayerKind: kind,
      documents,
      enabled,
      registrationOpen,
      /** 주민등록번호를 받는 중인지. 켜져 있으면 개인 선생님은 등록해야 지급된다 */
      rrnOpen: rrn && !!deps.bankPayout,
      /** 계좌를 등록 · 변경할 때 본인인증(PASS)을 먼저 해야 하는지 */
      identityRequired: identity,
      taxProfile,
      payouts,
      adjustments,
    });
  });

  app.put('/settlements/tax-profile', async (c) => {
    if (!(await payoutAccountOpen(deps.db))) return fail(c, 503, 'payout.account_closed', '세무 정보 등록은 준비 중이에요. 열리면 정산 화면에서 등록할 수 있어요.');
    const input = await readBody(c, taxProfileBody);
    return c.json({ taxProfile: await saveTaxProfile(deps.db, deps.bankPayout?.accountKey, c.get('user').id, input) });
  });

  // 정산 계좌 본인인증(12.27 시안): 방금 한 인증 보기 → 시작 → 결과 확인. 계좌 등록을 받는 동안만
  app.get('/settlements/identity', async (c) =>
    c.json({
      required: await identityRequired(deps.db),
      available: !!deps.bankPayout?.identity,
      /** 인증 업체. 'test'는 DEV 연습용 */
      provider: deps.bankPayout?.identity?.provider ?? null,
      identity: await currentIdentity(deps.db, c.get('user').id),
      window: await lastIdentityRequest(deps.db, c.get('user').id),
    }),
  );
  app.post('/settlements/identity/start', async (c) => {
    if (!(await payoutAccountOpen(deps.db))) return fail(c, 503, 'payout.account_closed', '정산 계좌 등록은 준비 중이에요.');
    return c.json({ start: await startIdentity(deps.db, deps.bankPayout?.identity, c.get('user').id) });
  });
  app.post('/settlements/identity/complete', async (c) => {
    if (!(await payoutAccountOpen(deps.db))) return fail(c, 503, 'payout.account_closed', '정산 계좌 등록은 준비 중이에요.');
    const payload = await readBody(c, identityBody);
    return c.json({ identity: await completeIdentity(deps.db, deps.bankPayout?.identity, c.get('user').id, payload) }, 201);
  });

  // 정산 서류(사업자등록증 · 통장 사본) 올리기. 계좌 등록을 받는 동안만
  app.post('/settlements/documents', async (c) => {
    if (!(await payoutAccountOpen(deps.db))) return fail(c, 503, 'payout.account_closed', '정산 서류 등록은 준비 중이에요. 열리면 정산 화면에서 올릴 수 있어요.');
    return c.json({ document: await submitSettlementDoc(deps.db, c.get('user').id, await readBody(c, settlementDocBody)) }, 201);
  });
}

/** 관리자: 자체 정산 지급(검토 · 승인 · 대량이체 파일 · 결과), 원천징수 세율, 조정 원장. /admin/* 뒤에서 등록 */
export function registerAdminBankPayoutRoutes(app: App, deps: AppDeps) {
  app.get('/admin/settlement-documents', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(DOC_STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ documents: await listSettlementDocsForAdmin(deps.db, status as SettlementDocStatus) });
  });
  app.get('/admin/settlement-documents/:id/file', async (c) => {
    if (!deps.storage) throw new ApiError(503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const id = idParam(c, '서류가 없어요.');
    const path = await settlementDocFilePath(deps.db, id);
    if (!path) return fail(c, 404, 'not_found', '서류 파일이 없어요.');
    await audit(deps.db, { actorId: c.get('user').id, action: 'settlement_document.open', targetType: 'settlement_document', targetId: id });
    return c.json({ url: await deps.storage.createDownloadUrl(path, { expiresInSec: 300 }), expiresInSec: 300 });
  });
  app.post('/admin/settlement-documents/:id/verify', async (c) =>
    c.json({ document: await reviewSettlementDoc(deps.db, c.get('user').id, idParam(c, '서류가 없어요.'), true) }),
  );
  app.post('/admin/settlement-documents/:id/reject', async (c) => {
    const id = idParam(c, '서류가 없어요.');
    const { reason } = await readBody(c, docReasonBody);
    return c.json({ document: await reviewSettlementDoc(deps.db, c.get('user').id, id, false, reason) });
  });

  app.get('/admin/bank-payouts', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({
      enabled: await selfSettlementEnabled(deps.db),
      fileReady: !!deps.bankPayout,
      /** 켜져 있으면 승인하는 즉시 송금한다 */
      autoTransfer: await autoTransferReady(deps.db, deps.bankPayout),
      /** 연결된 송금 업체 이름. null이면 대량이체 파일만 */
      transferProvider: deps.bankPayout?.transfer?.name ?? null,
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
  // 자동 송금이 켜져 있으면 승인과 함께 보낸다. 꺼져 있으면 승인만(대량이체 파일로)
  app.post('/admin/bank-payouts/:id/approve', async (c) => {
    const id = idParam(c, '지급이 없어요.');
    const adminId = c.get('user').id;
    const payout = await approveBankPayout(deps.db, deps.bankPayout, adminId, id);
    return c.json({ payout: (await autoTransferReady(deps.db, deps.bankPayout)) ? await sendBankPayout(deps.db, deps.bankPayout, adminId, id) : payout });
  });
  // 자동 송금을 켜기 전에 승인해 둔 지급 보내기
  app.post('/admin/bank-payouts/:id/send', async (c) =>
    c.json({ payout: await sendBankPayout(deps.db, deps.bankPayout, c.get('user').id, idParam(c, '지급이 없어요.')) }),
  );
  // 결과를 기다리는 자동 송금을 지금 확인(예약 작업 /jobs/payouts와 같은 일)
  app.post('/admin/bank-payouts/sync', async (c) => c.json(await syncBankTransfers(deps.db, deps.bankPayout)));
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

  // 매달 세금 신고 자료. 목록은 주민등록번호를 가리고, 원문은 내려받는 파일에만(감사 기록)
  const monthOf = (v: string | undefined) => {
    if (!v || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw new BadRequest('달을 YYYY-MM으로 넣어 주세요.');
    return v;
  };
  app.get('/admin/tax-reports/:month', async (c) => c.json({ report: await getTaxReport(deps.db, monthOf(c.req.param('month'))) }));
  app.post('/admin/tax-reports/:month/export', async (c) => {
    const month = monthOf(c.req.param('month'));
    const { reason } = await readBody(c, reportExportBody);
    if (!deps.bankPayout) return fail(c, 503, 'self_settlement.no_key', '계좌 암호화 키가 설정되지 않았어요.');
    c.header('cache-control', 'no-store');
    return c.json(await exportTaxReport(deps.db, deps.bankPayout.accountKey, c.get('user').id, month, reason));
  });
  app.put('/admin/tax-reports/:month/filings/:kind', async (c) => {
    const month = monthOf(c.req.param('month'));
    const kind = c.req.param('kind');
    if (kind !== 'withholding' && kind !== 'local' && kind !== 'statement') throw new BadRequest('신고 종류가 올바르지 않아요.');
    return c.json({ report: await setTaxFiling(deps.db, c.get('user').id, month, kind, await readBody(c, filingBody)) });
  });

  app.get('/admin/tax-rules', async (c) => c.json({ rules: await listTaxRules(deps.db) }));
  app.post('/admin/tax-rules', async (c) => {
    const { confirmZero, ...input } = await readBody(c, taxRuleBody);
    if ((input.incomeRateBp === 0 || input.localRateBp === 0) && !confirmZero) return fail(c, 400, 'tax_rule.zero_unconfirmed', '세율이 0%예요. 맞는지 확인해 주세요.');
    return c.json({ rules: await createTaxRule(deps.db, c.get('user').id, input) }, 201);
  });
}
