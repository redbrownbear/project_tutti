import { beforeEach, describe, expect, it } from 'vitest';
import { PaypleError, createPaypleClient, kstCompactDate, payGoodsName } from '../src/modules/payments/payple.js';
import type { PaypleClient, PaypleFields, PaypleTx } from '../src/modules/payments/payple.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 페이플 흉내: 승인한 결제를 주문번호로 기억하고 취소 · 조회에 답한다 */
function fakePayple() {
  const txs = new Map<string, PaypleTx>();
  const calls: { op: string; oid?: string; amount?: number; payDate?: string }[] = [];
  let failNext: PaypleFields | Error | null = null;
  const client: PaypleClient = {
    env: 'test',
    clientKey: 'pp_ck',
    async confirm({ authKey, reqKey }) {
      calls.push({ op: 'confirm' });
      if (failNext) {
        const f = failNext;
        failNext = null;
        if (f instanceof Error) throw f;
        return f;
      }
      // 인증 키에 "주문번호:금액"을 담아 둔다(테스트용)
      const [oid = '', total = ''] = authKey.split(':');
      txs.set(oid, {
        oid,
        state: '결제완료',
        amount: Number(total),
        balance: Number(total),
        payTime: '2026-12-19 23:30:00',
        tradeNum: `trade_${oid}`,
        raw: {},
      });
      return {
        PCD_PAY_RST: 'success',
        PCD_PAY_CODE: 'PCCF0000',
        PCD_PAY_OID: oid,
        PCD_PAY_TOTAL: total,
        PCD_PAY_REQKEY: reqKey,
        PCD_PAY_TIME: '20261219233000',
        PCD_PAY_CARDTRADENUM: `trade_${oid}`,
      };
    },
    async cancel({ oid, payDate, amount }) {
      calls.push({ op: 'cancel', oid, amount, payDate });
      const t = txs.get(oid)!;
      t.balance -= amount;
      t.state = t.balance === 0 ? '승인취소완료' : '부분승인취소완료';
      return { PCD_PAY_RST: 'success', PCD_PAY_CODE: 'PAYC0000', PCD_PAY_OID: oid, PCD_REFUND_TOTAL: String(amount) };
    },
    async find({ oid, payDate }) {
      calls.push({ op: 'find', oid, payDate });
      return txs.get(oid) ?? null;
    },
  };
  return {
    client,
    txs,
    calls,
    failNext: (f: PaypleFields | Error) => {
      failNext = f;
    },
  };
}

