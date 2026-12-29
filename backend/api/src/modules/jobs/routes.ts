import { timingSafeEqual } from 'node:crypto';
import type { App, AppDeps } from '../../lib/context.js';
import { fail } from '../../lib/http.js';
import { dispatchPush } from '../push/service.js';
import { dispatchTexts } from '../texts/service.js';
import { collectCompetitions } from '../competitions/collect.js';
import { runFileJobs } from './files.js';
import { purgeRrn } from '../settlements/rrn.js';
import { runOrderJobs } from './service.js';
import { syncBankTransfers } from '../payouts/bankTransfer.js';
import { syncOpenPayouts } from '../payouts/service.js';
import { syncOpenPayplePayouts } from '../payouts/payple-service.js';
import { exportSharedData, importSharedData } from './sharedData.js';
import type { SharedData } from './sharedData.js';

/**
 * 예약 작업 — Cloud Scheduler가 X-Jobs-Token 헤더(비밀 값)를 붙여 부른다. 토큰이 설정되지 않았으면 503.
 * 사용자 로그인과는 따로다(사람이 부르는 API가 아님).
 *  - /jobs/orders: 몇 분마다(마감 환불 · 자동 확정 · 환불 재시도 · 정산 · 레슨 요청 만료)
 *  - /jobs/push:   1분마다(알림 푸시 · 알림톡 · 문자 발송)
 *  - /jobs/files:  하루 몇 번(파일 만료 · 원본 삭제)
 *  - /jobs/payouts: 30분~1시간마다(자동 송금 결과 · 지급대행 상태 확인 — 페이플 실행 · 결과 재확인, 토스 승인 반려 · 만료)
 *  - /jobs/competitions: 하루 한 번(콩쿠르 공식 페이지 → 일정 후보)
 *  - /jobs/shared-data: 사람이 한 번씩(DEV 공용 데이터 내보내기 GET → LIVE 가져오기 POST, sharedData.ts)
 */
export function registerJobRoutes(app: App, deps: AppDeps) {
  app.use('/jobs/*', async (c, next) => {
    if (!deps.jobsToken) return fail(c, 503, 'jobs.unavailable', '예약 작업이 설정되지 않았어요.');
    const given = Buffer.from(c.req.header('x-jobs-token') ?? '');
    const want = Buffer.from(deps.jobsToken);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      return fail(c, 401, 'auth.unauthorized', '토큰이 올바르지 않아요.');
    }
    await next();
  });

  app.post('/jobs/orders', async (c) => c.json(await runOrderJobs(deps.db, deps.payments)));

  app.post('/jobs/push', async (c) => {
    if (!deps.push && !deps.texts) return fail(c, 503, 'push.unavailable', '푸시 발송이 설정되지 않았어요.');
    const push = deps.push ? await dispatchPush(deps.db, deps.push) : undefined;
    // 알림톡 · 문자도 같은 주기로. 문자 쪽이 실패해도 푸시 결과는 그대로 돌려준다
    const texts = await dispatchTexts(deps.db, deps.texts).catch((err: unknown) => {
      console.error('text dispatch failed', err);
      return { error: true };
    });
    return c.json({ ...push, texts });
  });

  app.post('/jobs/payouts', async (c) => {
    if (!deps.payouts && !deps.paypleHub && !deps.bankPayout?.transfer) return fail(c, 503, 'payout.unavailable', '지급대행이 설정되지 않았어요.');
    // 페이플(지금) · 토스(예전 지급이 남아 있으면) 둘 다 확인한다
    // 한 업체 확인이 통째로 실패해도 나머지는 그대로 확인한다
    const sync = (name: string, run: () => Promise<{ checked: number; errors: number }>) =>
      run().catch((err: unknown) => {
        console.error('payout sync failed', name, err);
        return { checked: 0, errors: 1 };
      });
    const { paypleHub, payouts } = deps;
    const results = [
      ...(paypleHub ? [await sync('payple', () => syncOpenPayplePayouts(deps.db, paypleHub))] : []),
      ...(payouts ? [await sync('toss', () => syncOpenPayouts(deps.db, payouts))] : []),
      await sync('bank', () => syncBankTransfers(deps.db, deps.bankPayout)),
    ];
    return c.json({ checked: results.reduce((a, r) => a + r.checked, 0), errors: results.reduce((a, r) => a + r.errors, 0) });
  });

  app.post('/jobs/files', async (c) => {
    if (!deps.storage) return fail(c, 503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    // 보관 기간이 지난 주민등록번호도 같이 지운다(파일 정리가 실패해도 지우도록 먼저)
    const rrnPurged = await purgeRrn(deps.db);
    return c.json({ ...(await runFileJobs(deps.db, deps.storage)), rrnPurged });
  });

  app.post('/jobs/competitions', async (c) => c.json(await collectCompetitions(deps.db, deps.fetchPage, { force: c.req.query('force') === '1' })));

  app.get('/jobs/shared-data', async (c) => c.json(await exportSharedData(deps.db)));
  app.post('/jobs/shared-data', async (c) => c.json(await importSharedData(deps.db, (await c.req.json().catch(() => null)) as SharedData)));
}
