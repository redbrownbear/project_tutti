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

describe('개발 환경 접속 제한(devAccess)', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  beforeEach(async () => {
    db = await freshDb();
  });
  const me = (app: ReturnType<typeof createApp>, token: string) =>
    app.request('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  const userCount = async () => Number((await db.query<{ n: string }>('select count(*) n from users')).rows[0]!.n);

  it('켜져 있으면 회사 Google 계정 · 허용 목록만 통과하고, 막힌 사람은 계정도 만들지 않는다', async () => {
    const app = createApp({
      verifyIdToken: verify,
      db,
      devAccess: { emailDomains: ['marketmile.net'], accounts: ['kakao:777', 'pg-review@lesson-link.co'] },
    });
    for (const t of ['google.com|g1|dev@marketmile.net|1', 'custom|kakao:777||0', 'password|p1|PG-Review@lesson-link.co|1']) {
      expect((await me(app, t)).status, t).toBe(200);
    }
    const before = await userCount();
    for (const t of [
      'custom|kakao:1||0',
      'google.com|g2|someone@gmail.com|1',
      'google.com|g3|dev@marketmile.net|0',
      'password|p2|dev@marketmile.net|1',
    ]) {
      const res = await me(app, t);
      expect(res.status, t).toBe(403);
      expect((await res.json()).error.code).toBe('auth.dev_only');
    }
    expect(await userCount()).toBe(before);
  });

  it('회사 도메인 목록이 비면(DEV_ACCESS_DOMAINS=none) 회사 Google 계정도 막는다', async () => {
    const app = createApp({ verifyIdToken: verify, db, devAccess: { emailDomains: [], accounts: ['pg-review@lesson-link.co'] } });
    const res = await me(app, 'google.com|g9|boss@marketmile.net|1');
    expect(res.status).toBe(403);
  });

  it('없으면(LIVE) 누구나 로그인할 수 있다', async () => {
    const app = createApp({ verifyIdToken: verify, db });
    expect((await me(app, 'custom|kakao:1||0')).status).toBe(200);
  });

  it('로그인이 필요 없는 공개 API와 /health는 그대로 열린다', async () => {
    const app = createApp({ verifyIdToken: verify, db, devAccess: { emailDomains: ['marketmile.net'], accounts: [] } });
    expect((await app.request('/health')).status).toBe(200);
    expect((await app.request('/categories')).status).toBe(200);
  });

  it('허가 목록의 이메일은 테스트 로그인(이메일 · 비밀번호)으로 들어올 수 있다', async () => {
    const app = createApp({
      verifyIdToken: verify,
      db,
      adminAccess: { emailDomains: ['marketmile.net'] },
      testLoginEmails: ['pg-review@lesson-link.co'],
      devAccess: { emailDomains: ['marketmile.net'], accounts: ['qa1@lesson-link.co'] },
    });
    expect((await me(app, 'password|q1|qa1@lesson-link.co|0')).status).toBe(200);
    expect((await me(app, 'password|q2|pg-review@lesson-link.co|0')).status).toBe(403);
    expect((await me(app, 'password|q3|other@lesson-link.co|0')).status).toBe(403);
  });

  it('개발 환경 관리자 테스트 계정은 비밀번호 로그인으로 관리자 API를 쓸 수 있고, 처음 들어올 때 역할을 받는다', async () => {
    const app = createApp({
      verifyIdToken: verify,
      db,
      adminAccess: { emailDomains: ['marketmile.net'] },
      devAccess: { emailDomains: ['marketmile.net'], accounts: [], adminAccounts: ['admin001@lesson-link.co'] },
    });
    const admin = (t: string) => app.request('/admin/me', { headers: { Authorization: `Bearer ${t}` } });
    expect((await admin('password|ad1|admin001@lesson-link.co|0')).status).toBe(200);
    expect((await admin('password|ad1|admin001@lesson-link.co|0')).status).toBe(200);
    // 목록 밖 비밀번호 계정 · 같은 이메일이라도 다른 로그인 방법은 안 된다
    expect((await admin('password|ad2|admin002@lesson-link.co|0')).status).toBe(403);
    expect((await admin('custom|ad3|admin001@lesson-link.co|0')).status).toBe(403);
    // 관리자 테스트 계정은 일반 사이트 API에는 들어오지 못한다
    const web = await me(app, 'password|ad1|admin001@lesson-link.co|0');
    expect(web.status).toBe(403);
    expect((await web.json()).error.code).toBe('auth.admin_account');
  });

  it('devAccess가 없으면(LIVE) 같은 계정도 관리자가 될 수 없다', async () => {
    const app = createApp({ verifyIdToken: verify, db, adminAccess: { emailDomains: ['marketmile.net'] }, testLoginEmails: ['admin001@lesson-link.co'] });
    const res = await app.request('/admin/me', { headers: { Authorization: 'Bearer password|ad1|admin001@lesson-link.co|0' } });
    expect(res.status).toBe(403);
  });
});
