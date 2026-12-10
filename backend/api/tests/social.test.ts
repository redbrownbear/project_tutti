import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import type { SocialLoginDeps } from '../src/modules/auth/social.js';
import { freshDb } from './helpers.js';

const fakeVerify: VerifyIdToken = async (token) => {
  const m = /^ok:(.+)$/.exec(token);
  if (!m?.[1]) throw new Error('invalid token');
  return { uid: m[1], email: null };
};

type Call = { url: string; init?: RequestInit | undefined };
let calls: Call[];
/** url 앞부분 → 응답. 맞는 게 없으면 401 */
let routes: Record<string, { status?: number; body: unknown }>;

const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  calls.push({ url, init });
  const hit = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
  const r = hit?.[1] ?? { status: 401, body: { msg: 'no' } };
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
}) as typeof fetch;

const issued: { uid: string; claims: Record<string, unknown> }[] = [];
const social: SocialLoginDeps = {
  kakao: { restApiKey: 'kakao-rest', clientSecret: 'kakao-secret', appId: '1234' },
  naver: { clientId: 'naver-id', clientSecret: 'naver-secret' },
  createCustomToken: async (uid, claims) => {
    issued.push({ uid, claims });
    return `custom:${uid}`;
  },
  fetch: fakeFetch,
};

let db: PGlite;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await freshDb();
  app = createApp({ verifyIdToken: fakeVerify, db, socialLogin: social });
});

beforeEach(() => {
  calls = [];
  routes = {};
  issued.length = 0;
});

const post = (path: string, body: unknown, a = app) =>
  a.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const kakaoMe = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  kakao_account: { profile: { nickname: '카카오유노' }, ...extra },
});

describe('GET /auth/providers', () => {
  it('returns public client ids only', async () => {
    const res = await app.request('/auth/providers');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ kakao: { clientId: 'kakao-rest' }, naver: { clientId: 'naver-id' }, google: true });
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('returns null for providers without keys (no auth needed)', async () => {
    const bare = createApp({ verifyIdToken: fakeVerify, db });
    expect(await (await bare.request('/auth/providers')).json()).toEqual({ kakao: null, naver: null, google: true });
  });
});

