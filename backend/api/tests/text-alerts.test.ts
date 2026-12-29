import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transitionOrder } from '../src/modules/orders/orderStates.js';
import { TEXT_EVENTS, variablesOf } from '../src/modules/texts/events.js';
import { createSolapiClient } from '../src/modules/texts/solapi.js';
import type { TextRequest, TextResult } from '../src/modules/texts/solapi.js';
import { dispatchTexts } from '../src/modules/texts/service.js';
import type { TextDeps } from '../src/modules/texts/service.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const NOON = new Date('2026-12-29T03:00:00Z'); // 한국 12시
const NIGHT = new Date('2026-12-29T14:00:00Z'); // 한국 23시

describe('알림톡 · 문자 자동 발송', () => {
  let w: World;
  let sent: TextRequest[];
  let answer: TextResult;
  let deps: TextDeps;
  const set = (key: string, value: unknown) =>
    w.db.query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
  const run = (now = NOON, d: TextDeps | undefined = deps) => dispatchTexts(w.db as any, d, now);
  const log = async () => (await w.db.query<any>('select event, channel, state, phone_last4, note from text_messages order by created_at, id')).rows;

  beforeEach(async () => {
    w = await makeWorld({ jobsToken: 'jobs-secret' });
    sent = [];
    answer = { state: 'sent', ref: 'M1' };
    deps = { client: { name: 'solapi', alimtalk: true, send: async (m) => (sent.push(m), answer) }, webBaseUrl: 'https://lesson-link.co/' };
    await set('text_alerts_enabled', true);
    await w.db.query(`update expert_profiles set contact_phone = '01011112222' where user_id = $1`, [w.expertId]);
    await w.userId('buyer1');
    await w.db.query(`update users set phone = '01033334444' where id = $1`, [await w.userId('buyer1')]);
  });

  async function submitted() {
    const orderId = await w.orderReady('buyer1');
    expect((await w.call('POST', `/orders/${orderId}/submissions`, 'buyer1', { mediaId: await w.upload('buyer1') })).status).toBe(201);
    return orderId;
  }

  it('새 코멘트 요청이 선생님 연락처로 한 번만 나간다(템플릿이 없으면 문자)', async () => {
    const orderId = await submitted();
    expect(await run()).toMatchObject({ sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('01011112222');
    expect(sent[0]!.template).toBeUndefined();
    expect(sent[0]!.text).toContain(`https://lesson-link.co/#/orders/${orderId}`);
    expect(sent[0]!.text).not.toMatch(/#\{/);
    expect(await log()).toEqual([{ event: 'order_new', channel: 'sms', state: 'sent', phone_last4: '2222', note: null }]);
    expect(await run()).toMatchObject({ sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it('관리자가 템플릿 id를 넣으면 알림톡으로, 끄면 보내지 않는다', async () => {
    const admin = await w.json(await w.call('GET', '/admin/text-alerts', 'w-admin'));
    expect(admin.events).toHaveLength(Object.keys(TEXT_EVENTS).length);
    expect((await w.call('GET', '/admin/text-alerts', 'buyer1')).status).toBe(403);
    expect((await w.call('PUT', '/admin/text-alerts/order_new', 'w-admin', { templateId: 'KA01TP1', enabled: true })).status).toBe(200);
    expect((await w.call('PUT', '/admin/text-alerts/nope', 'w-admin', { templateId: null, enabled: true })).status).toBe(404);
    const orderId = await submitted();
    await run();
    expect(sent[0]!.template).toMatchObject({ id: 'KA01TP1', variables: { 주소: `https://lesson-link.co/#/orders/${orderId}` } });
    expect(Object.keys(sent[0]!.template!.variables).sort()).toEqual(variablesOf(TEXT_EVENTS.order_new.body).sort());

    await w.call('PUT', '/admin/text-alerts/comment_arrived', 'w-admin', { templateId: null, enabled: false });
    await w.db.transaction(async (tx: any) => {
      await transitionOrder(tx, orderId, 'in_review', { actor: 'expert', userId: w.expertId });
      await transitionOrder(tx, orderId, 'feedback_completed', { actor: 'expert', userId: w.expertId });
    });
    await run();
    expect(sent).toHaveLength(1);
    const seen = await w.json(await w.call('GET', '/admin/text-alerts', 'w-admin'));
    expect(seen.recent[0]).toMatchObject({ event: 'order_new', channel: 'alimtalk', state: 'sent', phoneLast4: '2222' });
  });

  it('전체 스위치가 꺼진 동안 쌓인 알림은 나중에 켜도 나가지 않는다', async () => {
    await set('text_alerts_enabled', false);
    await submitted();
    expect(await run()).toMatchObject({ sent: 0, skipped: 1 });
    await set('text_alerts_enabled', true);
    expect(await run()).toEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(sent).toHaveLength(0);
  });

  it('알림톡을 끈 사람 · 번호가 없는 사람에게는 보내지 않고, 밤에는 아침까지 미룬다', async () => {
    await submitted();
    expect(await run(NIGHT)).toEqual({ sent: 0, skipped: 0, failed: 0 });
    await w.db.query(`insert into notification_settings (user_id, alimtalk) values ($1, false)`, [w.expertId]);
    expect(await run()).toMatchObject({ sent: 0, skipped: 1 });

    await w.db.query('delete from notification_settings');
    await w.db.query('update expert_profiles set contact_phone = null');
    await submitted();
    expect(await run()).toMatchObject({ sent: 0, skipped: 1 });
    expect((await log()).at(-1)).toMatchObject({ state: 'skipped', phone_last4: null });
    expect(sent).toHaveLength(0);
  });

  it('개발 환경에서는 시험 번호로만 실제로 보낸다', async () => {
    const dev = { ...deps, testNumbersOnly: true };
    await submitted();
    expect(await run(NOON, dev)).toMatchObject({ sent: 0, skipped: 1 });
    await set('text_test_numbers', '010-1111-2222, 01099998888');
    await submitted();
    expect(await run(NOON, dev)).toMatchObject({ sent: 1 });
    expect(sent).toHaveLength(1);
  });

  it('업체가 거절하거나 응답이 없으면 기록만 남기고 다시 보내지 않는다', async () => {
    await submitted();
    answer = { state: 'unknown', note: 'TimeoutError' };
    expect(await run()).toMatchObject({ sent: 0, failed: 1 });
    expect(await run()).toMatchObject({ sent: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    expect((await log())[0]).toMatchObject({ state: 'unknown', note: 'TimeoutError' });
  });

  it('선생님 심사 결과도 알림함과 문자로 알린다', async () => {
    const teacher = await w.userId('t-new');
    await w.db.query(`insert into expert_profiles (user_id, status, contact_phone) values ($1, 'pending', '01055556666')`, [teacher]);
    expect((await w.call('POST', `/admin/experts/${teacher}/reject`, 'w-admin', { reason: '사진을 바꿔 주세요' })).status).toBe(200);
    await run();
    expect(sent.at(-1)).toMatchObject({ to: '01055556666' });
    expect(sent.at(-1)!.text).toContain('심사 결과');
  });

  it('/jobs/push가 문자도 함께 보낸다(푸시 설정이 없어도)', async () => {
    const x = await makeWorld({ jobsToken: 'jobs-secret', texts: deps });
    const r = await x.call('POST', '/jobs/push', undefined, undefined, { 'x-jobs-token': 'jobs-secret' });
    expect(r.status).toBe(200);
    expect(await x.json(r)).toEqual({ texts: { sent: 0, skipped: 0, failed: 0 } });
  });
});

describe('솔라피 클라이언트', () => {
  const cfg = { apiKey: 'K', apiSecret: 'S', from: '0212345678', pfId: 'PF1' };
  const reply = (status: number, body: unknown) => vi.fn(async (_u: any, _i: any) => new Response(JSON.stringify(body), { status }));

  it('서명 · 본문 모양', async () => {
    const f = reply(200, { groupInfo: { groupId: 'G1' }, failedMessageList: [], messageList: [{ messageId: 'M1' }] });
    const c = createSolapiClient(cfg, f as any);
    expect(await c.send({ to: '01011112222', text: 't', template: { id: 'T1', variables: { 상품명: 'A' } } })).toEqual({ state: 'sent', ref: 'M1' });
    const [url, init] = f.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('https://api.solapi.com/messages/v4/send-many/detail');
    const auth = (init.headers as Record<string, string>).authorization!;
    const m = /^HMAC-SHA256 apiKey=K, date=(.+), salt=(\w+), signature=(\w+)$/.exec(auth)!;
    expect(m[3]).toBe(createHmac('sha256', 'S').update(m[1]! + m[2]!).digest('hex'));
    expect(JSON.parse(String(init.body)).messages[0]).toEqual({
      to: '01011112222',
      from: '0212345678',
      kakaoOptions: { pfId: 'PF1', templateId: 'T1', variables: { '#{상품명}': 'A' }, disableSms: false },
    });
  });

  it('거절 · 서버 오류 · 응답 없음을 나눈다', async () => {
    const send = (f: unknown) => createSolapiClient(cfg, f as any).send({ to: '01011112222', text: 't' });
    expect(await send(reply(200, { groupInfo: {}, failedMessageList: [{ statusCode: '3040', statusMessage: '등록되지 않은 발신번호' }] }))).toMatchObject({ state: 'failed' });
    expect(await send(reply(401, { errorCode: 'InvalidAPIKey', errorMessage: 'x' }))).toMatchObject({ state: 'failed', note: '401 InvalidAPIKey x' });
    expect(await send(reply(502, {}))).toMatchObject({ state: 'unknown' });
    expect(await send(vi.fn(async () => { throw new Error('net'); }))).toMatchObject({ state: 'unknown' });
  });
});
