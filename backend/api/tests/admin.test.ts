import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { freshDb } from './helpers.js';

const fakeVerify: VerifyIdToken = async (token) => {
  const m = /^ok:(.+)$/.exec(token);
  if (!m?.[1]) throw new Error('invalid token');
  return { uid: m[1], email: `${m[1]}@example.com` };
};

let db: PGlite;
let app: ReturnType<typeof createApp>;
let adminId: string;
let vocalId: string;

function call(method: string, path: string, uid?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (uid) headers.Authorization = `Bearer ok:${uid}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.request(path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** 검토 요청까지 마친 전문가 지원자의 id. */
async function pendingExpert(uid: string): Promise<string> {
  const res = await call('POST', '/experts/profile', uid, { displayName: uid, headline: `${uid} 소개`, categoryIds: [vocalId], lessonGoals: ['hobby'], lessonModes: ['comment'] });
  const id = (await json<{ profile: { id: string } }>(res)).profile.id;
  expect((await call('POST', '/experts/profile/submit', uid)).status).toBe(200);
  return id;
}

beforeAll(async () => {
  db = await freshDb();
  await db.query(`update app_settings set value = 'true' where key = 'trade_open'`); // 거래는 닫힌 채로 시작한다(0082)
  app = createApp({ verifyIdToken: fakeVerify, db });
  vocalId = (await db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
  // 첫 관리자는 DB에서 직접 지정한다(관리자를 만드는 API는 두지 않는다)
  adminId = (await json<{ id: string }>(await call('GET', '/auth/me', 'admin-1'))).id;
  await db.query(`insert into user_roles (user_id, role) values ($1, 'admin')`, [adminId]);
});

describe('admin access', () => {
  it('401 without login, 403 for a normal user', async () => {
    expect((await call('GET', '/admin/experts')).status).toBe(401);
    const res = await call('GET', '/admin/experts', 'normal-1');
    expect(res.status).toBe(403);
    expect(await json(res)).toMatchObject({ error: { code: 'auth.forbidden' } });
  });

  it('an expert role is not enough', async () => {
    const id = (await json<{ id: string }>(await call('GET', '/auth/me', 'expert-only'))).id;
    await db.query(`insert into user_roles (user_id, role) values ($1, 'expert')`, [id]);
    expect((await call('GET', '/admin/experts', 'expert-only')).status).toBe(403);
  });
});

describe('expert review', () => {
  it('lists pending profiles oldest first with contact and categories', async () => {
    const a = await pendingExpert('rv-a');
    const b = await pendingExpert('rv-b');
    await call('POST', '/experts/profile', 'rv-draft', { headline: '작성 중' });
    const res = await call('GET', '/admin/experts', 'admin-1');
    expect(res.status).toBe(200);
    const { experts } = await json<{ experts: { id: string; email: string; categories: { slug: string }[] }[] }>(res);
    const ids = experts.map((e) => e.id);
    expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b));
    expect(experts.find((e) => e.id === a)).toMatchObject({
      email: 'rv-a@example.com',
      categories: [{ slug: 'music-voice' }],
    });
    const drafts = await json<{ experts: { id: string }[] }>(await call('GET', '/admin/experts?status=draft', 'admin-1'));
    expect(drafts.experts.length).toBeGreaterThan(0);
    expect(ids).not.toContain(drafts.experts[0]!.id);
    expect((await call('GET', '/admin/experts?status=weird', 'admin-1')).status).toBe(400);
  });

  it('approve makes the expert public, grants the expert role and writes an audit log', async () => {
    const id = await pendingExpert('ap-1');
    expect((await call('GET', `/experts/${id}`)).status).toBe(404);

    const res = await call('POST', `/admin/experts/${id}/approve`, 'admin-1', { note: '경력 확인' });
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ status: 'approved' });

    expect((await call('GET', `/experts/${id}`)).status).toBe(200);
    expect(await json(await call('GET', '/auth/me', 'ap-1'))).toMatchObject({ roles: ['expert', 'user'] });
    const own = await json<{ profile: unknown }>(await call('GET', '/experts/profile', 'ap-1'));
    expect(own.profile).toMatchObject({ status: 'approved', reviewNote: '경력 확인' });

    const log = await db.query<{ actor_id: string; action: string; detail: unknown }>(
      `select actor_id, action, detail from audit_logs where target_id = $1`,
      [id],
    );
    expect(log.rows).toEqual([
      { actor_id: adminId, action: 'expert.approve', detail: { from: 'pending', to: 'approved', note: '경력 확인' } },
    ]);
  });

  it('reject needs a reason, shows it to the applicant and grants no role', async () => {
    const id = await pendingExpert('rj-1');
    for (const body of [{}, { reason: '   ' }]) {
      expect((await call('POST', `/admin/experts/${id}/reject`, 'admin-1', body)).status).toBe(400);
    }
    const res = await call('POST', `/admin/experts/${id}/reject`, 'admin-1', { reason: '증빙 자료가 필요해요' });
    expect(await json(res)).toEqual({ status: 'rejected' });
    const own = await json<{ profile: unknown }>(await call('GET', '/experts/profile', 'rj-1'));
    expect(own.profile).toMatchObject({ status: 'rejected', reviewNote: '증빙 자료가 필요해요' });
    expect(await json(await call('GET', '/auth/me', 'rj-1'))).toMatchObject({ roles: ['user'] });
    const log = await db.query<{ action: string }>(`select action from audit_logs where target_id = $1`, [id]);
    expect(log.rows.map((r) => r.action)).toEqual(['expert.reject']);
  });

  it('only pending profiles can be reviewed, once', async () => {
    const id = await pendingExpert('once-1');
    expect((await call('POST', `/admin/experts/${id}/approve`, 'admin-1', {})).status).toBe(200);
    const again = await call('POST', `/admin/experts/${id}/reject`, 'admin-1', { reason: '늦음' });
    expect(again.status).toBe(409);
    expect(await json(again)).toMatchObject({ error: { code: 'expert.not_pending' } });

    const draft = (await json<{ profile: { id: string } }>(
      await call('POST', '/experts/profile', 'once-draft', { headline: 'x' }),
    )).profile.id;
    expect((await call('POST', `/admin/experts/${draft}/approve`, 'admin-1', {})).status).toBe(409);
  });

  it('two approvals at the same time process once', async () => {
    const id = await pendingExpert('race-ap');
    const results = await Promise.all([
      call('POST', `/admin/experts/${id}/approve`, 'admin-1', {}),
      call('POST', `/admin/experts/${id}/approve`, 'admin-1', {}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const log = await db.query<{ n: number }>(`select count(*)::int as n from audit_logs where target_id = $1`, [id]);
    expect(log.rows[0]?.n).toBe(1);
  });

  it('revoke turns an approved teacher back into a student: role removed, products paused, can re-apply', async () => {
    const id = await pendingExpert('rvk-1');
    expect((await call('POST', `/admin/experts/${id}/approve`, 'admin-1', {})).status).toBe(200);
    const svc = await json<{ service: { id: string } }>(
      await call('POST', '/expert-services', 'rvk-1', { categoryId: vocalId, title: '보컬', mediaType: 'audio', priceKrw: 30000 }),
    );
    // 사유가 없으면 400, 일반 회원은 403
    expect((await call('POST', `/admin/experts/${id}/revoke`, 'admin-1', {})).status).toBe(400);
    expect((await call('POST', `/admin/experts/${id}/revoke`, 'normal-1', { reason: 'x' })).status).toBe(403);

    const res = await call('POST', `/admin/experts/${id}/revoke`, 'admin-1', { reason: '테스트 계정 정리' });
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ status: 'draft' });
    const own = await json<{ profile: { status: string; reviewNote: string } }>(await call('GET', '/experts/profile', 'rvk-1'));
    expect(own.profile).toMatchObject({ status: 'draft', reviewNote: '테스트 계정 정리' });
    const roles = await db.query(`select role from user_roles where user_id = $1 and role = 'expert'`, [id]);
    expect(roles.rows).toHaveLength(0);
    const s = await db.query<{ status: string }>('select status from expert_services where id = $1', [svc.service.id]);
    expect(s.rows[0]?.status).toBe('paused');
    expect((await call('GET', `/experts/${id}`)).status).toBe(404);
    const log = await db.query<{ action: string }>(`select action from audit_logs where target_id = $1 order by created_at`, [id]);
    expect(log.rows.map((r) => r.action)).toEqual(['expert.approve', 'expert.revoke']);

    // 다시 해제하면 409, 본인은 다시 심사 신청할 수 있다
    expect((await call('POST', `/admin/experts/${id}/revoke`, 'admin-1', { reason: 'x' })).status).toBe(409);
    expect((await call('POST', '/experts/profile/submit', 'rvk-1')).status).toBe(200);
  });

  it('revoke is blocked while the teacher has an order in progress', async () => {
    const id = await pendingExpert('rvk-2');
    await call('POST', `/admin/experts/${id}/approve`, 'admin-1', {});
    const svc = await json<{ service: { id: string } }>(
      await call('POST', '/expert-services', 'rvk-2', { categoryId: vocalId, title: '보컬', mediaType: 'audio', priceKrw: 30000 }),
    );
    const created = await call('POST', '/orders', 'rvk-buyer', { serviceId: svc.service.id });
    expect(created.status).toBe(201);
    // 결제 전 코멘트는 주문이 아니라 막지 않는다 → 결제된 주문으로 본다
    await db.query(`update orders set status = 'paid', paid_at = now() where id = $1`, [(await json<{ order: { id: string } }>(created)).order.id]);
    const res = await call('POST', `/admin/experts/${id}/revoke`, 'admin-1', { reason: '정리' });
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ error: { code: 'expert.open_orders' } });
    const own = await json<{ profile: { status: string } }>(await call('GET', '/experts/profile', 'rvk-2'));
    expect(own.profile.status).toBe('approved');
  });

  it('a crit before payment does not block revoke and is cancelled with it', async () => {
    const id = await pendingExpert('rvk-3');
    await call('POST', `/admin/experts/${id}/approve`, 'admin-1', {});
    const svc = await json<{ service: { id: string } }>(
      await call('POST', '/expert-services', 'rvk-3', { categoryId: vocalId, title: '보컬', mediaType: 'audio', priceKrw: 30000 }),
    );
    const { order } = await json<{ order: { id: string } }>(await call('POST', '/orders', 'rvk-buyer3', { serviceId: svc.service.id }));
    expect((await call('POST', `/admin/experts/${id}/revoke`, 'admin-1', { reason: '정리' })).status).toBe(200);
    expect((await db.query(`select status from orders where id = $1`, [order.id])).rows[0]).toEqual({ status: 'cancelled' });
  });

  it('404 for unknown or malformed ids', async () => {
    expect((await call('POST', '/admin/experts/00000000-0000-0000-0000-000000000000/approve', 'admin-1', {})).status).toBe(404);
    expect((await call('POST', '/admin/experts/nope/approve', 'admin-1', {})).status).toBe(404);
  });
});
