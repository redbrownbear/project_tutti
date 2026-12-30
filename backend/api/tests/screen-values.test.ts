import { beforeEach, describe, expect, it } from 'vitest';
import { maskStudentName } from '../src/modules/experts/publicName.js';
import { parseEventDate } from '../src/modules/submissions/requestGoal.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 시안이 보여 주는 값을 서버가 내려 주는지: 학생 이름 · 정산 예정, 알림 이름표, 일정 국제 · 국내, 목표 D-day */
describe('화면에 필요한 값', () => {
  let w: World;
  const B = 'sv-buyer';
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
    await w.call('PATCH', '/me', B, { displayName: '김하윤' });
  });

  async function submitted(extra: Record<string, unknown>): Promise<string> {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    expect((await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw })).status).toBe(200);
    const r = await w.call('POST', `/orders/${id}/submissions`, B, {
      mediaId: await w.upload(B),
      scoreMediaId: await w.upload(B, { fileName: 's.pdf', mimeType: 'application/pdf' }),
      pieceTitle: '쇼팽 녹턴 Op.9 No.2',
      faceConfirmed: true,
      wantScores: false,
      ...extra,
    });
    expect(r.status).toBe(201);
    return id;
  }
  const list = async (role: string, uid: string) => (await w.json(await w.call('GET', `/orders?role=${role}`, uid))).orders as any[];

  it('이름 가운데를 가린다', () => {
    expect(['김하윤', '남궁민수', '이솔', 'A', '  ', null].map((v) => maskStudentName(v))).toEqual(['김*윤', '남**수', '이*', 'A*', null, null]);
  });

  it('선생님은 익명이 아닌 학생의 가린 이름과 정산 예정 금액을 본다. 학생 쪽 응답에는 없다', async () => {
    await w.db.query(`delete from fee_policies`);
    await w.call('POST', '/admin/fee-policies', 'w-admin', { productType: 'crit', rateBp: 1500, fixedKrw: 0, note: '테스트' });
    const open = await submitted({ anonymous: false });
    const anon = await submitted({ anonymous: true });
    const rows = await list('expert', E);
    const one = (id: string) => rows.find((o) => o.id === id);
    const gross = one(open).amountKrw;
    expect(one(open)).toMatchObject({ studentName: '김*윤', anonymous: false, expectedNetKrw: gross - Math.floor(gross * 0.15) });
    expect(one(anon)).toMatchObject({ studentName: null, anonymous: true });
    const detail = (await w.json(await w.call('GET', `/orders/${open}`, E))).order;
    expect(detail).toMatchObject({ studentName: '김*윤', expectedNetKrw: one(open).expectedNetKrw });
    for (const id of [open, anon]) expect(await (await w.call('GET', `/orders/${id}`, E)).text()).not.toContain('김하윤');
    const mine = await list('buyer', B);
    expect(mine.every((o) => !('studentName' in o) && !('expectedNetKrw' in o))).toBe(true);
    // 결제한 금액 그대로 다 돌려받은 주문에는 정산 예정이 없다
    expect((await w.call('POST', `/orders/${anon}/cancel`, B, {})).status).toBe(200);
    expect((await list('expert', E)).find((o) => o.id === anon)?.expectedNetKrw ?? null).toBeNull();
  });

  it('수수료 정책이 없으면 정산 예정 금액을 지어내지 않는다', async () => {
    await w.db.query(`delete from fee_policies`);
    await submitted({ anonymous: false });
    expect((await list('expert', E))[0].expectedNetKrw).toBeNull();
  });

  it('알림: 결제 이름표와 금액, 코멘트 도착에는 선생님 이름과 곡', async () => {
    const id = await submitted({ anonymous: false });
    expect((await w.call('POST', `/orders/${id}/review/start`, E)).status).toBe(200);
    const sub = (await w.json(await w.call('GET', `/orders/${id}/submissions`, E))).submissions[0].id;
    await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${id}/review/finish`, E)).status).toBe(200);
    const n = (await w.json(await w.call('GET', '/me/notifications', B))).notifications as any[];
    const amount = (await list('buyer', B))[0].amountKrw as number;
    expect(n.find((x) => x.kind === 'pay')).toMatchObject({ title: `${amount.toLocaleString('ko-KR')}원 결제가 완료됐어요`, event: null });
    expect(n.find((x) => x.event === 'comment_arrived')).toMatchObject({ kind: 'order', title: expect.stringMatching(/ 선생님의 코멘트 노트가 도착했어요$/), body: '쇼팽 녹턴 Op.9 No.2' });
  });

  it('대회 날짜는 적은 만큼만 읽고, 모르면 지어내지 않는다', () => {
    const base = '2026-12-30';
    expect(parseEventDate('2027년 3월 14일', base)).toBe('2027-03-14');
    expect(parseEventDate('2027.3.14', base)).toBe('2027-03-14');
    expect(parseEventDate('언젠가', base)).toBeNull();
    expect(parseEventDate('2027년 2월 31일', base)).toBeNull();
    // 해를 안 적으면 다음에 오는 그 날
    expect([parseEventDate('3월 14일', base), parseEventDate('12월 31일', base)]).toEqual(['2027-03-14', '2026-12-31']);
  });

  it('일정: 국제 · 국내를 저장하고, 신청할 때 적은 대회가 목표로 나온다', async () => {
    const y = new Date().getFullYear() + 1;
    const add = (b: Record<string, unknown>) => w.call('POST', '/admin/schedules', 'w-admin', { kind: 'competition', title: '파가니니 콩쿠르', startsOn: `${y}-10-15`, ...b });
    const id = (await w.json(await add({ scope: 'international' }))).id;
    expect((await add({ scope: 'moon' })).status).toBe(400);
    expect((await w.json(await w.call('GET', '/schedules'))).schedules[0]).toMatchObject({ id, scope: 'international' });
    expect((await w.call('PATCH', `/admin/schedules/${id}`, 'w-admin', { scope: 'domestic' })).status).toBe(200);
    expect((await w.json(await w.call('GET', '/schedules'))).schedules[0].scope).toBe('domestic');

    expect((await w.json(await w.call('GET', '/me/schedules', B))).goal).toBeNull();
    await submitted({ anonymous: true, request: { goal: '콩쿠르 · 유학', goalGroup: 'major', eventName: '틴에이저 콩쿠르', eventDate: `${y}년 3월 14일` } });
    expect((await w.json(await w.call('GET', '/me/schedules', B))).goal).toEqual({ title: '틴에이저 콩쿠르', startsOn: `${y}-03-14` });
    expect((await w.json(await w.call('GET', '/me/schedules', E))).goal).toBeNull();
  });
});