describe('POST /auth/kakao', () => {
  it('exchanges the code, creates the user and returns a custom token', async () => {
    routes = {
      'https://kauth.kakao.com/oauth/token': { body: { access_token: 'k-at' } },
      'https://kapi.kakao.com/v2/user/me': {
        body: kakaoMe(111, { email: 'k@example.com', is_email_valid: true, is_email_verified: true }),
      },
    };
    const res = await post('/auth/kakao', { code: 'c1', redirectUri: 'https://project-masters-dev.web.app/oauth/kakao' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ customToken: 'custom:kakao:111', isNew: true });
    expect(issued).toEqual([{ uid: 'kakao:111', claims: { provider: 'kakao' } }]);

    const form = new URLSearchParams(String(calls[0]!.init!.body));
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'authorization_code',
      client_id: 'kakao-rest',
      redirect_uri: 'https://project-masters-dev.web.app/oauth/kakao',
      code: 'c1',
      client_secret: 'kakao-secret',
    });
    expect(calls[1]!.init!.headers).toEqual({ Authorization: 'Bearer k-at' });

    const row = (await db.query<{ email: string; display_name: string }>(
      "select email, display_name from users where firebase_uid = 'kakao:111'",
    )).rows[0];
    expect(row).toEqual({ email: 'k@example.com', display_name: '카카오유노' });

    // 커스텀 토큰으로 Firebase에 로그인한 뒤의 ID 토큰(uid 같음)으로 같은 사용자가 보인다
    const me = await app.request('/auth/me', { headers: { Authorization: 'Bearer ok:kakao:111' } });
    expect(await me.json()).toMatchObject({ uid: 'kakao:111', displayName: '카카오유노', roles: ['user'] });
  });

  it('does not store an unverified email and keeps a changed display name', async () => {
    await db.query("update users set display_name = '바꾼이름' where firebase_uid = 'kakao:111'");
    routes = {
      'https://kauth.kakao.com/oauth/token': { body: { access_token: 'k-at' } },
      'https://kapi.kakao.com/v2/user/me': { body: kakaoMe(222, { email: 'x@example.com', is_email_verified: false }) },
    };
    expect((await post('/auth/kakao', { code: 'c2', redirectUri: 'http://localhost:5000/oauth/kakao' })).status).toBe(200);
    const row = (await db.query<{ email: string | null }>("select email from users where firebase_uid = 'kakao:222'")).rows[0];
    expect(row?.email).toBeNull();

    routes['https://kapi.kakao.com/v2/user/me'] = { body: kakaoMe(111) };
    const back = await post('/auth/kakao', { code: 'c3', redirectUri: 'http://localhost:5000/oauth/kakao' });
    expect(back.status).toBe(200);
    expect(await back.json()).toMatchObject({ isNew: false });
    const again = (await db.query<{ display_name: string; n: number }>(
      "select display_name, (select count(*)::int from users where firebase_uid = 'kakao:111') as n from users where firebase_uid = 'kakao:111'",
    )).rows[0];
    expect(again).toEqual({ display_name: '바꾼이름', n: 1 });
  });

  it('400 when Kakao rejects the code', async () => {
    routes = { 'https://kauth.kakao.com/oauth/token': { status: 400, body: { error: 'invalid_grant' } } };
    const res = await post('/auth/kakao', { code: 'bad', redirectUri: 'https://project-masters-dev.web.app/oauth/kakao' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'auth.social_failed' } });
    expect(issued).toEqual([]);
  });

  it('400 without redirectUri for code login, and for a bad body', async () => {
    expect((await post('/auth/kakao', { code: 'c' })).status).toBe(400);
    expect((await post('/auth/kakao', {})).status).toBe(400);
    expect((await post('/auth/kakao', { code: 'c', redirectUri: 'javascript:alert(1)' })).status).toBe(400);
  });

  it('accepts an app SDK access token only when it belongs to our app', async () => {
    routes = {
      'https://kapi.kakao.com/v1/user/access_token_info': { body: { id: 333, app_id: 1234 } },
      'https://kapi.kakao.com/v2/user/me': { body: kakaoMe(333) },
    };
    expect(await (await post('/auth/kakao', { accessToken: 'sdk-at' })).json()).toEqual({ customToken: 'custom:kakao:333', isNew: true });

    routes['https://kapi.kakao.com/v1/user/access_token_info'] = { body: { id: 333, app_id: 9999 } };
    expect((await post('/auth/kakao', { accessToken: 'other-app-at' })).status).toBe(400);
  });

  it('403 for a suspended user', async () => {
    await db.query("update users set status = 'suspended' where firebase_uid = 'kakao:333'");
    routes = {
      'https://kapi.kakao.com/v1/user/access_token_info': { body: { id: 333, app_id: 1234 } },
      'https://kapi.kakao.com/v2/user/me': { body: kakaoMe(333) },
    };
    const res = await post('/auth/kakao', { accessToken: 'sdk-at' });
    expect(res.status).toBe(403);
    expect(issued).toEqual([]);
  });
});

describe('withdraw then log in again', () => {
  const kakaoLogin = () => {
    routes = {
      'https://kauth.kakao.com/oauth/token': { body: { access_token: 'k-at' } },
      'https://kapi.kakao.com/v2/user/me': { body: kakaoMe(444) },
      'https://kapi.kakao.com/v1/user/unlink': { body: { id: 444 } },
    };
    return post('/auth/kakao', { code: 'w', redirectUri: 'https://project-masters-dev.web.app/oauth/kakao' });
  };
  const leave = (a = app) => a.request('/me', { method: 'DELETE', headers: { Authorization: 'Bearer ok:kakao:444', 'Content-Type': 'application/json' }, body: '{}' });

  it('starts a new member (isNew) and does not call Kakao unlink without an admin key', async () => {
    expect(await (await kakaoLogin()).json()).toMatchObject({ isNew: true });
    const oldId = (await db.query<{ id: string }>("select id from users where firebase_uid = 'kakao:444'")).rows[0]!.id;
    calls = [];
    expect((await leave()).status).toBe(200);
    expect(calls.some((c) => c.url.includes('/v1/user/unlink'))).toBe(false);

    expect(await (await kakaoLogin()).json()).toMatchObject({ isNew: true });
    const newId = (await db.query<{ id: string }>("select id from users where firebase_uid = 'kakao:444'")).rows[0]!.id;
    expect(newId).not.toBe(oldId);
  });

  it('unlinks the Kakao account with the admin key so consent is asked again', async () => {
    const withAdmin = createApp({ verifyIdToken: fakeVerify, db, socialLogin: { ...social, kakao: { ...social.kakao!, adminKey: 'kakao-admin' } } });
    routes = { 'https://kapi.kakao.com/v1/user/unlink': { body: { id: 444 } } };
    calls = [];
    expect((await leave(withAdmin)).status).toBe(200);
    const unlink = calls.find((c) => c.url === 'https://kapi.kakao.com/v1/user/unlink');
    expect(unlink?.init?.headers).toMatchObject({ Authorization: 'KakaoAK kakao-admin' });
    expect(Object.fromEntries(new URLSearchParams(String(unlink?.init?.body)))).toEqual({ target_id_type: 'user_id', target_id: '444' });
  });

  it('still withdraws when Kakao unlink fails', async () => {
    await kakaoLogin();
    const withAdmin = createApp({ verifyIdToken: fakeVerify, db, socialLogin: { ...social, kakao: { ...social.kakao!, adminKey: 'kakao-admin' } } });
    routes = { 'https://kapi.kakao.com/v1/user/unlink': { status: 401, body: { code: -401 } } };
    expect((await leave(withAdmin)).status).toBe(200);
    expect((await db.query("select 1 from users where firebase_uid = 'kakao:444'")).rows.length).toBe(0);
  });
});

