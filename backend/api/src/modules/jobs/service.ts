import type { Db } from '../../lib/db/types.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import { sendScheduleAlarms } from '../ops/scheduleAlarms.js';
import { recordNoResponse } from '../orders/noResponse.js';
import { escalateOverdueFixRequests } from '../orders/fixRequests.js';
import { expireLessonRequests, refundUnacceptedLessons } from '../orders/lessons.js';
import { expireLessonChanges } from '../lessons/changes.js';
import { transitionOrder } from '../orders/orderStates.js';
import { processRefund, refundOrder } from '../payments/service.js';
import type { PaymentDeps } from '../payments/service.js';
import { runSettlementJobs } from '../settlements/service.js';

const BATCH = 50;

export type OrderJobResult = {
  overdueRefunded: number;
  autoConfirmed: number;
  refundsRetried: number;
  settlementsCreated: number;
  settlementsPayable: number;
  /** 정산이 지급 대상이 되어 함께 지급 대상으로 옮긴 추천 보상 */
  referralRewardsPayable: number;
  lessonRequestsExpired: number;
  lessonsAutoRefunded: number;
  fixRequestsEscalated: number;
  /** 자료 보완 요청에 학생이 기한 안에 답하지 않아 코멘트 없이 확정된 주문 */
  materialFixExpired: number;
  /** 답 기한이 지난 레슨 시간 변경 요청 · 그중 취소 · 전액 환불된 것(하루 옮기기) */
  lessonChangesExpired: number;
  lessonChangesRefunded: number;
  /** 일정 마감 알림(3일 전 · 하루 전)을 받은 사람 수 */
  scheduleAlarms: number;
  errors: number;
};

/** 이 주문에 학생이 낸 문제 신고(분쟁) */
const ORDER_REPORT = `select 1 from reports r where r.target_type = 'order' and r.target_id = orders.id and r.reporter_id = orders.buyer_id`;

/**
 * 자동 확정 조건. 처리 전인 문제 신고(분쟁)가 없고, 학생 보완 요청이 답을 기다리거나 운영팀 확인 중이 아니며,
 * 도착(보완 요청 · 신고가 끝났으면 마지막으로 끝난 때)부터 정책 기간이 지났을 때. $1 = 기간(초).
 */
const AUTO_CONFIRMABLE = `status = 'feedback_completed'
  and (issue_reported_at is null
       or (not exists (${ORDER_REPORT} and r.status in ('open', 'reviewing')) and exists (${ORDER_REPORT} and r.status in ('resolved', 'dismissed'))))
  and not exists (select 1 from comment_fix_requests f where f.order_id = orders.id and f.status in ('waiting', 'escalated'))
  and greatest(delivered_at,
        (select max(f.resolved_at) from comment_fix_requests f where f.order_id = orders.id),
        (select max(r.resolved_at) from reports r where r.target_type = 'order' and r.target_id = orders.id and r.reporter_id = orders.buyer_id))
      <= now() - make_interval(secs => $1)`;

/** 자료 보완 요청(마지막 요청)부터 정책 기간이 지났는데 학생이 다시 올리지 않음. $1 = 기간(초) */
const MATERIAL_FIX_STALE = `status = 'revision_requested'
  and (select max(h.created_at) from order_status_history h where h.order_id = orders.id and h.to_status = 'revision_requested')
      <= now() - make_interval(secs => $1)`;

/** 단계 하나의 결과: 처리한 수와 실패한 수 */
type StepCount = { done: number; errors: number };

/**
 * 주문 예약 작업(Cloud Scheduler가 몇 분마다 부른다). 여러 번 불려도, 동시에 불려도 안전하다 —
 * 각 주문은 트랜잭션에서 잠근 뒤 조건을 다시 확인하고 상태 전이표를 거친다.
 * 단계는 서로 기대지 않는다: 한 단계가 통째로 실패해도 기록(errors)만 남기고 다음 단계로 넘어간다(정산이 막혔다고 환불까지 멈추지 않게).
 */
export async function runOrderJobs(db: Db, pg: PaymentDeps | undefined): Promise<OrderJobResult> {
  let errors = 0;
  const step = async <T>(name: string, fallback: T, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      console.error(`order job step failed: ${name}`, err);
      errors++;
      return fallback;
    }
  };
  const count = async (name: string, run: () => Promise<StepCount>): Promise<number> => {
    const r = await step(name, { done: 0, errors: 0 }, run);
    errors += r.errors;
    return r.done;
  };

  const overdueRefunded = await count('overdue refund', () => refundOverdue(db, pg));
  const autoConfirmed = await count('auto confirm', async () =>
    completeAfterDays(db, {
      due: AUTO_CONFIRMABLE,
      days: await getSetting<number>(db, 'order_auto_confirm_days'),
      orderBy: 'delivered_at',
      reason: '자동 확정',
    }),
  );
  // 선생님이 자료 보완을 요청했는데 학생이 기한 안에 다시 올리지 않음 → 코멘트 없이 그대로 확정 · 정산(웹 v15 12.20, 가정)
  const materialFixExpired = await count('material fix expire', async () =>
    completeAfterDays(db, {
      due: MATERIAL_FIX_STALE,
      days: await getSetting<number>(db, 'material_fix_reply_days'),
      orderBy: 'updated_at',
      reason: '자료 보완 기한 지남 · 코멘트 없이 정산',
    }),
  );
  const refundsRetried = await step('refund retry', 0, () => retryRefunds(db, pg));
  const settlement = await step('settlements', { created: 0, madePayable: 0, referralRewardsPayable: 0 }, () => runSettlementJobs(db));
  const lessonRequestsExpired = await step('lesson requests', 0, () => expireLessonRequests(db));
  const lessonsAutoRefunded = await step('unaccepted lessons', 0, () => refundUnacceptedLessons(db, pg));
  const fixRequestsEscalated = await step('fix requests', 0, () => escalateOverdueFixRequests(db));
  const changes = await step('lesson changes', { expired: 0, refunded: 0 }, () => expireLessonChanges(db, pg));

  const scheduleAlarms = await step('schedule alarms', 0, () => sendScheduleAlarms(db));

  return {
    overdueRefunded,
    autoConfirmed,
    refundsRetried,
    settlementsCreated: settlement.created,
    settlementsPayable: settlement.madePayable,
    referralRewardsPayable: settlement.referralRewardsPayable,
    lessonRequestsExpired,
    lessonsAutoRefunded,
    fixRequestsEscalated,
    materialFixExpired,
    lessonChangesExpired: changes.expired,
    lessonChangesRefunded: changes.refunded,
    scheduleAlarms,
    errors,
  };
}

