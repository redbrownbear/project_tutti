import { beforeEach, describe, expect, it } from 'vitest';
import { getSettlementCycle, nextPayableAt } from '../src/lib/settlementCycle.js';
import { applyPolicyPreset } from '../src/modules/settings/preset.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 한국 시간 yyyy-MM-dd HH:mm → Date */
const kst = (s: string) => new Date(`${s.replace(' ', 'T')}:00+09:00`);
const kstDay = (d: Date | null) => (d ? new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') : null);

describe('정산 주기(달 정산 · 주 정산)', () => {
  it('달 정산: 다음 달 N일 0시(한국 시간). 지급일을 정하지 않았으면 잡지 않는다', () => {
    expect(kstDay(nextPayableAt({ kind: 'monthly', payDay: 10 }, kst('2026-12-27 19:00')))).toBe('2027-01-10 00:00');
    expect(kstDay(nextPayableAt({ kind: 'monthly', payDay: 10 }, kst('2026-12-01 00:00')))).toBe('2027-01-10 00:00');
    // 한국 시간으로는 이미 다음 달인 때(UTC로는 전달 말일)
    expect(kstDay(nextPayableAt({ kind: 'monthly', payDay: 10 }, new Date('2026-12-31T15:30:00Z')))).toBe('2027-02-10 00:00');
    expect(nextPayableAt({ kind: 'monthly', payDay: null })).toBeNull();
  });

  it('주 정산: 월~일 확정분은 다음 주 수요일에(시안 12.27)', () => {
    const c = { kind: 'weekly', weekStart: 1, payWeekday: 3 } as const;
    // 2026-11-30(월) ~ 12-06(일) → 12-09(수)
    expect(kstDay(nextPayableAt(c, kst('2026-11-30 00:00')))).toBe('2026-12-09 00:00');
    expect(kstDay(nextPayableAt(c, kst('2026-12-03 14:00')))).toBe('2026-12-09 00:00');
    expect(kstDay(nextPayableAt(c, kst('2026-12-06 23:59')))).toBe('2026-12-09 00:00');
    // 다음 주로 넘어가면 그다음 수요일
    expect(kstDay(nextPayableAt(c, kst('2026-12-07 00:00')))).toBe('2026-12-16 00:00');
    // 해를 넘는 주
    expect(kstDay(nextPayableAt(c, kst('2026-12-31 10:00')))).toBe('2027-01-06 00:00');
  });

  it('주 정산: 시작 요일 · 지급 요일을 바꿔도 「한 주가 끝난 다음 주」에 지급한다', () => {
    // 목~수 확정분 → 다음 주 금요일(시작 요일에서 하루 뒤)
    const c = { kind: 'weekly', weekStart: 4, payWeekday: 5 } as const;
    expect(kstDay(nextPayableAt(c, kst('2026-12-09 12:00')))).toBe('2026-12-11 00:00'); // 12-03(목)~12-09(수) → 12-11(금)
    expect(kstDay(nextPayableAt(c, kst('2026-12-10 12:00')))).toBe('2026-12-18 00:00');
    // 지급 요일 = 시작 요일이면 다음 주 첫날
    expect(kstDay(nextPayableAt({ kind: 'weekly', weekStart: 1, payWeekday: 1 }, kst('2026-12-03 12:00')))).toBe('2026-12-07 00:00');
    // 일요일 시작
    expect(kstDay(nextPayableAt({ kind: 'weekly', weekStart: 7, payWeekday: 2 }, kst('2026-12-05 12:00')))).toBe('2026-12-08 00:00'); // 11-29(일)~12-05(토) → 12-08(화)
  });
});

describe('주 정산 정책 · 환경 초기값', () => {
  let w: World;
  const B = 'sc-buyer';
  const E = 'w-expert';
  const ADMIN = 'w-admin';
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
  });
  const set = async (key: string, value: unknown) => expect((await w.call('PUT', `/admin/settings/${key}`, ADMIN, { value, reason: '테스트' })).status).toBe(200);
  async function confirmed(): Promise<string> {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) }));
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    await w.call('POST', `/submissions/${submission.id}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
    expect((await w.call('POST', `/orders/${orderId}/complete`, B)).status).toBe(200);
    return orderId;
  }

  it('세 값이 모두 있어야 주 정산이고, 하나라도 없으면 달 정산 그대로', async () => {
    expect(await getSettlementCycle(w.db)).toEqual({ kind: 'monthly', payDay: 10 });
    await set('settlement_weekly', true);
    await set('settlement_week_start', 1);
    expect((await getSettlementCycle(w.db)).kind).toBe('monthly');
    await set('settlement_week_payday', 3);
    expect(await getSettlementCycle(w.db)).toEqual({ kind: 'weekly', weekStart: 1, payWeekday: 3 });
    await set('settlement_weekly', false);
    expect((await getSettlementCycle(w.db)).kind).toBe('monthly');
    // 요일은 1~7만
    expect((await w.call('PUT', '/admin/settings/settlement_week_start', ADMIN, { value: 0, reason: '테스트' })).status).toBe(400);
    expect((await w.call('PUT', '/admin/settings/settlement_week_payday', ADMIN, { value: 8, reason: '테스트' })).status).toBe(400);
  });

  it('주 정산을 켜면 새 정산의 지급 예정일이 다음 주 지급 요일이 되고, 정산 묶음이 주 단위로 묶인다', async () => {
    await set('settlement_weekly', true);
    await set('settlement_week_start', 1);
    await set('settlement_week_payday', 3);
    await confirmed();
    const st = (await w.db.query<{ payable_at: string; confirmed_at: string }>('select payable_at::text, confirmed_at::text from settlements')).rows[0]!;
    const due = new Date(new Date(st.payable_at).getTime() + 9 * 3600_000);
    expect(due.getUTCDay()).toBe(3);
    expect(due.getUTCHours()).toBe(0);
    const days = (new Date(st.payable_at).getTime() - new Date(st.confirmed_at).getTime()) / 86400_000;
    expect(days).toBeGreaterThan(2); // 일요일 밤 확정 → 수요일 0시
    expect(days).toBeLessThanOrEqual(9); // 월요일 0시 확정 → 다음 주 수요일 0시
    expect(kstDay(nextPayableAt({ kind: 'weekly', weekStart: 1, payWeekday: 3 }, new Date(st.confirmed_at)))).toBe(kstDay(new Date(st.payable_at)));

    const res = await w.json(await w.call('GET', '/admin/settlement-batches', ADMIN));
    expect(res.cycle).toEqual({ kind: 'weekly', weekStart: 1, payWeekday: 3 });
    expect(res.batches).toHaveLength(1);
    const key = res.batches[0].month as string;
    expect(key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${key}T00:00:00Z`).getUTCDay()).toBe(1); // 묶음 이름 = 그 주 월요일
    expect(res.batches[0]).toMatchObject({ experts: 1, count: 1, grossKrw: 30000 });
    const one = await w.json(await w.call('GET', `/admin/settlement-batches/${key}`, ADMIN));
    expect(one.experts).toHaveLength(1);
    // 대시보드의 다음 정산도 같은 묶음
    expect((await w.json(await w.call('GET', '/admin/dashboard', ADMIN))).nextPayout).toMatchObject({ month: key, netKrw: 20000 });
    // 다른 주 · 달로 물으면 비어 있다
    const other = new Date(new Date(`${key}T00:00:00Z`).getTime() - 7 * 86400_000).toISOString().slice(0, 10);
    expect((await w.json(await w.call('GET', `/admin/settlement-batches/${other}`, ADMIN))).experts).toEqual([]);
    expect((await w.call('GET', '/admin/settlement-batches/2026-12-32', ADMIN)).status).toBe(400);
  });

  it('환경 초기값: 정책값 · 수수료를 한 번만 넣는다. 그 뒤 관리자가 바꾼 값은 다시 덮지 않는다', async () => {
    const raw = JSON.stringify({
      settings: { settlement_weekly: true, settlement_week_start: 1, settlement_week_payday: 3, business_teacher_withholding: false },
      fees: { crit: { rateBp: 1500, fixedKrw: 0 } },
    });
    expect(await applyPolicyPreset(w.db, undefined)).toEqual({ applied: false, settings: [], fees: [] });
    const first = await applyPolicyPreset(w.db, raw);
    expect(first.applied).toBe(true);
    expect(first.settings.sort()).toEqual(['business_teacher_withholding', 'settlement_week_payday', 'settlement_week_start', 'settlement_weekly']);
    expect(first.fees).toEqual(['crit']);
    expect(await getSettlementCycle(w.db)).toEqual({ kind: 'weekly', weekStart: 1, payWeekday: 3 });
    const fees = (await w.json(await w.call('GET', '/admin/fee-policies', ADMIN))).policies.filter((p: any) => p.productType === 'crit' && !p.effectiveTo);
    expect(fees).toEqual([expect.objectContaining({ rateBp: 1500, fixedKrw: 0 })]);
    // 새 주문의 수수료는 15%
    await confirmed();
    expect((await w.db.query<{ fee: number }>('select fee_krw::int as fee from settlements')).rows[0]!.fee).toBe(4500);
    // 같은 내용은 다시 넣지 않는다 — 관리자가 바꾼 값이 남는다
    await set('settlement_weekly', false);
    expect(await applyPolicyPreset(w.db, raw)).toEqual({ applied: false, settings: [], fees: [] });
    expect((await getSettlementCycle(w.db)).kind).toBe('monthly');
    // 내용이 바뀌면 그때 한 번 더
    const again = await applyPolicyPreset(w.db, JSON.stringify({ settings: { settlement_weekly: true } }));
    expect(again).toEqual({ applied: true, settings: ['settlement_weekly'], fees: [] });
    // 모르는 키 · 틀린 값은 던진다(아무것도 바꾸지 않는다)
    await expect(applyPolicyPreset(w.db, JSON.stringify({ settings: { nope: 1 } }))).rejects.toThrow();
    await expect(applyPolicyPreset(w.db, JSON.stringify({ settings: { settlement_week_start: 9 } }))).rejects.toThrow();
    // 넣었다는 표시는 정책 목록에 보이지 않는다
    const keys = (await w.json(await w.call('GET', '/admin/settings', ADMIN))).settings.map((s: any) => s.key);
    expect(keys).not.toContain('policy_preset_applied');
    expect(keys).toEqual(expect.arrayContaining(['settlement_weekly', 'settlement_week_start', 'settlement_week_payday']));
  });
});
