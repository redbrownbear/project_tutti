import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { freshDb } from './helpers.js';

/** 토큰 모양: <방법>|<uid>|<이메일>|<확인여부> — 예: google.com|u1|a@marketmile.net|1 */
const verify: VerifyIdToken = async (t) => {
  const [signInProvider, uid, email, verified] = t.split('|');
  if (!uid) throw new Error('bad');
  return { uid, email: email || null, emailVerified: verified === '1', signInProvider };
};

describe('관리자 접속: 회사 Google 계정만', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let app: ReturnType<typeof createApp>;
  beforeEach(async () => {
    db = await freshDb();
    app = createApp({
      verifyIdToken: verify,
      db,
      adminAccess: { emailDomains: ['marketmile.net'], bootstrapEmails: ['boss@marketmile.net'] },
    });
  });
  const get = (token: string) => app.request('/admin/me', { headers: { Authorization: `Bearer ${token}` } });
  const makeAdmin = async (uid: string) => {
    await app.request('/auth/me', { headers: { Authorization: `Bearer custom|${uid}||0` } });
    await db.query(
      `insert into user_roles (user_id, role) select id, 'admin' from users where firebase_uid = $1`,
      [uid],
    );
  };

  it('역할이 있고 회사 Google 계정이면 통과', async () => {
    await makeAdmin('a1');
    const res = await get('google.com|a1|staff@marketmile.net|1');
    expect(res.status).toBe(200);
    expect((await res.json()).roles).toContain('admin');
  });

  it('역할이 있어도 다른 도메인 · 다른 로그인 방법 · 미확인 이메일이면 막는다', async () => {
    await makeAdmin('a2');
    for (const t of [
      'google.com|a2|staff@gmail.com|1',
      'password|a2|staff@marketmile.net|1',
      'custom|a2|staff@marketmile.net|1',
      'google.com|a2|staff@marketmile.net|0',
      'google.com|a2|staff@evilmarketmile.net|1',
    ]) {
      const res = await get(t);
      expect(res.status, t).toBe(403);
      expect((await res.json()).error.code).toBe('auth.admin_account_required');
    }
  });

  it('회사 계정이어도 역할이 없으면 막는다', async () => {
    const res = await get('google.com|n1|someone@marketmile.net|1');
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('auth.forbidden');
  });

  it('첫 관리자 목록에 있는 계정은 처음 들어올 때 역할을 받고 감사 로그가 남는다', async () => {
    expect((await get('google.com|b1|Boss@marketmile.net|1')).status).toBe(200);
    expect((await get('google.com|b1|Boss@marketmile.net|1')).status).toBe(200);
    const logs = await db.query<any>(`select action from audit_logs`);
    expect(logs.rows).toEqual([{ action: 'admin.bootstrap_grant' }]);
  });

  it('일반 회원도 Google로 로그인한다(웹 v4 #22). 회사 도메인이 아니면 관리자 API는 여전히 막힌다', async () => {
    const res = await app.request('/auth/me', { headers: { Authorization: 'Bearer google.com|g1|someone@gmail.com|1' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ signInProvider: 'google.com', joinedJustNow: true });
    const n = await db.query<any>(`select count(*)::int n from users where firebase_uid = 'g1'`);
    expect(n.rows[0].n).toBe(1);
    // 역할을 줘도 회사 도메인 Google 계정이 아니면 관리자 API는 403
    await db.query(`insert into user_roles (user_id, role) select id, 'admin' from users where firebase_uid = 'g1'`);
    const admin = await get('google.com|g1|someone@gmail.com|1');
    expect(admin.status).toBe(403);
    expect((await admin.json()).error.code).toBe('auth.admin_account_required');
    const kakao = await app.request('/auth/me', { headers: { Authorization: 'Bearer custom|kakao:1||0' } });
    expect(kakao.status).toBe(200);
  });

  it('관리자 계정은 일반 사이트 API에 들어오지 못한다(관리자 화면 API만)', async () => {
    const me = (token: string) => app.request('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    // 역할이 있는 계정: 로그인 방법과 상관없이 막는다
    await makeAdmin('a9');
    for (const t of ['google.com|a9|staff@marketmile.net|1', 'custom|a9||0']) {
      const res = await me(t);
      expect(res.status, t).toBe(403);
      expect((await res.json()).error.code).toBe('auth.admin_account');
    }
    expect((await get('google.com|a9|staff@marketmile.net|1')).status).toBe(200);
    // 첫 관리자 목록의 계정: 아직 역할이 없어도 막고, 일반 회원으로 만들지 않는다
    const boss = await me('google.com|b9|Boss@marketmile.net|1');
    expect(boss.status).toBe(403);
    expect((await boss.json()).error.code).toBe('auth.admin_account');
    expect((await db.query<any>(`select count(*)::int n from users where firebase_uid = 'b9'`)).rows[0].n).toBe(0);
    // 관리자 역할을 거두면 다시 일반 회원으로 들어온다
    await db.query(`delete from user_roles where role = 'admin'`);
    expect((await me('custom|a9||0')).status).toBe(200);
  });

  it('첫 관리자 목록이라도 Google 로그인이 아니면 역할을 주지 않는다', async () => {
    expect((await get('password|b2|boss@marketmile.net|1')).status).toBe(403);
    const n = await db.query<any>(`select count(*)::int n from user_roles where role = 'admin'`);
    expect(n.rows[0].n).toBe(0);
  });

  it('이메일 · 비밀번호 로그인은 허용 목록(PG 심사용 테스트 계정)만 받는다', async () => {
    const app2 = createApp({
      verifyIdToken: verify,
      db,
      adminAccess: { emailDomains: ['marketmile.net'] },
      testLoginEmails: ['pg-review@lesson-link.co'],
    });
    const me = (token: string) => app2.request('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    const denied = await me('password|p1|someone@gmail.com|0');
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe('auth.provider_not_allowed');
    expect((await me('password|p2|PG-Review@lesson-link.co|0')).status).toBe(200);
    // 허용 목록이 없으면(app) 비밀번호 로그인은 모두 거부
    expect((await app.request('/auth/me', { headers: { Authorization: 'Bearer password|p3|pg-review@lesson-link.co|0' } })).status).toBe(403);
  });
});