/** 마감 초과 자동 전액 환불. 접수(submitted)에서 지남 = 수락하지 않음, 작성 중(in_review)에서 지남 = 완료 마감 초과 */
async function refundOverdue(db: Db, pg: PaymentDeps | undefined): Promise<StepCount> {
  const count: StepCount = { done: 0, errors: 0 };
  const { rows } = await db.query<{ id: string; status: 'submitted' | 'in_review' }>(
    `select id, status from orders where status in ('submitted', 'in_review') and due_at <= now() order by due_at limit ${BATCH}`,
  );
  for (const { id, status } of rows) {
    const noAccept = status === 'submitted';
    const reason = noAccept ? '선생님이 기한 안에 수락하지 않아 자동 취소 · 전액 환불' : '완료 마감 초과 자동 환불';
    try {
      await refundOrder(db, pg, id, { actor: 'system', userId: null, reason }, async (tx) => {
        const still = (
          await tx.query<{ ok: boolean }>(`select (status in ('submitted', 'in_review') and due_at <= now()) as ok from orders where id = $1`, [id])
        ).rows[0];
        if (!still?.ok) throw new SkipJob();
      });
      count.done++;
      await recordNoResponse(db, id, noAccept ? 'accept' : 'deliver');
      await notifyNoResponseRefund(db, id, noAccept);
    } catch (err) {
      if (err instanceof SkipJob) continue;
      console.error('overdue refund failed', id, err);
      count.errors++;
    }
  }
  return count;
}

/** 수강생에게: 환불 안내 + 주문 화면에서 비슷한 선생님을 추천한다 */
async function notifyNoResponseRefund(db: Db, orderId: string, noAccept: boolean): Promise<void> {
  const buyer = (await db.query<{ buyer_id: string }>('select buyer_id from orders where id = $1', [orderId])).rows[0]?.buyer_id;
  if (!buyer) return;
  await notify(db, buyer, {
    kind: 'order',
    title: noAccept ? '선생님이 기한 안에 수락하지 않아 취소하고 전액 환불했어요' : '선생님이 기한 안에 코멘트를 보내지 않아 전액 환불했어요',
    body: '비슷한 선생님을 추천해 드릴게요. 주문 화면에서 확인해 보세요.',
    link: `#/orders/${orderId}`,
  });
}

/**
 * 정책 기간(days)이 지난 주문을 확정(→ 정산)한다. 정책값이 없으면 아무것도 하지 않는다.
 * due = 대상 조건($1 = 기간 초). 주문마다 잠근 뒤 같은 조건을 다시 본다 — 그 사이 학생이 확정하거나 다시 올렸을 수 있다.
 */
async function completeAfterDays(db: Db, job: { due: string; days: number | null; orderBy: string; reason: string }): Promise<StepCount> {
  const count: StepCount = { done: 0, errors: 0 };
  if (typeof job.days !== 'number' || job.days <= 0) return count;
  const seconds = Math.round(job.days * 86400);
  const { rows } = await db.query<{ id: string }>(`select id from orders where ${job.due} order by ${job.orderBy} limit ${BATCH}`, [seconds]);
  for (const { id } of rows) {
    try {
      const done = await db.transaction(async (tx) => {
        const row = (await tx.query<{ ok: boolean }>(`select (${job.due}) as ok from orders where id = $2 for update`, [seconds, id])).rows[0];
        if (!row?.ok) return false;
        await transitionOrder(tx, id, 'completed', { actor: 'system', userId: null, reason: job.reason });
        return true;
      });
      if (done) count.done++;
    } catch (err) {
      console.error('order auto complete failed', job.reason, id, err);
      count.errors++;
    }
  }
  return count;
}

/** 결제사 취소가 실패해 환불 대기로 남은 주문. 방금 옮긴 주문(수강생 취소 처리 중)과 겹치지 않게 조금 지난 것만 */
async function retryRefunds(db: Db, pg: PaymentDeps | undefined): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    `select o.id from orders o
      where o.status = 'refund_requested'
        and (select max(h.created_at) from order_status_history h where h.order_id = o.id) <= now() - interval '5 minutes'
      order by o.updated_at limit ${BATCH}`,
  );
  let refunded = 0;
  for (const { id } of rows) if ((await processRefund(db, pg, id, '환불 재시도')) === 'refunded') refunded++;
  return refunded;
}

/** 잠근 뒤 다시 보니 대상이 아닌 주문 */
class SkipJob extends Error {}
