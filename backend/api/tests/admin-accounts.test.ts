import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { freshDb } from './helpers.js';

/** 토큰 모양: <방법>|<uid>|<이메일>|<확인여부> */
const verify: VerifyIdToken = async (t) => {
  const [signInProvider, uid, email, verified] = t.split('|');
  if (!uid) throw new Error('bad');
  return { uid, email: email || null, emailVerified: verified === '1', signInProvider };
};

describe('관리자 추가 · 해제', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let app: ReturnType<typeof createApp>;
  const BOSS = 'google.com|b1|boss@marketmile.net|1';
  beforeEach(async () => {
    db = await freshDb();
    app = createApp({
      verifyIdToken: verify,
      db,
      adminAccess: { emailDomains: ['marketmile.net'], bootstrapEmails: ['boss@marketmile.net'] },
    });
    expect((await call(BOSS, 'GET', '/admin/me')).status).toBe(200);
  });
  const call = (token: string, method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const idOf = async (uid: string) => (await db.query<any>(`select id from users where firebase_uid = $1`, [uid])).rows[0].id;

  it('마이그레이션으로 등록한 xmrtn30@marketmile.net은 처음 들어올 때 관리자가 된다', async () => {
    const list = await (await call(BOSS, 'GET', '/admin/admins')).json();
    expect(list.invites.map((i: any) => i.email)).toContain('xmrtn30@marketmile.net');
    const res = await call('google.com|x1|XMRTN30@marketmile.net|1', 'GET', '/admin/me');
    expect(res.status).toBe(200);
    const after = await (await call(BOSS, 'GET', '/admin/admins')).json();
    expect(after.invites).toEqual([]);
    expect(after.admins.map((a: any) => a.email)).toEqual(['boss@marketmile.net', 'XMRTN30@marketmile.net']);
    const log = await db.query<any>(`select action from audit_logs where action = 'admin.invite_accept'`);
    expect(log.rows.length).toBe(1);
  });

  it('미리 등록한 이메일이라도 Google 회사 계정이 아니면 역할을 주지 않는다', async () => {
    await call(BOSS, 'POST', '/admin/admins', { email: 'new@marketmile.net' });
    expect((await call('password|n1|new@marketmile.net|1', 'GET', '/admin/me')).status).toBe(403);
    const n = await db.query<any>(`select count(*)::int n from admin_invites where email = 'new@marketmile.net'`);
    expect(n.rows[0].n).toBe(1);
  });

  it('이메일로 추가: 회사 도메인만, 이미 가입한 회원이면 바로 지정, 중복은 409, 취소 가능', async () => {
    const bad = await call(BOSS, 'POST', '/admin/admins', { email: 'a@gmail.com' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe('admin.domain');

    const inv = await call(BOSS, 'POST', '/admin/admins', { email: ' Later@MarketMile.net ' });
    expect(await inv.json()).toEqual({ result: 'invited', userId: null });
    expect((await call(BOSS, 'POST', '/admin/admins', { email: 'later@marketmile.net' })).status).toBe(409);
    expect((await call(BOSS, 'DELETE', '/admin/admins/invites/later%40marketmile.net')).status).toBe(200);
    expect((await call(BOSS, 'DELETE', '/admin/admins/invites/later%40marketmile.net')).status).toBe(404);

    // 이미 일반 회원으로 가입한 회사 계정
    await call('google.com|s1|staff@marketmile.net|1', 'GET', '/auth/me');
    const g = await call(BOSS, 'POST', '/admin/admins', { email: 'staff@marketmile.net' });
    expect(await g.json()).toEqual({ result: 'granted', userId: await idOf('s1') });
    expect((await call('google.com|s1|staff@marketmile.net|1', 'GET', '/admin/me')).status).toBe(200);
    expect((await call(BOSS, 'POST', '/admin/admins', { email: 'staff@marketmile.net' })).status).toBe(409);
  });

  it('회원 상세에서 지정 · 해제: 회사 계정만, 자기 자신 · 마지막 관리자는 해제 불가', async () => {
    await call('google.com|g1|someone@gmail.com|1', 'GET', '/auth/me');
    const notCompany = await call(BOSS, 'POST', `/admin/users/${await idOf('g1')}/admin`);
    expect(notCompany.status).toBe(400);

    await call('google.com|s2|staff2@marketmile.net|1', 'GET', '/auth/me');
    const s2 = await idOf('s2');
    expect((await call(BOSS, 'POST', `/admin/users/${s2}/admin`)).status).toBe(200);
    const roles = await db.query<any>(`select granted_by from user_roles where user_id = $1 and role = 'admin'`, [s2]);
    expect(roles.rows[0].granted_by).toBe(await idOf('b1'));

    const self = await call(BOSS, 'POST', `/admin/users/${await idOf('b1')}/admin/revoke`, {});
    expect((await self.json()).error.code).toBe('admin.self');

    expect((await call(BOSS, 'POST', `/admin/users/${s2}/admin/revoke`, { reason: '퇴사' })).status).toBe(200);
    expect((await call('google.com|s2|staff2@marketmile.net|1', 'GET', '/admin/me')).status).toBe(403);

    // s2를 다시 관리자로 만들고 boss를 해제한 뒤, s2가 마지막 관리자
    await call(BOSS, 'POST', `/admin/users/${s2}/admin`);
    await call('google.com|s2|staff2@marketmile.net|1', 'POST', `/admin/users/${await idOf('b1')}/admin/revoke`, {});
    await db.query(`delete from admin_invites`);
    const users = await (await call('google.com|s2|staff2@marketmile.net|1', 'GET', '/admin/admins')).json();
    expect(users.admins.map((a: any) => a.id)).toEqual([s2]);
  });

  it('관리자 탭(role=admin) 회원 목록에 바로 보인다', async () => {
    await call('google.com|s3|staff3@marketmile.net|1', 'GET', '/auth/me');
    await call(BOSS, 'POST', '/admin/admins', { email: 'staff3@marketmile.net' });
    const list = await (await call(BOSS, 'GET', '/admin/users?role=admin')).json();
    expect(list.users.map((u: any) => u.email).sort()).toEqual(['boss@marketmile.net', 'staff3@marketmile.net']);
  });
});