describe('email from the provider', () => {
  it('fills an empty email but never overwrites one the user typed', async () => {
    routes = {
      'https://nid.naver.com/oauth2.0/token': { body: { access_token: 'n' } },
      'https://openapi.naver.com/v1/nid/me': { body: { resultcode: '00', response: { id: 'em1' } } },
    };
    await post('/auth/naver', { code: 'c', state: 's' });
    expect((await db.query("select email from users where firebase_uid = 'naver:em1'")).rows[0]).toEqual({ email: null });

    routes['https://openapi.naver.com/v1/nid/me'] = { body: { resultcode: '00', response: { id: 'em1', email: 'from-naver@example.com' } } };
    await post('/auth/naver', { code: 'c', state: 's' });
    expect((await db.query("select email from users where firebase_uid = 'naver:em1'")).rows[0]).toEqual({ email: 'from-naver@example.com' });

    await db.query("update users set email = 'typed@example.com' where firebase_uid = 'naver:em1'");
    await post('/auth/naver', { code: 'c', state: 's' });
    expect((await db.query("select email from users where firebase_uid = 'naver:em1'")).rows[0]).toEqual({ email: 'typed@example.com' });
  });
});

describe('POST /auth/naver', () => {
  it('exchanges the code with state and returns a custom token', async () => {
    routes = {
      'https://nid.naver.com/oauth2.0/token': { body: { access_token: 'n-at' } },
      'https://openapi.naver.com/v1/nid/me': {
        body: { resultcode: '00', response: { id: 'abcDEF', nickname: '네이버유노', email: 'n@example.com' } },
      },
    };
    const res = await post('/auth/naver', { code: 'nc', state: 's1' });
    expect(await res.json()).toEqual({ customToken: 'custom:naver:abcDEF', isNew: true });
    const q = new URL(calls[0]!.url).searchParams;
    expect(Object.fromEntries(q)).toEqual({
      grant_type: 'authorization_code',
      client_id: 'naver-id',
      client_secret: 'naver-secret',
      code: 'nc',
      state: 's1',
    });
    const row = (await db.query("select email, display_name from users where firebase_uid = 'naver:abcDEF'")).rows[0];
    expect(row).toEqual({ email: 'n@example.com', display_name: '네이버유노' });
  });

  it('400 when Naver returns an error body with 200', async () => {
    routes = { 'https://nid.naver.com/oauth2.0/token': { body: { error: 'invalid_request' } } };
    const res = await post('/auth/naver', { code: 'nc', state: 's1' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'auth.social_failed' } });
  });

  it('400 without state for code login', async () => {
    expect((await post('/auth/naver', { code: 'nc' })).status).toBe(400);
  });

  it('accepts an app SDK access token', async () => {
    routes = { 'https://openapi.naver.com/v1/nid/me': { body: { resultcode: '00', response: { id: 'zzz' } } } };
    expect(await (await post('/auth/naver', { accessToken: 'sdk' })).json()).toEqual({ customToken: 'custom:naver:zzz', isNew: true });
  });
});

describe('providers without keys', () => {
  it('503 so screens can show "준비 중"', async () => {
    const bare = createApp({ verifyIdToken: fakeVerify, db });
    const res = await post('/auth/kakao', { code: 'c', redirectUri: 'https://a.example/x' }, bare);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: 'auth.provider_unavailable' } });
    expect((await post('/auth/naver', { accessToken: 't' }, bare)).status).toBe(503);
  });

  it('503 for Kakao app login without the app id', async () => {
    const noAppId = createApp({
      verifyIdToken: fakeVerify,
      db,
      socialLogin: { ...social, kakao: { restApiKey: 'kakao-rest' } },
    });
    expect((await post('/auth/kakao', { accessToken: 't' }, noAppId)).status).toBe(503);
  });
});
