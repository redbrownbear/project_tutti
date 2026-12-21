import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { freshDb } from './helpers.js';

/** 토큰 모양: <방법>|<uid>|<이메일> */
const verify: VerifyIdToken = async (t) => {
  const [signInProvider, uid, email] = t.split('|');
  if (!uid) throw new Error('bad');
  return { uid, email: email || null, emailVerified: false, signInProvider };
};

// LIVE PG 심사용 선생님(pg-teacher)은 심사 신청하면 바로 승인된다(관리자 테스트 계정을 LIVE에 두지 않으므로)
// 테스트마다 새 DB에 마이그레이션을 모두 돌려서 CI에서는 기본 5초를 넘길 때가 있다
describe('PG 심사용 테스트 선생님 자동 승인', { timeout: 20_000 }, () => {
  async function setup() {
    const db = await freshDb();
    const app = createApp({
      verifyIdToken: verify,
      db,
      adminAccess: { emailDomains: ['marketmile.net'] },
      testLoginEmails: ['pg-review@lesson-link.co', 'pg-teacher@lesson-link.co'],
      testAutoApproveEmails: ['pg-teacher@lesson-link.co'],
    });
    const cat = (await db.query<{ id: string }>(`select id from categories where slug = 'music-piano'`)).rows[0]!.id;
    const req = (token: string, method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const apply = async (token: string) => {
      await req(token, 'POST', '/experts/profile', { displayName: '심사용', categoryIds: [cat], lessonGoals: ['hobby'], lessonModes: ['comment'] });
      return req(token, 'POST', '/experts/profile/submit');
    };
    return { db, apply };
  }

  it('허용 목록 선생님은 바로 승인되고 선생님 역할을 받는다', async () => {
    const { db, apply } = await setup();
    const res = await apply('password|t1|PG-Teacher@lesson-link.co');
    expect(res.status).toBe(200);
    expect((await res.json()).profile.status).toBe('approved');
    const roles = await db.query<{ role: string }>(`select r.role from user_roles r join users u on u.id = r.user_id where u.firebase_uid = 't1'`);
    expect(roles.rows.map((r) => r.role)).toContain('expert');
  });

  it('다른 테스트 계정 · 다른 로그인 방법은 검토 대기로 남는다', async () => {
    const { apply } = await setup();
    expect((await (await apply('password|t2|pg-review@lesson-link.co')).json()).profile.status).toBe('pending');
    expect((await (await apply('google.com|t3|pg-teacher@lesson-link.co')).json()).profile.status).toBe('pending');
  });
});
