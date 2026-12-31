import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 크리틱 흐름: 결제 → 접수 → 작성 중 → (보완 요청) → 도착 → 확정 / 취소 · 환불, 예약 작업 */
describe('크리틱 주문 흐름', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  const JOBS = 'jobs-secret';
  const B = 'cr-buyer';
  const E = 'w-expert';

  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' }, jobsToken: JOBS });
  });

  async function setSetting(key: string, value: unknown) {
    await w.db.query(
      `insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`,
      [key, JSON.stringify(value)],
    );
  }
  /** 실제 결제(가짜 토스)를 거쳐 제출 대기까지 */
  async function paidOrder(): Promise<string> {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    const r = await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    expect(r.status).toBe(200);
    return orderId;
  }
  async function submit(orderId: string) {
    const res = await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) });
    expect(res.status).toBe(201);
    return (await w.json(res)).submission.id as string;
  }
  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  const runJobs = (token = JOBS) => w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': token });
  /** 시간이 흐른 것처럼 주문의 시각 칸을 당긴다 */
  const ago = (id: string, col: string, sql: string) => w.db.query(`update orders set ${col} = ${sql} where id = $1`, [id]);

  const clearSetting = (key: string) => w.db.query('delete from app_settings where key = $1', [key]);

  it('임시값(수락 72시간 · 수락 후 완료 120시간 · 자동 확정 7일)이 들어 있다', async () => {
    const rows = await w.db.query<any>(
      `select key, value from app_settings where key in ('order_feedback_deadline_hours', 'order_auto_confirm_days', 'order_accept_hours') order by key`,
    );
    expect(rows.rows).toEqual([
      { key: 'order_accept_hours', value: 72 },
      { key: 'order_auto_confirm_days', value: 7 },
      { key: 'order_feedback_deadline_hours', value: 120 },
    ]);
  });

  it('수락 기한: 접수하면 수락 기한, 수락하면 그때부터 완료 마감이 잡힌다', async () => {
    const id = await paidOrder();
    await submit(id);
    let h = (Date.parse((await order(id)).dueAt) - Date.now()) / 3600_000;
    expect(h).toBeGreaterThan(71.9);
    expect(h).toBeLessThanOrEqual(72);
    await w.call('POST', `/orders/${id}/review/start`, E);
    h = (Date.parse((await order(id)).dueAt) - Date.now()) / 3600_000;
    expect(h).toBeGreaterThan(119.9);
    expect(h).toBeLessThanOrEqual(120);
  });

  it('예약 작업: 수락 기한이 지나면 자동 취소 · 전액 환불, 무응답이 기록되고 수강생에게 알린다', async () => {
    const id = await paidOrder();
    await submit(id);
    await ago(id, 'due_at', `now() - interval '1 minute'`);
    expect(await w.json(await runJobs())).toMatchObject({ overdueRefunded: 1 });
    const o = await order(id);
    expect(o).toMatchObject({ status: 'refunded', noResponse: 'accept' });
    const rec = await w.db.query<any>('select stage from expert_no_responses where order_id = $1', [id]);
    expect(rec.rows).toEqual([{ stage: 'accept' }]);
    const n = await w.db.query<any>(`select n.title from notifications n join users u on u.id = n.user_id where u.firebase_uid = $1 order by n.created_at desc limit 1`, [B]);
    expect(n.rows[0]?.title ?? '').toContain('수락');
  });

  it('무응답이 쌓이면 경고 후 접수를 멈춘다(정책값 없으면 아무것도 안 함)', async () => {
    const paused = async () =>
      (await w.db.query<any>(`select p.intake_paused from expert_profiles p join users u on u.id = p.user_id where u.firebase_uid = $1`, [E])).rows[0].intake_paused;
    const miss = async () => {
      const id = await paidOrder();
      await submit(id);
      await ago(id, 'due_at', `now() - interval '1 minute'`);
      await runJobs();
    };
    await miss();
    expect(await paused()).toBe(false);
    await setSetting('expert_no_response_warn_count', 2);
    await setSetting('expert_no_response_pause_count', 3);
    await miss();
    expect(await paused()).toBe(false);
    await miss();
    expect(await paused()).toBe(true);
  });

  it('수락 기한 정책이 없으면 접수 때 완료 마감을 잡는다(둘 다 없으면 마감 없음)', async () => {
    await clearSetting('order_accept_hours');
    await clearSetting('order_feedback_deadline_hours');
    const a = await paidOrder();
    await submit(a);
    expect((await order(a)).dueAt).toBeNull();

    await setSetting('order_feedback_deadline_hours', 120);
    const b = await paidOrder();
    await submit(b);
    const o = await order(b);
    const hours = (Date.parse(o.dueAt) - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(119.9);
    expect(hours).toBeLessThanOrEqual(120);
  });

  it('작성 시작 전에는 수강생이 취소하면 전액 환불', async () => {
    const id = await paidOrder();
    await submit(id);
    const res = await w.call('POST', `/orders/${id}/cancel`, B, { reason: '곡을 바꿀래요' });
    expect(res.status).toBe(200);
    const o = (await w.json(res)).order;
    expect(o.status).toBe('refunded');
    expect(o.refundedAt).not.toBeNull();
    expect(t.calls.filter((c) => c.op === 'cancel')).toEqual([{ op: 'cancel', key: `refund-${id}` }]);
    const pay = (await w.db.query<any>('select status, canceled_krw from payments where order_id = $1', [id])).rows[0];
    expect(pay).toMatchObject({ status: 'canceled' });
  });

  it('작성을 시작하면 수강생은 취소할 수 없다', async () => {
    const id = await paidOrder();
    await submit(id);
    await w.call('POST', `/orders/${id}/review/start`, E);
    const res = await w.call('POST', `/orders/${id}/cancel`, B, {});
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('order.review_started');
    expect((await order(id)).status).toBe('in_review');
  });

  it('보완 요청: 마감이 멈추고, 다시 내면 남은 시간만큼 이어지며 작성 중으로 돌아간다', async () => {
    await setSetting('order_feedback_deadline_hours', 120);
    const id = await paidOrder();
    await submit(id);
    await w.call('POST', `/orders/${id}/review/start`, E);
    // 이틀이 지났다고 치면 남은 시간은 72시간
    await ago(id, 'due_at', `now() + interval '72 hours'`);
    const rq = await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '악보 3쪽이 빠졌어요' });
    expect(rq.status).toBe(200);
    let o = (await w.json(rq)).order;
    expect(o).toMatchObject({ status: 'revision_requested', dueAt: null });
    expect(o.deadlineRemainingSec).toBeGreaterThan(72 * 3600 - 10);
    // 수강생은 보완 요청 중에도(작성 시작 뒤라) 취소할 수 없다
    expect((await w.call('POST', `/orders/${id}/cancel`, B, {})).status).toBe(409);
    // 보완 요청 중에는 마감 초과 작업 대상이 아니다
    expect(await w.json(await runJobs())).toMatchObject({ overdueRefunded: 0 });

    await submit(id);
    o = await order(id);
    expect(o.status).toBe('in_review');
    expect(o.deadlineRemainingSec).toBeNull();
    const left = (Date.parse(o.dueAt) - Date.now()) / 3600_000;
    expect(left).toBeGreaterThan(71.9);
    expect(left).toBeLessThanOrEqual(72);
    const hist = (await order(id, E)).history.map((h: any) => h.to);
    expect(hist.slice(-3)).toEqual(['in_review', 'revision_requested', 'in_review']);
  });

  it('수락하기 전에는 자료를 다시 요청할 수 없고(코멘트 없이 정산되는 구멍), 수강생은 취소할 수 있다', async () => {
    const id = await paidOrder();
    await submit(id);
    const r = await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '소리가 작아요' });
    expect(r.status).toBe(409);
    expect((await w.json(r)).error.code).toBe('order.not_accepted');
    expect((await order(id)).status).toBe('submitted');
    expect((await w.json(await w.call('POST', `/orders/${id}/cancel`, B, {}))).order.status).toBe('refunded');
  });

  it('보완 요청은 사유가 있어야 하고 선생님만', async () => {
    const id = await paidOrder();
    await submit(id);
    expect((await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '' })).status).toBe(400);
    expect((await w.call('POST', `/orders/${id}/revision-request`, B, { reason: '왜' })).status).toBe(404);
  });

  it('예약 작업: 토큰이 없거나 틀리면 막는다', async () => {
    expect((await runJobs('wrong')).status).toBe(401);
    const plain = await makeWorld();
    expect((await plain.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS })).status).toBe(503);
  });

  it('예약 작업: 마감이 지난 주문은 자동 전액 환불, 지나지 않은 주문은 그대로', async () => {
    await setSetting('order_feedback_deadline_hours', 120);
    const late = await paidOrder();
    await submit(late);
    await w.call('POST', `/orders/${late}/review/start`, E);
    await ago(late, 'due_at', `now() - interval '1 minute'`);
    const fine = await paidOrder();
    await submit(fine);

    const r = await runJobs();
    expect(r.status).toBe(200);
    expect(await w.json(r)).toMatchObject({ overdueRefunded: 1, autoConfirmed: 0, refundsRetried: 0, errors: 0 });
    expect((await order(late)).status).toBe('refunded');
    expect((await order(fine)).status).toBe('submitted');
    // 다시 돌려도 두 번 환불하지 않는다
    expect(await w.json(await runJobs())).toMatchObject({ overdueRefunded: 0 });
    expect(t.calls.filter((c) => c.op === 'cancel')).toHaveLength(1);
  });

  async function delivered(): Promise<string> {
    const id = await paidOrder();
    const sub = await submit(id);
    await w.call('POST', `/orders/${id}/review/start`, E);
    await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${id}/review/finish`, E)).status).toBe(200);
    return id;
  }

  it('도착하면 마감이 풀리고 도착 시각이 남는다', async () => {
    await setSetting('order_feedback_deadline_hours', 120);
    const id = await delivered();
    expect(await order(id)).toMatchObject({ status: 'feedback_completed', dueAt: null });
    expect((await order(id)).deliveredAt).not.toBeNull();
  });

  it('예약 작업: 정책 기간이 지나면 자동 확정, 문제 신고가 있으면 멈춤, 정책값 없으면 안 함', async () => {
    await clearSetting('order_auto_confirm_days');
    const a = await delivered();
    const b = await delivered();
    await ago(a, 'delivered_at', `now() - interval '8 days'`);
    await ago(b, 'delivered_at', `now() - interval '8 days'`);
    expect(await w.json(await runJobs())).toMatchObject({ autoConfirmed: 0 });

    const rep = await w.call('POST', `/orders/${b}/report-issue`, B, { reason: '2쪽 필기가 안 보여요' });
    expect(rep.status).toBe(200);
    expect((await w.json(rep)).order.issueReportedAt).not.toBeNull();
    expect((await w.call('POST', `/orders/${b}/report-issue`, B, { reason: '또' })).status).toBe(409);
    const reports = await w.db.query<any>(`select target_type, reason from reports where target_id = $1`, [b]);
    expect(reports.rows).toEqual([{ target_type: 'order', reason: '2쪽 필기가 안 보여요' }]);

    await setSetting('order_auto_confirm_days', 7);
    expect(await w.json(await runJobs())).toMatchObject({ autoConfirmed: 1 });
    expect((await order(a)).status).toBe('completed');
    expect((await order(b)).status).toBe('feedback_completed');
  });

  it('결제사 취소가 실패하면 환불 대기로 남고, 예약 작업이 다시 시도한다', async () => {
    const id = await paidOrder();
    const realCancel = t.toss.cancel;
    t.toss.cancel = async () => {
      throw new Error('network');
    };
    const res = await w.call('POST', `/orders/${id}/cancel`, B, {});
    expect((await w.json(res)).order.status).toBe('refund_requested');
    t.toss.cancel = realCancel;
    await w.db.query(`update order_status_history set created_at = now() - interval '10 minutes' where order_id = $1`, [id]);
    expect(await w.json(await runJobs())).toMatchObject({ refundsRetried: 1 });
    expect((await order(id)).status).toBe('refunded');
  });
});
