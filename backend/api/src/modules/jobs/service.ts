import type { Db } from '../../lib/db/types.js';
import { getSetting } from '../../lib/settings.js';
import { escalateOverdueFixRequests } from '../orders/fixRequests.js';
import { expireLessonRequests } from '../orders/lessons.js';
import { expireLessonChanges } from '../lessons/changes.js';
import { transitionOrder } from '../orders/orderStates.js';
import { processRefund, refundOrder } from '../payments/service.js';
import type { TossClient } from '../payments/toss.js';
import { runSettlementJobs } from '../settlements/service.js';

const BATCH = 50;

export type OrderJobResult = {
  overdueRefunded: number;
  autoConfirmed: number;
  refundsRetried: number;
  settlementsCreated: number;
  settlementsPayable: number;
  lessonRequestsExpired: number;
  fixRequestsEscalated: number;
  /** 답 기한이 지난 레슨 시간 변경 요청 · 그중 취소 · 전액 환불된 것(하루 옮기기) */
  lessonChangesExpired: number;
  lessonChangesRefunded: number;
  errors: number;
};

/**
 * 자동 확정 조건. 문제 신고가 없고, 학생 보완 요청이 답을 기다리거나 운영팀 확인 중이 아니며,
 * 도착(보완 요청이 끝났으면 마지막으로 끝난 때)부터 정책 기간이 지났을 때. $1 = 기간(초).
 */
const AUTO_CONFIRMABLE = `status = 'feedback_completed' and issue_reported_at is null
  and not exists (select 1 from comment_fix_requests f where f.order_id = orders.id and f.status in ('waiting', 'escalated'))
  and greatest(delivered_at, coalesce((select max(f.resolved_at) from comment_fix_requests f where f.order_id = orders.id), delivered_at))
      <= now() - make_interval(secs => $1)`;

/**
 * 주문 예약 작업(Cloud Scheduler가 몇 분마다 부른다). 여러 번 불려도, 동시에 불려도 안전하다 —
 * 각 주문은 트랜잭션에서 잠근 뒤 조건을 다시 확인하고 상태 전이표를 거친다.
 *  1. 마감 초과: 접수 · 작성 중인데 마감이 지난 주문 → 자동 전액 환불
 *  2. 자동 확정: 도착 후 정책 기간이 지났고 문제 신고가 없는 주문 → 확정(정책값이 없으면 하지 않음)
 *  3. 환불 재시도: 결제사 취소가 실패해 환불 대기로 남은 주문
 *  5. 레슨: 답변 기한이 지난 예약 요청 취소
 *  6. 학생 보완 요청: 선생님 답 기한이 지나면 운영팀으로
 *  4. 정산: 정책이 없어 못 만든 정산 채우기 · 지급 예정일이 지난 정산을 지급 대상으로
 */
export async function runOrderJobs(db: Db, toss: TossClient | undefined): Promise<OrderJobResult> {
  const result: OrderJobResult = {
    overdueRefunded: 0,
    autoConfirmed: 0,
    refundsRetried: 0,
    settlementsCreated: 0,
    settlementsPayable: 0,
    lessonRequestsExpired: 0,
    fixRequestsEscalated: 0,
    lessonChangesExpired: 0,
    lessonChangesRefunded: 0,
    errors: 0,
  };

  const overdue = await db.query<{ id: string }>(
    `select id from orders where status in ('submitted', 'in_review') and due_at <= now() order by due_at limit ${BATCH}`,
  );
  for (const { id } of overdue.rows) {
    try {
      let skipped = false;
      await refundOrder(db, toss, id, { actor: 'system', userId: null, reason: '피드백 마감 초과 자동 환불' }, async (tx) => {
        const still = (
          await tx.query<{ ok: boolean }>(
            `select (status in ('submitted', 'in_review') and due_at <= now()) as ok from orders where id = $1`,
            [id],
          )
        ).rows[0];
        if (!still?.ok) {
          skipped = true;
          throw new SkipJob();
        }
      });
      if (!skipped) result.overdueRefunded++;
    } catch (err) {
      if (!(err instanceof SkipJob)) {
        console.error('overdue refund failed', id, err);
        result.errors++;
      }
    }
  }

  const days = await getSetting<number>(db, 'order_auto_confirm_days');
  if (typeof days === 'number' && days > 0) {
    const due = await db.query<{ id: string }>(
      `select id from orders where ${AUTO_CONFIRMABLE} order by delivered_at limit ${BATCH}`,
      [Math.round(days * 86400)],
    );
    for (const { id } of due.rows) {
      try {
        const done = await db.transaction(async (tx) => {
          const ok = (
            await tx.query<{ ok: boolean }>(
              `select (${AUTO_CONFIRMABLE}) as ok from orders where id = $2 for update`,
              [Math.round(days * 86400), id],
            )
          ).rows[0]?.ok;
          if (!ok) return false;
          await transitionOrder(tx, id, 'completed', { actor: 'system', userId: null, reason: '자동 확정' });
          return true;
        });
        if (done) result.autoConfirmed++;
      } catch (err) {
        console.error('auto confirm failed', id, err);
        result.errors++;
      }
    }
  }

  // 방금 환불 대기로 옮긴 주문(수강생 취소 처리 중)과 겹치지 않게 조금 지난 것만
  const stuck = await db.query<{ id: string }>(
    `select o.id from orders o
      where o.status = 'refund_requested'
        and (select max(h.created_at) from order_status_history h where h.order_id = o.id) <= now() - interval '5 minutes'
      order by o.updated_at limit ${BATCH}`,
  );
  for (const { id } of stuck.rows) {
    if ((await processRefund(db, toss, id, '환불 재시도')) === 'refunded') result.refundsRetried++;
  }

  const st = await runSettlementJobs(db);
  result.settlementsCreated = st.created;
  result.settlementsPayable = st.madePayable;
  result.lessonRequestsExpired = await expireLessonRequests(db);
  try {
    result.fixRequestsEscalated = await escalateOverdueFixRequests(db);
  } catch (err) {
    console.error('fix request escalation failed', err);
    result.errors++;
  }
  const lc = await expireLessonChanges(db, toss);
  result.lessonChangesExpired = lc.expired;
  result.lessonChangesRefunded = lc.refunded;
  return result;
}

class SkipJob extends Error {}