describe('결제(페이플)', () => {
  let w: World;
  let p: ReturnType<typeof fakePayple>;
  const WEB = 'https://dev.lesson-link.co';
  beforeEach(async () => {
    p = fakePayple();
    w = await makeWorld({
      payments: { payple: { client: p.client, resultUrl: 'https://api.example/payments/payple/result', webBaseUrl: WEB } },
      corsOrigins: [WEB, 'https://lesson-link.co'],
    });
  });

  async function newOrder(buyer = 'buyer1') {
    const res = await w.call('POST', '/orders', buyer, { serviceId: w.services.audio });
    return (await w.json(res)).order.id as string;
  }
  async function prepare(orderId: string) {
    return (await w.json(await w.call('POST', '/payments/prepare', 'buyer1', { orderId }))).payment;
  }
  /** 결제창이 보내는 인증 결과(폼 POST) */
  function result(fields: Record<string, string>) {
    return w.app.request('/payments/payple/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
  }
  const success = (oid: string, total = '30000', extra: Record<string, string> = {}) =>
    result({ PCD_PAY_RST: 'success', PCD_PAY_OID: oid, PCD_PAY_TOTAL: total, PCD_AUTH_KEY: `${oid}:${total}`, PCD_PAY_REQKEY: 'rk', ...extra });
  const orderStatus = async (id: string) =>
    (await w.db.query<{ status: string }>('select status from orders where id = $1', [id])).rows[0]!.status;
  const payRow = async (oid: string) =>
    (await w.db.query<any>('select provider, status, canceled_krw, payment_key, approved_at::text from payments where provider_order_id = $1', [oid])).rows[0];

  it('준비: 페이플 결제창 값(공개 키 · 스크립트 · 결과 주소 · 상품명)을 준다', async () => {
    const orderId = await newOrder();
    const a = await prepare(orderId);
    expect(a).toMatchObject({
      provider: 'payple',
      clientKey: 'pp_ck',
      amountKrw: 30000,
      payple: {
        scriptUrl: 'https://democpay.payple.kr/js/v1/payment.js',
        resultUrl: 'https://api.example/payments/payple/result',
        goods: 'audio 피드백',
      },
    });
    expect((await payRow(a.providerOrderId)).provider).toBe('payple');
  });

  it('인증 결과 → 서버 승인 → 주문 결제 완료, 웹으로 돌려보낸다. 다시 와도 한 번만', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    const res = await success(oid, '30000', { PCD_USER_DEFINE1: 'https://lesson-link.co' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`https://lesson-link.co/?paid=${orderId}&done=1`);
    expect(await orderStatus(orderId)).toBe('waiting_submission');
    const row = await payRow(oid);
    expect(row).toMatchObject({ status: 'done', payment_key: `trade_${oid}` });
    expect(kstCompactDate(new Date(row.approved_at))).toBe('20261219');
    const again = await success(oid);
    expect(again.headers.get('location')).toBe(`${WEB}/?paid=${orderId}&done=1`);
    expect(p.calls.filter((c) => c.op === 'confirm')).toHaveLength(1);
  });

  it('허용하지 않은 출처로는 돌려보내지 않는다', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    const res = await success(oid, '30000', { PCD_USER_DEFINE1: 'https://evil.example' });
    expect(res.headers.get('location')!.startsWith(`${WEB}/?paid=`)).toBe(true);
  });

  it('금액이 다르면 승인하지 않는다', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    const res = await success(oid, '100');
    expect(res.headers.get('location')).toContain(`payfail=${orderId}`);
    expect(p.calls).toHaveLength(0);
    expect(await orderStatus(orderId)).toBe('pending_payment');
  });

  it('결제창을 닫으면 취소 코드로 돌려보낸다', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    const res = await result({ PCD_PAY_RST: 'close', PCD_PAY_OID: oid });
    const loc = new URL(res.headers.get('location')!);
    expect(loc.searchParams.get('payfail')).toBe(orderId);
    expect(loc.searchParams.get('code')).toBe('PAY_PROCESS_CANCELED');
    expect(p.calls).toHaveLength(0);
  });

  it('페이플이 승인을 거절하면 주문은 그대로, 메시지를 넘긴다', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    p.failNext({ PCD_PAY_RST: 'error', PCD_PAY_CODE: 'PCCF9999', PCD_PAY_MSG: '카드사 거절' });
    const res = await success(oid);
    expect(new URL(res.headers.get('location')!).searchParams.get('message')).toBe('카드사 거절');
    expect(await orderStatus(orderId)).toBe('pending_payment');
    expect((await payRow(oid)).status).toBe('ready');
  });

  it('연결이 끊겨도 웹훅이 결과조회로 바로잡는다(같은 알림은 한 번만)', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    // 페이플 쪽만 승인되고 응답을 못 받았다고 친다
    await p.client.confirm({ authKey: `${oid}:30000`, reqKey: 'rk' });
    p.calls.length = 0;
    const hook = { PCD_WEBHOOK_TYPE: 'PAYMENT', PCD_PAY_RST: 'success', PCD_PAY_OID: oid, PCD_PAY_TIME: '20261219233000', PCD_PAY_TOTAL: '1' };
    const send = () =>
      w.app.request('/payments/payple/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(hook) });
    expect((await send()).status).toBe(200);
    expect(await orderStatus(orderId)).toBe('waiting_submission');
    expect(p.calls).toEqual([{ op: 'find', oid, payDate: '20261219' }]);
    await send();
    expect(p.calls).toHaveLength(1);
  });

  it('결제 사이에 주문이 취소됐으면 승인 뒤 바로 전액 취소', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    // 승인을 요청한 뒤 응답이 오기 전에 취소됐다
    const confirm = p.client.confirm;
    p.client.confirm = async (input) => {
      await w.call('POST', `/orders/${orderId}/cancel`, 'buyer1', {});
      return confirm(input);
    };
    const res = await success(oid);
    expect(res.headers.get('location')).toContain('payfail=');
    expect(p.calls.map((c) => c.op)).toEqual(['confirm', 'cancel']);
    expect(await payRow(oid)).toMatchObject({ status: 'canceled', canceled_krw: 30000 });
  });

  it('승인 전에 상품 판매가 멈췄거나 주문이 취소됐으면 결제사를 부르지 않는다', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    await w.call('PATCH', `/expert-services/${w.services.audio}`, 'w-expert', { status: 'paused' });
    expect((await success(oid)).headers.get('location')).toContain('payfail=');
    await w.call('PATCH', `/expert-services/${w.services.audio}`, 'w-expert', { status: 'active' });
    await w.call('POST', `/orders/${orderId}/cancel`, 'buyer1', {});
    expect((await success(oid)).headers.get('location')).toContain('payfail=');
    expect(p.calls).toHaveLength(0);
    expect(await payRow(oid)).toMatchObject({ status: 'ready' });
  });

  it('환불: 페이플로 남은 금액을 취소한다(원거래 결제일로)', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    await success(oid);
    const res = await w.call('POST', `/orders/${orderId}/cancel`, 'buyer1', {});
    expect(res.status).toBe(200);
    expect(p.calls.at(-1)).toEqual({ op: 'cancel', oid, amount: 30000, payDate: '20261219' });
    expect(await orderStatus(orderId)).toBe('refunded');
    expect(await payRow(oid)).toMatchObject({ status: 'canceled', canceled_krw: 30000 });
  });

  it('예전 토스 결제는 결제사를 바꿔도 토스로 환불한다', async () => {
    const t = fakeToss();
    const both = await makeWorld({
      payments: { toss: t.toss, clientKey: 'ck', provider: 'toss', payple: { client: p.client, resultUrl: 'x', webBaseUrl: WEB } },
    });
    const orderId = (await both.json(await both.call('POST', '/orders', 'buyer1', { serviceId: both.services.audio }))).order.id;
    const prep = (await both.json(await both.call('POST', '/payments/prepare', 'buyer1', { orderId }))).payment;
    expect(prep.provider).toBe('toss');
    await both.call('POST', '/payments/confirm', 'buyer1', { paymentKey: 'pk', orderId: prep.providerOrderId, amount: 30000 });
    await both.call('POST', `/orders/${orderId}/cancel`, 'buyer1', {});
    expect(t.calls.map((c) => c.op)).toEqual(['confirm', 'cancel']);
    expect(p.calls).toHaveLength(0);
  });

  it('승인 중 연결 오류면 결제는 준비 상태로 남긴다', async () => {
    const orderId = await newOrder();
    const { providerOrderId: oid } = await prepare(orderId);
    p.failNext(new PaypleError('NETWORK', 'timeout', true));
    const res = await success(oid);
    expect(res.headers.get('location')).toContain('payfail=');
    expect((await payRow(oid)).status).toBe('ready');
  });
});

