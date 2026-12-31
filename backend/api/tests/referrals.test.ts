import { beforeEach, describe, expect, it } from 'vitest';
import { computeReferralReward } from '../src/modules/referrals/service.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('추천 보상', () => {
  let w: World;
  const B = 'rf-buyer';
  const E = 'w-expert';
  const FRIEND = 'rf-friend';
  const ADMIN = 'w-admin';
  const JOBS = 'j';
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' }, jobsToken: JOBS });
  });

  const myReferral = async (uid: string) => (await w.json(await w.call('GET', '/me/referral', uid))).referral;
  const setEvent = async (startOffsetH: number, endOffsetH: number) => {
    for (const [key, h] of [
      ['referral_event_starts_at', startOffsetH],
      ['referral_event_ends_at', endOffsetH],
    ] as const) {
      const res = await w.call('PUT', `/admin/settings/${key}`, ADMIN, { value: new Date(Date.now() + h * 3600_000).toISOString(), reason: '테스트' });
      expect(res.status).toBe(200);
    }
  };
  /** 기존 선생님(w-expert)을 FRIEND가 추천한 것으로(가입 때 붙은 것처럼 DB에서 바로) */
  const referExpert = async (referrerUid = FRIEND) =>
    w.db.query('update expert_profiles set referred_by = $2, referred_at = now() where user_id = $1', [
      w.expertId,
      await w.userId(referrerUid),
    ]);

  /** 실제 결제 → 제출 → 작성 → 보내기까지 */
  async function delivered(): Promise<string> {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) }));
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    await w.call('POST', `/submissions/${submission.id}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
    // 정산은 학생이 확인(또는 자동 확정)할 때 생긴다(웹 v15 12.20)
    expect((await w.call('POST', `/orders/${orderId}/complete`, B)).status).toBe(200);
    return orderId;
  }
  const rewards = async () =>
    (await w.db.query<any>('select referrer_id, expert_id, order_id, gross_krw::int as gross, fee_krw::int as fee, amount_krw::int as amount, status from referral_rewards'))
      .rows;

  it('보상 금액 = floor(결제 금액 × 비율), 수수료를 넘지 않는다', () => {
    expect(computeReferralReward(30000, 10000, 3)).toBe(900);
    expect(computeReferralReward(33333, 4999, 3)).toBe(999);
    expect(computeReferralReward(30000, 500, 3)).toBe(500);
    expect(computeReferralReward(30000, 0, 3)).toBe(0);
    expect(computeReferralReward(10000, 1500, 2.5)).toBe(250);
  });

  it('내 추천 코드는 처음 볼 때 만들고 그대로 유지된다 · 비율 3% · 이벤트는 2026-12-11부터, 끝은 정하지 않아 계속', async () => {
    const a = await myReferral(FRIEND);
    expect(a.code).toMatch(/^[A-Z0-9]{8}$/);
    expect((await myReferral(FRIEND)).code).toBe(a.code);
    expect(a).toMatchObject({
      referredTeachers: 0,
      totals: { pendingKrw: 0, payableKrw: 0, paidKrw: 0, cancelledKrw: 0 },
      event: { active: true, startsAt: '2026-12-10T15:00:00.000Z', endsAt: null, rewardPct: 3 },
    });
    // 코드 확인: 소문자로 넣어도 찾고, 내 코드는 안 된다
    const found = await w.call('GET', `/referral-codes/${a.code.toLowerCase()}`, 'someone');
    expect(found.status).toBe(200);
    expect((await w.json(found)).referrer).toEqual({ displayName: null });
    expect((await w.call('GET', `/referral-codes/${a.code}`, FRIEND)).status).toBe(400);
    expect((await w.call('GET', '/referral-codes/NOPE9999', 'someone')).status).toBe(404);
  });

  it('선생님 가입 때 추천 코드: 자기 코드 · 없는 코드는 안 되고, 한 명만 · 바꿀 수 없다', async () => {
    const code = (await myReferral(FRIEND)).code;
    const other = (await myReferral('rf-other')).code;
    const T = 'rf-teacher';
    const selfCode = (await myReferral(T)).code;
    expect((await w.call('POST', '/experts/profile', T, { displayName: '새 선생님', referralCode: selfCode })).status).toBe(400);
    expect((await w.call('POST', '/experts/profile', T, { displayName: '새 선생님', referralCode: 'ZZZZ2222' })).status).toBe(400);
    // 실패한 가입은 남지 않는다
    expect((await w.json(await w.call('GET', '/experts/profile', T))).profile).toBeNull();
    const created = await w.call('POST', '/experts/profile', T, { displayName: '새 선생님', referralCode: code });
    expect(created.status).toBe(201);
    expect((await w.json(created)).profile.referrer).toEqual({ displayName: null });
    // 같은 코드는 그대로 통과, 다른 코드는 거부
    expect((await w.call('PATCH', '/experts/profile', T, { referralCode: code })).status).toBe(200);
    const changed = await w.call('PATCH', '/experts/profile', T, { referralCode: other });
    expect(changed.status).toBe(409);
    expect((await w.json(changed)).error.code).toBe('referral.already_set');
    // DB에서도 바꿀 수 없다
    await expect(w.db.query(`update expert_profiles set referred_by = null where user_id = (select id from users where firebase_uid = $1)`, [T])).rejects.toThrow();
    expect((await myReferral(FRIEND)).referredTeachers).toBe(1);
    // 관리자 심사 목록에 추천한 분
    await w.call('PATCH', '/experts/profile', T, { headline: '소개', lessonGoals: ['hobby'], lessonModes: ['comment'], categoryIds: [(await w.db.query<any>(`select id from categories where slug = 'music-voice'`)).rows[0].id] });
    await w.call('POST', '/experts/profile/submit', T);
    const { experts } = await w.json(await w.call('GET', '/admin/experts?status=pending', ADMIN));
    expect(experts.find((x: any) => x.displayName === '새 선생님').referrer).toMatchObject({ id: await w.userId(FRIEND) });
  });

  it('추천 코드는 심사 신청 전에만: 저장해 둔 프로필에는 나중에 넣을 수 있고, 반려된 뒤에는 안 된다', async () => {
    const code = (await myReferral(FRIEND)).code;
    const T = 'rf-later';
    const vocal = (await w.db.query<any>(`select id from categories where slug = 'music-voice'`)).rows[0].id;
    await w.call('POST', '/experts/profile', T, { displayName: '나중', headline: '소개', categoryIds: [vocal], lessonGoals: ['hobby'], lessonModes: ['comment'] });
    expect((await w.call('PATCH', '/experts/profile', T, { referralCode: code })).status).toBe(200);

    const R = 'rf-rejected';
    const { profile } = await w.json(await w.call('POST', '/experts/profile', R, { displayName: '반려', headline: '소개', categoryIds: [vocal], lessonGoals: ['hobby'], lessonModes: ['comment'] }));
    await w.call('POST', '/experts/profile/submit', R);
    await w.call('POST', `/admin/experts/${profile.id}/reject`, ADMIN, { reason: '서류 부족' });
    const late = await w.call('PATCH', '/experts/profile', R, { referralCode: code });
    expect(late.status).toBe(409);
    expect((await w.json(late)).error.code).toBe('referral.too_late');
  });

  it('이벤트가 꺼져 있으면(시작 값 없음) 보상이 쌓이지 않는다 · 끝 값이 없으면 계속 진행', async () => {
    await w.db.query(`delete from app_settings where key = 'referral_event_starts_at'`);
    expect((await myReferral(FRIEND)).event.active).toBe(false);
    await referExpert();
    await delivered();
    expect(await rewards()).toEqual([]);
  });

  it('이벤트 기간 안에 결제된 주문만: 3% 보상, 선생님 정산액은 그대로', async () => {
    await myReferral(FRIEND);
    await referExpert();
    await setEvent(-24, 24);
    const orderId = await delivered();
    const st = (await w.json(await w.call('GET', '/settlements', E))).settlements[0];
    expect(st).toMatchObject({ grossKrw: 30000, feeKrw: 10000, netKrw: 20000 });
    expect(await rewards()).toEqual([
      { referrer_id: await w.userId(FRIEND), expert_id: w.expertId, order_id: orderId, gross: 30000, fee: 10000, amount: 900, status: 'pending' },
    ]);
    expect((await myReferral(FRIEND)).totals).toMatchObject({ pendingKrw: 900 });
    // 추천받지 않은 사람(구매자)에게는 없다
    expect((await myReferral(B)).totals.pendingKrw).toBe(0);
  });

  it('이벤트가 끝난 뒤(또는 시작 전) 결제한 주문은 보상하지 않는다', async () => {
    await myReferral(FRIEND);
    await referExpert();
    await setEvent(-48, -24);
    await delivered();
    await setEvent(24, 48);
    await delivered();
    expect(await rewards()).toEqual([]);
  });

  it('보상은 그 주문의 플랫폼 수수료를 넘지 않는다', async () => {
    await myReferral(FRIEND);
    await referExpert();
    await setEvent(-24, 24);
    await w.call('POST', '/admin/fee-policies', ADMIN, { productType: 'crit', rateBp: 0, fixedKrw: 500, note: '테스트' });
    await delivered();
    expect((await rewards())[0]).toMatchObject({ fee: 500, amount: 500 });
  });

  it('직접 추천만: 추천한 선생님이 다시 추천한 선생님의 주문은 그 선생님에게만', async () => {
    await myReferral(FRIEND);
    // FRIEND → 중간 선생님(MID) → w-expert
    const MID = 'rf-mid';
    const vocal = (await w.db.query<any>(`select id from categories where slug = 'music-voice'`)).rows[0].id;
    await w.call('POST', '/experts/profile', MID, { displayName: '중간', headline: '소개', categoryIds: [vocal], lessonGoals: ['hobby'], lessonModes: ['comment'], referralCode: (await myReferral(FRIEND)).code });
    await referExpert(MID);
    await setEvent(-24, 24);
    await delivered();
    const rows = await rewards();
    expect(rows).toHaveLength(1);
    expect(rows[0].referrer_id).toBe(await w.userId(MID));
    expect((await myReferral(FRIEND)).totals.pendingKrw).toBe(0);
  });

  it('지급 전 환불이면 보상은 취소된다', async () => {
    await myReferral(FRIEND);
    await referExpert();
    await setEvent(-24, 24);
    const orderId = await delivered();
    const { transitionOrder } = await import('../src/modules/orders/orderStates.js');
    await w.db.transaction((tx: any) => transitionOrder(tx, orderId, 'refund_requested', { actor: 'admin', userId: null }));
    expect((await rewards())[0].status).toBe('cancelled');
    expect((await myReferral(FRIEND)).totals).toMatchObject({ pendingKrw: 0, cancelledKrw: 900 });
  });

  it('정산이 지급 대상이 되면 보상도 지급 대상, 관리자가 한 달 치를 한 번에 지급 완료로 기록(감사 로그) · 그 뒤 환불은 그대로', async () => {
    await myReferral(FRIEND);
    await referExpert();
    await setEvent(-24, 24);
    const orderId = await delivered();
    const second = await delivered();
    const late = await delivered();
    const { month, prev } = (await w.db.query<any>(
      `select to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM') as month, to_char((now() at time zone 'Asia/Seoul') - interval '1 month', 'YYYY-MM') as prev`)).rows[0];
    // 앞의 두 건은 지난달 마지막 순간 · 두 달 전, 나머지 한 건은 이번 달
    await w.db.query(`update referral_rewards set created_at = ($2::date::timestamp at time zone 'Asia/Seoul') - interval '1 second' where order_id = $1`, [orderId, `${month}-01`]);
    await w.db.query(`update referral_rewards set created_at = now() - interval '62 days' where order_id = $1`, [second]);
    const referrerId = await w.userId(FRIEND);
    const pay = (body: Record<string, unknown>) => w.call('POST', '/admin/referral-payouts/mark-paid', ADMIN, { referrerId, month: prev, amountKrw: 1800, ...body });
    expect((await pay({})).status).toBe(409);
    await w.db.query(`update settlements set payable_at = now() - interval '1 minute'`);
    const job = await w.json(await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS }));
    expect(job).toMatchObject({ settlementsPayable: 3, referralRewardsPayable: 3 });
    const list = await w.json(await w.call('GET', '/admin/referral-rewards?status=payable', ADMIN));
    expect(list.rewards).toHaveLength(3);
    expect(list.rewards[0]).toMatchObject({ amountKrw: 900, feeKrw: 10000, rewardPct: 3, expert: { id: w.expertId }, orderTitle: 'audio 피드백' });
    expect((await w.call('GET', '/admin/referral-rewards?status=nope', ADMIN)).status).toBe(400);
    expect((await w.call('GET', '/admin/referral-rewards', E)).status).toBe(403);
    const payouts = async (m: string) => (await w.json(await w.call('GET', `/admin/referral-payouts?month=${m}`, ADMIN))).payouts;
    expect(await payouts(prev)).toMatchObject([{ referrer: { id: referrerId }, count: 2, teachers: 1, amountKrw: 1800 }]);
    expect(await payouts(month)).toMatchObject([{ count: 3, amountKrw: 2700 }]);
    expect((await w.call('GET', '/admin/referral-payouts?month=2026-13', ADMIN)).status).toBe(400);
    expect((await w.call('GET', `/admin/referral-payouts?month=${prev}`, E)).status).toBe(403);
    // 화면에서 본 금액과 다르면 아무것도 바꾸지 않는다
    expect((await pay({ amountKrw: 900 })).status).toBe(409);
    expect((await myReferral(FRIEND)).totals).toMatchObject({ payableKrw: 2700, paidKrw: 0 });
    // 두 번 눌러도 한 번만
    const twice = await Promise.all([pay({ note: '직접 이체' }), pay({ note: '직접 이체' })]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await myReferral(FRIEND)).totals).toMatchObject({ payableKrw: 900, paidKrw: 1800 });
    expect(await payouts(prev)).toEqual([]);
    const log = await w.db.query<any>(`select target_id, detail from audit_logs where action = 'referral_reward.mark_paid'`);
    expect(log.rows).toMatchObject([{ target_id: referrerId, detail: { month: prev, amountKrw: 1800, note: '직접 이체' } }]);
    expect(log.rows[0].detail.rewardIds).toHaveLength(2);
    const { transitionOrder } = await import('../src/modules/orders/orderStates.js');
    await w.db.transaction((tx: any) => transitionOrder(tx, orderId, 'refund_requested', { actor: 'admin', userId: null }));
    const byOrder = Object.fromEntries((await rewards()).map((r) => [r.order_id, r.status]));
    expect(byOrder).toEqual({ [orderId]: 'paid', [second]: 'paid', [late]: 'payable' });
  });

  it('정책 화면: 비율은 15% 이하, 이벤트 시각은 시간대가 있는 ISO 형식', async () => {
    expect((await w.call('PUT', '/admin/settings/referral_reward_pct', ADMIN, { value: 20, reason: '테스트' })).status).toBe(400);
    expect((await w.call('PUT', '/admin/settings/referral_event_starts_at', ADMIN, { value: '내일', reason: '테스트' })).status).toBe(400);
    expect((await w.call('PUT', '/admin/settings/referral_event_starts_at', ADMIN, { value: '2027-01-01T00:00:00+09:00', reason: '테스트' })).status).toBe(200);
    await w.call('PUT', '/admin/settings/referral_event_ends_at', ADMIN, { value: '2028-01-01T00:00:00+09:00', reason: '테스트' });
    const ev = (await myReferral(FRIEND)).event;
    expect(ev).toMatchObject({ startsAt: '2026-12-31T15:00:00.000Z', endsAt: '2027-12-31T15:00:00.000Z', rewardPct: 3 });
  });
});
