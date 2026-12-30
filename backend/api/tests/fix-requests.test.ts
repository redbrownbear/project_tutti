import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 학생 → 선생님 코멘트 보완 요청(웹 v4 #20 #26) */
describe('코멘트 보완 요청', () => {
  let w: World;
  const JOBS = 'jobs-secret';
  const B = 'fx-buyer';
  const E = 'w-expert';
  let sub: string;

  beforeEach(async () => {
    w = await makeWorld({ jobsToken: JOBS });
  });

  async function delivered(): Promise<string> {
    const id = await w.orderReady(B);
    const s = await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B) });
    sub = (await w.json(s)).submission.id;
    await w.call('POST', `/orders/${id}/review/start`, E);
    await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${id}/review/finish`, E)).status).toBe(200);
    return id;
  }
  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  const runJobs = () => w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS });
  const setSetting = (key: string, value: unknown) =>
    w.db.query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [
      key,
      JSON.stringify(value),
    ]);

  it('시안 값(7일 · 3일 · 1번)이 들어 있다', async () => {
    const rows = await w.db.query<any>(`select key, value from app_settings where key like 'comment_fix_%' order by key`);
    expect(rows.rows).toEqual([
      { key: 'comment_fix_reply_days', value: 3 },
      { key: 'comment_fix_request_days', value: 7 },
      { key: 'comment_fix_request_max', value: 1 },
    ]);
  });

  it('도착 뒤 요청 → 자동 확정 멈춤 → 선생님이 고쳐 다시 보내기 → 횟수 끝', async () => {
    const id = await delivered();
    const o0 = await order(id);
    expect(o0.fixRequestOpenUntil).not.toBeNull();
    // 기타는 글 필수, 선생님은 요청 못 함
    expect((await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'other' })).status).toBe(400);
    expect((await w.call('POST', `/orders/${id}/fix-request`, E, { reasonCode: 'position' })).status).toBe(404);

    const res = await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'position', body: '2번 코멘트가 다른 마디예요' });
    expect(res.status).toBe(201);
    const o = (await w.json(res)).order;
    expect(o.fixRequest).toMatchObject({ status: 'waiting', reasonCode: 'position' });
    const days = (Date.parse(o.fixRequest.respondBy) - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(2.99);
    expect(o.fixRequestOpenUntil).toBeNull();
    // 선생님 목록에 표시 · 알림
    const list = await w.json(await w.call('GET', '/orders?role=expert', E));
    expect(list.orders.find((x: any) => x.id === id).fixRequestOpen).toBe(true);
    const n = await w.db.query<any>(`select title from notifications where title like '수강생이 코멘트 보완%'`);
    expect(n.rows).toHaveLength(1);

    // 자동 확정이 멈춘다
    await w.db.query(`update orders set delivered_at = now() - interval '8 days' where id = $1`, [id]);
    expect(await w.json(await runJobs())).toMatchObject({ autoConfirmed: 0 });

    // 요청이 열려 있으면 도착 뒤에도 코멘트를 고칠 수 있다
    expect((await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '위치 고쳤어요' })).status).toBe(201);
    const re = await w.call('POST', `/orders/${id}/fix-request/resend`, E);
    expect(re.status).toBe(200);
    expect((await w.json(re)).order.fixRequest.status).toBe('resent');
    // 다시 닫힌다
    expect((await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '또' })).status).toBe(409);
    // 1번 다 썼다
    expect((await order(id)).fixRequestOpenUntil).toBeNull();
    expect((await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'answer' })).status).toBe(409);
    // 자동 확정은 보완이 끝난 때부터 다시 센다
    expect(await w.json(await runJobs())).toMatchObject({ autoConfirmed: 0 });
    await w.db.query(`update comment_fix_requests set resolved_at = now() - interval '8 days'`);
    expect(await w.json(await runJobs())).toMatchObject({ autoConfirmed: 1 });
  });

  it('도착 후 기간이 지나면 요청할 수 없다', async () => {
    const id = await delivered();
    await w.db.query(`update orders set delivered_at = now() - interval '8 days' where id = $1`, [id]);
    expect((await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'marking' })).status).toBe(409);
    await w.db.query(`delete from app_settings where key = 'comment_fix_request_days'`);
    await w.db.query(`update orders set delivered_at = now() where id = $1`, [id]);
    expect((await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'marking' })).status).toBe(409);
  });

  it('답장 → 학생 이견이면 운영팀(신고)으로, 관리자가 마치면 신고도 해결', async () => {
    const id = await delivered();
    await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'answer' });
    expect((await w.call('POST', `/orders/${id}/fix-request/escalate`, B, {})).status).toBe(409); // 답 전
    expect((await w.call('POST', `/orders/${id}/fix-request/reply`, E, { body: '' })).status).toBe(400);
    const r = await w.call('POST', `/orders/${id}/fix-request/reply`, E, { body: '질문 답은 3쪽에 있어요' });
    expect((await w.json(r)).order.fixRequest).toMatchObject({ status: 'replied', replyBody: '질문 답은 3쪽에 있어요' });
    const esc = await w.call('POST', `/orders/${id}/fix-request/escalate`, B, { note: '3쪽에 없어요' });
    expect(esc.status).toBe(200);
    expect((await w.json(esc)).order.fixRequest).toMatchObject({ status: 'escalated', escalatedBy: 'buyer' });
    const rep = (await w.db.query<any>(`select target_type, target_id, reason, status from reports`)).rows;
    expect(rep).toEqual([{ target_type: 'order', target_id: id, reason: '코멘트 보완 요청 · 학생 이견', status: 'open' }]);
    // 운영팀 확인 중에는 자동 확정 안 함
    await w.db.query(`update orders set delivered_at = now() - interval '30 days' where id = $1`, [id]);
    await w.db.query(`update comment_fix_requests set resolved_at = now() - interval '30 days'`);
    expect(await w.json(await runJobs())).toMatchObject({ autoConfirmed: 0 });

    const list = await w.json(await w.call('GET', '/admin/fix-requests?status=escalated', 'w-admin'));
    expect(list.fixRequests).toHaveLength(1);
    expect((await w.call('GET', '/admin/fix-requests', 'w-expert')).status).toBe(403);
    const fid = list.fixRequests[0].id;
    expect((await w.call('POST', `/admin/fix-requests/${fid}/close`, 'w-admin', { note: '선생님과 확인해 보완 완료' })).status).toBe(200);
    expect((await w.call('POST', `/admin/fix-requests/${fid}/close`, 'w-admin', { note: '또' })).status).toBe(409);
    // 분쟁이 같이 닫히므로 학생에게 결과가 간다
    expect((await w.json(await w.call('GET', '/me/notifications', B))).notifications[0]).toMatchObject({ title: '알려 주신 주문 문제를 확인했어요', body: '선생님과 확인해 보완 완료' });
    expect((await w.db.query<any>(`select status from reports`)).rows[0].status).toBe('resolved');
    const detail = await w.json(await w.call('GET', `/admin/orders/${id}`, 'w-admin'));
    expect(detail.order.fixRequest.status).toBe('closed');
  });

  it('예약 작업: 답 기한이 지나면 운영팀으로 한 번만 넘긴다', async () => {
    await setSetting('comment_fix_reply_days', 3);
    const id = await delivered();
    await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'marking' });
    expect(await w.json(await runJobs())).toMatchObject({ fixRequestsEscalated: 0 });
    await w.db.query(`update comment_fix_requests set respond_by = now() - interval '1 minute'`);
    expect(await w.json(await runJobs())).toMatchObject({ fixRequestsEscalated: 1 });
    expect(await w.json(await runJobs())).toMatchObject({ fixRequestsEscalated: 0 });
    expect((await order(id)).fixRequest).toMatchObject({ status: 'escalated', escalatedBy: 'system' });
    expect((await w.db.query<any>(`select reason from reports`)).rows).toEqual([{ reason: '코멘트 보완 요청 · 선생님 답 기한 지남' }]);
    // 선생님은 이제 답할 수 없다
    expect((await w.call('POST', `/orders/${id}/fix-request/reply`, E, { body: '늦었어요' })).status).toBe(409);
  });

  it('기존 "코멘트에 문제가 있어요" 신고는 그대로 있다', async () => {
    const id = await delivered();
    expect((await w.call('POST', `/orders/${id}/report-issue`, B, { reason: '문제' })).status).toBe(200);
  });

  it('신고와 이견이 겹쳐도 처리 전인 신고는 하나다(어느 쪽이 먼저든 오류가 나지 않는다)', async () => {
    const reply = async () => {
      const id = await delivered();
      await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'answer' });
      await w.call('POST', `/orders/${id}/fix-request/reply`, E, { body: '3쪽에 있어요' });
      return id;
    };
    const rows = async (id: string) => (await w.db.query<any>(`select reason, detail from reports where target_id = $1`, [id])).rows;
    const a = await reply();
    expect((await w.call('POST', `/orders/${a}/fix-request/escalate`, B, { note: '없어요' })).status).toBe(200);
    expect((await w.call('POST', `/orders/${a}/report-issue`, B, { reason: '문제' })).status).toBe(409);
    expect(await rows(a)).toHaveLength(1);
    const b = await reply();
    expect((await w.call('POST', `/orders/${b}/report-issue`, B, { reason: '다른 곡이에요' })).status).toBe(200);
    expect((await w.call('POST', `/orders/${b}/fix-request/escalate`, B, { note: '3쪽에 없어요' })).status).toBe(200);
    const [r, ...more] = await rows(b);
    expect(more).toEqual([]);
    expect(r.reason).toBe('다른 곡이에요');
    expect(r.detail).toContain('3쪽에 없어요');
  });
});