describe('페이플 클라이언트', () => {
  it('승인 요청: 데모 주소, Referer, 키를 보낸다', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const client = createPaypleClient(
      { env: 'test', cstId: 'test', custKey: 'ck', clientKey: 'cl', referer: 'https://dev.lesson-link.co' },
      {
        fetch: (async (url: string, init: RequestInit) => {
          seen.push({ url, init });
          return new Response(JSON.stringify({ PCD_PAY_RST: 'success' }), { status: 200 });
        }) as unknown as typeof fetch,
      },
    );
    await client.confirm({ authKey: 'a', reqKey: 'r' });
    expect(seen[0]!.url).toBe('https://demo-api-v2.payple.kr/api/v1/payments/cards/approval/confirm');
    expect((seen[0]!.init.headers as Record<string, string>).Referer).toBe('https://dev.lesson-link.co');
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ PCD_CST_ID: 'test', PCD_CUST_KEY: 'ck', PCD_AUTH_KEY: 'a', PCD_PAY_REQKEY: 'r' });
    // 결제창이 준 승인 주소(PCD_PAY_COFURL)가 페이플 도메인이면 그곳으로, 아니면 고정 주소로
    await client.confirm({ authKey: 'a', reqKey: 'r', cofUrl: 'https://demo-api.payple.kr/php/kakao/confirm' });
    expect(seen[1]!.url).toBe('https://demo-api.payple.kr/php/kakao/confirm');
    await client.confirm({ authKey: 'a', reqKey: 'r', cofUrl: 'https://evil.example/payple.kr/x' });
    expect(seen[2]!.url).toBe('https://demo-api-v2.payple.kr/api/v1/payments/cards/approval/confirm');
  });

  it('취소: 파트너 인증 → 돌려받은 주소로 취소, 페이플 도메인이 아니면 거부', async () => {
    const urls: string[] = [];
    let authUrl = 'https://democpay.payple.kr/php/account/api/cPayCAct.php';
    const client = createPaypleClient(
      { env: 'test', cstId: 'test', custKey: 'ck', clientKey: 'cl', refundKey: 'rk', referer: 'https://x' },
      {
        fetch: (async (url: string) => {
          urls.push(url);
          if (url.endsWith('/php/auth.php')) {
            return new Response(JSON.stringify({ result: 'success', cst_id: 'c2', custKey: 'k2', AuthKey: 'ak', return_url: authUrl }));
          }
          return new Response(JSON.stringify({ PCD_PAY_RST: 'success', PCD_REFUND_TOTAL: '1000' }));
        }) as unknown as typeof fetch,
      },
    );
    await client.cancel({ oid: 'o1', payDate: '20261219', amount: 1000 });
    expect(urls).toEqual(['https://democpay.payple.kr/php/auth.php', authUrl]);
    authUrl = 'https://evil.example/steal';
    await expect(client.cancel({ oid: 'o1', payDate: '20261219', amount: 1000 })).rejects.toThrow(PaypleError);
  });

  it('상품명은 막힌 문자 · 이모지를 뺀다', () => {
    expect(payGoodsName('바이올린 레슨 & "A+" 🎻')).toBe('바이올린 레슨 A');
    expect(payGoodsName('🎻')).toBe('레슨링크 주문');
  });
});
