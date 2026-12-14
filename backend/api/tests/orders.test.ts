import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { canTransition, transitionOrder } from '../src/modules/orders/orderStates.js';
import { freshDb } from './helpers.js';

const fakeVerify: VerifyIdToken = async (token) => {
  const m = /^ok:(.+)$/.exec(token);
  if (!m?.[1]) throw new Error('invalid token');
  return { uid: m[1], email: null };
};

let db: PGlite;
let app: ReturnType<typeof createApp>;
let expertId: string;
let serviceId: string;

function call(method: string, path: string, uid?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (uid) headers.Authorization = `Bearer ok:${uid}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.request(path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

type OrderJson = {
  id: string;
  status: string;
  amountKrw: number;
  service: { title: string; priceKrw: number };
  myRole?: string;
  history?: { from: string | null; to: string; byMe: boolean; reason: string | null }[];
};

async function newOrder(uid: string, sid = serviceId): Promise<OrderJson> {
  const res = await call('POST', '/orders', uid, { serviceId: sid });
  expect(res.status).toBe(201);
  return (await json<{ order: OrderJson }>(res)).order;
}

beforeAll(async () => {
  db = await freshDb();
  app = createApp({ verifyIdToken: fakeVerify, db });
  const vocal = (await db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
  const adminId = (await json<{ id: string }>(await call('GET', '/auth/me', 'ord-admin'))).id;
  await db.query(`insert into user_roles (user_id, role) values ($1, 'admin')`, [adminId]);
  const profile = await json<{ profile: { id: string } }>(
    await call('POST', '/experts/profile', 'ord-expert', { displayName: '김코치', headline: '소개', categoryIds: [vocal], lessonGoals: ['hobby'], lessonModes: ['comment'] }),
  );
  expertId = profile.profile.id;
  await call('POST', '/experts/profile/submit', 'ord-expert');
  await call('POST', `/admin/experts/${expertId}/approve`, 'ord-admin', {});
  const svc = await json<{ service: { id: string } }>(
    await call('POST', '/expert-services', 'ord-expert', {
      categoryId: vocal,
      title: '보컬 1곡',
      mediaType: 'audio',
      priceKrw: 30000,
    }),
  );
  serviceId = svc.service.id;
});

describe('creating orders', () => {
  it('needs login', async () => {
    expect((await call('POST', '/orders', undefined, { serviceId })).status).toBe(401);
  });

  it('prices from the service on the server and keeps a snapshot', async () => {
    const res = await call('POST', '/orders', 'buyer-1', { serviceId });
    expect(res.status).toBe(201);
    const { order } = await json<{ order: OrderJson & Record<string, unknown> }>(res);
    expect(order).toMatchObject({
      status: 'pending_payment',
      amountKrw: 30000,
      expertId,
      service: { serviceId, title: '보컬 1곡', priceKrw: 30000, expertDisplayName: '김코치' },
    });
  });

  it('ignores a client-sent amount', async () => {
    const res = await call('POST', '/orders', 'buyer-1', { serviceId, amountKrw: 1 });
    expect(res.status).toBe(400);
  });

  it('a later price change does not touch an existing order', async () => {
    const order = await newOrder('buyer-snap');
    await call('PATCH', `/expert-services/${serviceId}`, 'ord-expert', { priceKrw: 50000 });
    const after = await json<{ order: OrderJson }>(await call('GET', `/orders/${order.id}`, 'buyer-snap'));
    expect(after.order).toMatchObject({ amountKrw: 30000, service: { priceKrw: 30000 } });
    const next = await newOrder('buyer-snap');
    expect(next.amountKrw).toBe(50000);
    await call('PATCH', `/expert-services/${serviceId}`, 'ord-expert', { priceKrw: 30000 });
  });

  it('cannot order my own service', async () => {
    const res = await call('POST', '/orders', 'ord-expert', { serviceId });
    expect(res.status).toBe(400);
    expect(await json(res)).toMatchObject({ error: { code: 'order.own_service' } });
  });

  it('404 for paused, unknown or malformed services', async () => {
    const paused = await json<{ service: { id: string } }>(
      await call('POST', '/expert-services', 'ord-expert', {
        categoryId: (await db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id,
        title: '쉬는 서비스',
        mediaType: 'audio',
        priceKrw: 10000,
      }),
    );
    await call('PATCH', `/expert-services/${paused.service.id}`, 'ord-expert', { status: 'paused' });
    expect((await call('POST', '/orders', 'buyer-1', { serviceId: paused.service.id })).status).toBe(404);
    expect(
      (await call('POST', '/orders', 'buyer-1', { serviceId: '00000000-0000-0000-0000-000000000000' })).status,
    ).toBe(404);
    expect((await call('POST', '/orders', 'buyer-1', { serviceId: 'nope' })).status).toBe(400);
  });

  it('404 when the expert is suspended', async () => {
    await db.query(`update users set status = 'suspended' where id = $1`, [expertId]);
    try {
      expect((await call('POST', '/orders', 'buyer-1', { serviceId })).status).toBe(404);
    } finally {
      await db.query(`update users set status = 'active' where id = $1`, [expertId]);
    }
  });
});

describe('reading orders', () => {
  it('buyer and expert see it, others get 404', async () => {
    const order = await newOrder('buyer-read');
    const asBuyer = await json<{ order: OrderJson }>(await call('GET', `/orders/${order.id}`, 'buyer-read'));
    expect(asBuyer.order.myRole).toBe('buyer');
    expect(asBuyer.order.history).toEqual([{ from: null, to: 'pending_payment', at: expect.any(String), byMe: true, reason: null }]);
    const asExpert = await json<{ order: OrderJson }>(await call('GET', `/orders/${order.id}`, 'ord-expert'));
    expect(asExpert.order.myRole).toBe('expert');
    expect((await call('GET', `/orders/${order.id}`, 'stranger')).status).toBe(404);
    expect((await call('GET', '/orders/nope', 'buyer-read')).status).toBe(404);
  });

  it('lists my orders by role with paging', async () => {
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await newOrder('buyer-list')).id);
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: { orders: OrderJson[]; nextCursor: string | null } = await json(
        await call('GET', `/orders?limit=2${cursor ? `&cursor=${cursor}` : ''}`, 'buyer-list'),
      );
      seen.push(...page.orders.map((o) => o.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor && pages < 5);
    expect(pages).toBe(2);
    expect(seen).toEqual([...ids].reverse());

    // 결제 전 코멘트는 선생님 목록에 없다(결제 뒤에 넘어간다)
    let asExpert = await json<{ orders: OrderJson[] }>(await call('GET', '/orders?role=expert&limit=50', 'ord-expert'));
    expect(asExpert.orders.map((o) => o.id)).toEqual([]);
    for (const id of ids) await db.query(`update orders set status = 'paid', paid_at = now() where id = $1`, [id]);
    asExpert = await json<{ orders: OrderJson[] }>(await call('GET', '/orders?role=expert&limit=50', 'ord-expert'));
    expect(asExpert.orders.map((o) => o.id)).toEqual(expect.arrayContaining(ids));
    const strangerView = await json<{ orders: OrderJson[] }>(await call('GET', '/orders?role=expert', 'buyer-list'));
    expect(strangerView.orders).toEqual([]);
  });

  it('filters by status and rejects bad queries', async () => {
    const o = await newOrder('buyer-filter');
    await call('POST', `/orders/${o.id}/cancel`, 'buyer-filter', {});
    await newOrder('buyer-filter');
    const cancelled = await json<{ orders: OrderJson[] }>(await call('GET', '/orders?status=cancelled', 'buyer-filter'));
    expect(cancelled.orders.map((x) => x.id)).toEqual([o.id]);
    for (const q of ['role=admin', 'status=shipped', 'limit=0', 'cursor=bad']) {
      expect((await call('GET', `/orders?${q}`, 'buyer-filter')).status, q).toBe(400);
    }
  });
});

describe('cancelling', () => {
  it('the buyer cancels before payment with a reason, recorded in history', async () => {
    const order = await newOrder('buyer-cancel');
    const res = await call('POST', `/orders/${order.id}/cancel`, 'buyer-cancel', { reason: '다른 곡으로' });
    expect(res.status).toBe(200);
    const { order: after } = await json<{ order: OrderJson & { cancelledAt: string | null } }>(res);
    expect(after.status).toBe('cancelled');
    expect(after.cancelledAt).not.toBeNull();
    expect(after.history?.at(-1)).toMatchObject({ from: 'pending_payment', to: 'cancelled', byMe: true, reason: '다른 곡으로' });
  });

  it('cannot cancel twice, and the expert or a stranger cannot cancel', async () => {
    const order = await newOrder('buyer-cancel2');
    expect((await call('POST', `/orders/${order.id}/cancel`, 'ord-expert', {})).status).toBe(404);
    expect((await call('POST', `/orders/${order.id}/cancel`, 'stranger', {})).status).toBe(404);
    expect((await call('POST', `/orders/${order.id}/cancel`, 'buyer-cancel2', {})).status).toBe(200);
    const again = await call('POST', `/orders/${order.id}/cancel`, 'buyer-cancel2', {});
    expect(again.status).toBe(409);
    expect(await json(again)).toMatchObject({ error: { code: 'order.invalid_transition' } });
  });

  it('the buyer cannot cancel a paid order before it moves to waiting for submission', async () => {
    const order = await newOrder('buyer-paid');
    await db.transaction((tx) => transitionOrder(tx, order.id, 'paid', { actor: 'system', userId: null }));
    const res = await call('POST', `/orders/${order.id}/cancel`, 'buyer-paid', {});
    expect(res.status).toBe(409);
  });
});

describe('transition table', () => {
  it('allows only listed moves for listed actors', () => {
    expect(canTransition('pending_payment', 'paid', 'system')).toBe(true);
    expect(canTransition('pending_payment', 'paid', 'buyer')).toBe(false);
    // 선생님 사정 취소(레슨)는 결제 전 예약도 취소할 수 있다
    expect(canTransition('pending_payment', 'cancelled', 'expert')).toBe(true);
    expect(canTransition('waiting_submission', 'refund_requested', 'expert')).toBe(false);
    expect(canTransition('submitted', 'in_review', 'expert')).toBe(true);
    expect(canTransition('completed', 'refunded', 'admin')).toBe(false);
    expect(canTransition('cancelled', 'paid', 'system')).toBe(false);
  });

  it('records paid_at when the system marks an order paid', async () => {
    const order = await newOrder('buyer-stamp');
    await db.transaction((tx) => transitionOrder(tx, order.id, 'paid', { actor: 'system', userId: null }));
    const after = await json<{ order: { paidAt: string | null; status: string } }>(
      await call('GET', `/orders/${order.id}`, 'buyer-stamp'),
    );
    expect(after.order).toMatchObject({ status: 'paid' });
    expect(after.order.paidAt).not.toBeNull();
  });
});
