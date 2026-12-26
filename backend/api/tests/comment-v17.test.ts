import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 웹 v17: 확정 정책(수락 3일 · 수락 후 5일 · 자동 확인 7일), 신청 정보 칸, 자료 다시 올리기, 운영팀 확인 중 멈춤 */
describe('코멘트 v17', () => {
  let w: World;
  const JOBS = 'jobs-secret';
  const B = 'v17-buyer';
  const E = 'w-expert';
  const REQ = {
    goal: '콩쿠르 · 유학',
    goalGroup: 'major',
    eventName: '틴에이저 콩쿠르',
    eventDate: '2027년 3월',
    eventPart: '고등부 피아노',
    age: 17,
    currentSchool: 'high',
    questions: ['왼손이 자꾸 커져요', '페달은 어디서 떼나요'],
  };

  beforeEach(async () => {
    w = await makeWorld({ jobsToken: JOBS, payments: { toss: fakeToss().toss, clientKey: 'ck' } });
  });

  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  const subs = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}/submissions`, uid))).submissions;
  const runJobs = async () => w.json(await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS }));
  const settle = async (id: string) => (await w.db.query<any>('select status from settlements where order_id = $1', [id])).rows;
  const pdf = () => w.upload(B, { fileName: 's.pdf', mimeType: 'application/pdf' });

  async function paid(): Promise<string> {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    expect((await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw })).status).toBe(200);
    return id;
  }
  async function accepted(extra: Record<string, unknown> = {}): Promise<string> {
    const id = await paid();
    const r = await w.call('POST', `/orders/${id}/submissions`, B, {
      mediaId: await w.upload(B),
      scoreMediaId: await pdf(),
      pieceTitle: '쇼팽 녹턴 Op.9 No.2',
      anonymous: true,
      faceConfirmed: true,
      wantScores: false,
      request: REQ,
      ...extra,
    });
    expect(r.status).toBe(201);
    expect((await w.call('POST', `/orders/${id}/review/start`, E)).status).toBe(200);
    return id;
  }
  async function delivered(): Promise<string> {
    const id = await accepted();
    const sub = (await subs(id, E))[0].id;
    await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${id}/review/finish`, E)).status).toBe(200);
    return id;
  }

  it('마이그레이션 0096: 7일일 때만 5일로 바꾸고, 이미 수락한 주문의 마감은 줄이지 않는다', async () => {
    const sql = readFileSync(new URL('../../../database/migrations/0096_comment_deadline_5d.sql', import.meta.url), 'utf8');
    const set = (v: string) => w.db.query(`update app_settings set value = $1::jsonb where key = 'order_feedback_deadline_hours'`, [v]);
    const get = async () => (await w.db.query<any>(`select value from app_settings where key = 'order_feedback_deadline_hours'`)).rows[0].value;
    await set('168');
    const id = await accepted();
    const due = (await order(id)).dueAt;
    await w.db.exec(sql);
    expect(await get()).toBe(120);
    expect((await order(id)).dueAt).toBe(due);
    expect((Date.parse(due) - Date.now()) / 3600_000).toBeGreaterThan(167);
    await set('96');
    await w.db.exec(sql);
    expect(await get()).toBe(96);
  });

  it('신청 정보는 칸으로 저장되고 선생님 응답에도 그대로, note에도 같은 내용이 남는다. 이름은 안 나간다', async () => {
    await w.call('PATCH', '/me', B, { displayName: '진짜이름' });
    const id = await accepted();
    const [s] = await subs(id, E);
    expect(s.request).toEqual(REQ);
    expect(s.anonymous).toBe(true);
    expect(s.note).toContain('Q2. 페달은 어디서 떼나요');
    expect(s.note).toContain('[부문] 고등부 피아노');
    const texts = [
      await (await w.call('GET', `/orders/${id}`, E)).text(),
      await (await w.call('GET', '/orders?role=expert', E)).text(),
      await (await w.call('GET', `/orders/${id}/submissions`, E)).text(),
    ];
    for (const t of texts) expect(t).not.toContain('진짜이름');
    expect((await order(id, E)).piece).toEqual({ composer: null, title: '쇼팽 녹턴 Op.9 No.2', movement: null });
  });

  it('질문별 답: 번호를 붙여 저장하고 한 질문에 답은 하나, 예전처럼 번호 없이도 쓸 수 있다', async () => {
    const id = await accepted();
    const sub = (await subs(id, E))[0].id;
    const post = (b: Record<string, unknown>) => w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', ...b });
    const one = (await w.json(await post({ body: '왼손은 팔 무게로', questionNo: 1 }))).comment;
    expect(one.questionNo).toBe(1);
    expect((await post({ body: '또', questionNo: 1 })).status).toBe(409);
    expect((await post({ body: '번호 없음' })).status).toBe(201);
    expect((await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'time', atMs: 0, body: 'x', questionNo: 2 })).status).toBe(400);
    expect((await w.json(await w.call('PATCH', `/comments/${one.id}`, E, { body: '고침' }))).comment).toMatchObject({ questionNo: 1, body: '고침' });
    expect((await w.call('DELETE', `/comments/${one.id}`, E)).status).toBe(204);
    expect((await post({ body: '다시', questionNo: 1 })).status).toBe(201);
  });

  it('예전처럼 note만 낸 제출물은 request가 null이고 note 그대로다', async () => {
    const id = await accepted({ request: undefined, note: 'Q1. 예전 질문' });
    expect((await subs(id, E))[0]).toMatchObject({ request: null, note: 'Q1. 예전 질문' });
    expect((await w.call('POST', `/orders/${await paid()}/submissions`, B, { mediaId: await w.upload(B), request: { goal: 'x', hack: 1 } })).status).toBe(400);
  });

  it('자료 다시 올리기: 악보만 바꿔도 되고, 연주 · 신청 정보 · 익명은 이어받는다', async () => {
    const id = await accepted();
    const [first] = await subs(id);
    expect((await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '악보 2쪽이 흐려요' })).status).toBe(200);
    const o = await order(id);
    expect((Date.parse(o.materialDueAt) - Date.now()) / 86400_000).toBeCloseTo(3, 1);
    // 아무 파일도 안 고르면 막는다
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { resubmitNote: '음' })).status).toBe(400);
    const score = await pdf();
    const r = await w.call('POST', `/orders/${id}/submissions`, B, { scoreMediaId: score, resubmitNote: '2쪽을 다시 스캔했어요' });
    expect(r.status).toBe(201);
    const second = (await subs(id, E))[1];
    expect(second).toMatchObject({ anonymous: true, wantScores: false, request: REQ, resubmitNote: '2쪽을 다시 스캔했어요', carried: { media: true, score: false } });
    expect(second.media.id).toBe(first.media.id);
    expect(second.score.id).toBe(score);
    const back = await order(id);
    expect(back).toMatchObject({ status: 'in_review', materialDueAt: null });
    expect(Date.parse(back.resubmittedAt)).toBeGreaterThanOrEqual(Date.parse(back.materialRequestedAt));
  });

  it('자료 다시 올리기: 연주만 바꾸면 악보를 이어 쓴다. 익명이면 얼굴 확인을 다시 받는다', async () => {
    const id = await accepted();
    const [first] = await subs(id);
    await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '소리가 끊겨요' });
    const mediaId = await w.upload(B);
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId })).status).toBe(400);
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId, faceConfirmed: true })).status).toBe(201);
    const second = (await subs(id, E))[1];
    expect(second.carried).toEqual({ media: false, score: true });
    expect(second.score.id).toBe(first.score.id);
    // 이어 쓴 악보를 다른 주문에 또 낼 수는 없다
    const other = await paid();
    expect((await w.call('POST', `/orders/${other}/submissions`, B, { mediaId: await w.upload(B), scoreMediaId: first.score.id })).status).toBe(409);
  });

  it('처음 낼 때는 연주가 꼭 있어야 하고, 남길 말은 다시 올릴 때만', async () => {
    const id = await paid();
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { scoreMediaId: await pdf() })).status).toBe(400);
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B), resubmitNote: '?' })).status).toBe(400);
  });

  it('수락 기한이 지나면 전액 환불, 정산 없음 — 목록에 이유가 나온다', async () => {
    const id = await paid();
    await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B) });
    await w.db.query(`update orders set due_at = now() - interval '1 minute' where id = $1`, [id]);
    expect(await runJobs()).toMatchObject({ overdueRefunded: 1 });
    const list = (await w.json(await w.call('GET', '/orders?role=expert', E))).orders;
    expect(list.find((x: any) => x.id === id)).toMatchObject({ status: 'refunded', endReason: 'accept_timeout' });
    expect(await settle(id)).toEqual([]);
  });

  it('수락 후 마감이 지나면 전액 환불(deliver_timeout), 학생 취소는 buyer', async () => {
    const id = await accepted();
    await w.db.query(`update orders set due_at = now() - interval '1 minute' where id = $1`, [id]);
    await runJobs();
    expect(await order(id, E)).toMatchObject({ status: 'refunded', endReason: 'deliver_timeout' });
    expect(await settle(id)).toEqual([]);
    const c = await paid();
    await w.call('POST', `/orders/${c}/submissions`, B, { mediaId: await w.upload(B) });
    await w.call('POST', `/orders/${c}/cancel`, B, {});
    expect(await order(c)).toMatchObject({ status: 'refunded', endReason: 'buyer' });
  });

  it('자료를 3일 안에 다시 안 올리면 코멘트 없이 종료 · 정산 · 환불 없음', async () => {
    const id = await accepted();
    await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '흐려요' });
    await w.db.query(`update order_status_history set created_at = now() - interval '71 hours' where order_id = $1 and to_status = 'revision_requested'`, [id]);
    expect(await runJobs()).toMatchObject({ materialFixExpired: 0 });
    await w.db.query(`update order_status_history set created_at = now() - interval '73 hours' where order_id = $1 and to_status = 'revision_requested'`, [id]);
    expect(await runJobs()).toMatchObject({ materialFixExpired: 1, overdueRefunded: 0 });
    expect(await order(id)).toMatchObject({ status: 'completed', completedBy: 'no_material', deliveredAt: null, refundedAt: null });
    expect(await settle(id)).toHaveLength(1);
  });

  it('학생 확인 · 7일 뒤 자동 확인으로 정산된다', async () => {
    const a = await delivered();
    expect(await settle(a)).toEqual([]);
    expect((await w.call('POST', `/orders/${a}/complete`, B)).status).toBe(200);
    expect(await order(a)).toMatchObject({ completedBy: 'buyer' });
    expect(await settle(a)).toHaveLength(1);
    const b = await delivered();
    await w.db.query(`update orders set delivered_at = now() - interval '6 days 23 hours' where id = $1`, [b]);
    expect(await runJobs()).toMatchObject({ autoConfirmed: 0 });
    await w.db.query(`update orders set delivered_at = now() - interval '7 days 1 minute' where id = $1`, [b]);
    expect(await runJobs()).toMatchObject({ autoConfirmed: 1 });
    expect(await order(b)).toMatchObject({ completedBy: 'auto' });
    expect(await settle(b)).toHaveLength(1);
  });

  it('보완 답 기한이 지나면 예약 작업 전이라도 선생님은 답하거나 고칠 수 없고, 학생 확인 · 자동 확인 · 정산이 멈춘다', async () => {
    const id = await delivered();
    const sub = (await subs(id, E))[0].id;
    await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'answer' });
    const early = await w.call('POST', `/orders/${id}/complete`, B);
    expect(early.status).toBe(409);
    expect((await w.json(early)).error.code).toBe('order.fix_waiting');
    await w.db.query(`update comment_fix_requests set respond_by = now() - interval '1 minute'`);
    await w.db.query(`update orders set delivered_at = now() - interval '30 days' where id = $1`, [id]);

    const check = async () => {
      expect((await w.call('POST', `/orders/${id}/fix-request/reply`, E, { body: '늦은 답' })).status).toBe(409);
      expect((await w.call('POST', `/orders/${id}/fix-request/resend`, E)).status).toBe(409);
      expect((await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '늦게' })).status).toBe(409);
      const c = await w.call('POST', `/orders/${id}/complete`, B);
      expect(c.status).toBe(409);
      expect((await w.json(c)).error.code).toBe('order.under_review');
      expect(await order(id, E)).toMatchObject({ opsReview: 'late', fixRequestOpen: false });
      expect(await settle(id)).toEqual([]);
    };
    await check();
    expect(await runJobs()).toMatchObject({ fixRequestsEscalated: 1, autoConfirmed: 0 });
    await check();
    // 기존 관리자 기능으로 푼다: 처리 마침 → 학생이 확인할 수 있다
    const f = (await w.json(await w.call('GET', '/admin/fix-requests?status=escalated', 'w-admin'))).fixRequests[0];
    expect((await w.call('POST', `/admin/fix-requests/${f.id}/close`, 'w-admin', { note: '확인함' })).status).toBe(200);
    expect(await order(id)).toMatchObject({ opsReview: null });
    expect((await w.call('POST', `/orders/${id}/complete`, B)).status).toBe(200);
    expect(await settle(id)).toHaveLength(1);
  });

  it('운영팀 확인 중인 주문은 기존 관리자 환불로도 끝낼 수 있다(정산 없음)', async () => {
    const id = await delivered();
    await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'answer' });
    await w.db.query(`update comment_fix_requests set respond_by = now() - interval '1 minute'`);
    await runJobs();
    expect((await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', { reason: '운영팀 확인' })).status).toBe(200);
    expect(await order(id)).toMatchObject({ status: 'refunded', endReason: 'other', opsReview: null });
    expect(await settle(id)).toEqual([]);
  });

  it('선생님 답에 동의하지 않아 넘기면 dispute, 문제 신고는 issue — 처리하기 전에는 확인할 수 없다', async () => {
    const a = await delivered();
    await w.call('POST', `/orders/${a}/fix-request`, B, { reasonCode: 'answer' });
    await w.call('POST', `/orders/${a}/fix-request/reply`, E, { body: '3쪽에 있어요' });
    expect(await order(a)).toMatchObject({ opsReview: null, lastFix: { status: 'replied' } });
    await w.call('POST', `/orders/${a}/fix-request/escalate`, B, { note: '없어요' });
    expect(await order(a)).toMatchObject({ opsReview: 'dispute' });

    const b = await delivered();
    await w.call('POST', `/orders/${b}/report-issue`, B, { reason: '다른 곡 코멘트예요' });
    expect(await order(b)).toMatchObject({ opsReview: 'issue' });
    expect((await w.call('POST', `/orders/${b}/complete`, B)).status).toBe(409);
    await w.db.query(`update reports set status = 'resolved' where target_id = $1`, [b]);
    expect((await w.call('POST', `/orders/${b}/complete`, B)).status).toBe(200);
  });
});
