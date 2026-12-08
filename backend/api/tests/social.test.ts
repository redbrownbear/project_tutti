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
    expect(body).toEqual({ kakao: { clientId: 'kakao-rest' }, naver: { clientId: 'naver-id' } });
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('returns null for providers without keys (no auth needed)', async () => {
    const bare = createApp({ verifyIdToken: fakeVerify, db });
    expect(await (await bare.request('/auth/providers')).json()).toEqual({ kakao: null, naver: null });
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
    expect(await res.json()).toEqual({ customToken: 'custom:kakao:111' });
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
    expect((await post('/auth/kakao', { code: 'c3', redirectUri: 'http://localhost:5000/oauth/kakao' })).status).toBe(200);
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
    expect(await (await post('/auth/kakao', { accessToken: 'sdk-at' })).json()).toEqual({ customToken: 'custom:kakao:333' });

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

describe('POST /auth/naver', () => {
  it('exchanges the code with state and returns a custom token', async () => {
    routes = {
      'https://nid.naver.com/oauth2.0/token': { body: { access_token: 'n-at' } },
      'https://openapi.naver.com/v1/nid/me': {
        body: { resultcode: '00', response: { id: 'abcDEF', nickname: '네이버유노', email: 'n@example.com' } },
      },
    };
    const res = await post('/auth/naver', { code: 'nc', state: 's1' });
    expect(await res.json()).toEqual({ customToken: 'custom:naver:abcDEF' });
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
    expect(await (await post('/auth/naver', { accessToken: 'sdk' })).json()).toEqual({ customToken: 'custom:naver:zzz' });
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

describe('one member across Kakao and Naver', () => {
  const kakaoRoutes = (id: number, email: string | null) => ({
    'https://kauth.kakao.com/oauth/token': { body: { access_token: 'k' } },
    'https://kapi.kakao.com/v2/user/me': {
      body: kakaoMe(id, email ? { email, is_email_valid: true, is_email_verified: true } : {}),
    },
  });
  const naverRoutes = (id: string, email: string | null) => ({
    'https://nid.naver.com/oauth2.0/token': { body: { access_token: 'n' } },
    'https://openapi.naver.com/v1/nid/me': { body: { resultcode: '00', response: { id, nickname: '네이버', ...(email ? { email } : {}) } } },
  });
  const kakaoLogin = () => post('/auth/kakao', { code: 'c', redirectUri: 'https://project-masters-dev.web.app/oauth/kakao' });
  const naverLogin = () => post('/auth/naver', { code: 'c', state: 's' });
  const memberCount = async (email: string) =>
    (await db.query<{ n: number }>('select count(*)::int as n from users where lower(email) = lower($1)', [email])).rows[0]!.n;

  it('Naver with the same email signs into the Kakao member, both ways and repeatedly', async () => {
    routes = kakaoRoutes(5001, 'same@example.com');
    expect(await (await kakaoLogin()).json()).toEqual({ customToken: 'custom:kakao:5001' });

    routes = naverRoutes('nv5001', 'SAME@example.com');
    expect(await (await naverLogin()).json()).toEqual({ customToken: 'custom:kakao:5001' });
    // 이메일 동의를 나중에 빼도 이미 이은 계정이라 같은 회원
    routes = naverRoutes('nv5001', null);
    expect(await (await naverLogin()).json()).toEqual({ customToken: 'custom:kakao:5001' });
    expect(await memberCount('same@example.com')).toBe(1);

    const ids = await db.query("select provider from user_identities i join users u on u.id = i.user_id where u.firebase_uid = 'kakao:5001' order by provider");
    expect(ids.rows).toEqual([{ provider: 'kakao' }, { provider: 'naver' }]);
  });

  it('Naver first, then Kakao with the same verified email', async () => {
    routes = naverRoutes('nv6001', 'n-first@example.com');
    expect(await (await naverLogin()).json()).toEqual({ customToken: 'custom:naver:nv6001' });
    routes = kakaoRoutes(6001, 'n-first@example.com');
    expect(await (await kakaoLogin()).json()).toEqual({ customToken: 'custom:naver:nv6001' });
  });

  it('keeps separate members without a matching email, and never links a second account of the same provider', async () => {
    routes = kakaoRoutes(7001, null);
    expect(await (await kakaoLogin()).json()).toEqual({ customToken: 'custom:kakao:7001' });
    routes = naverRoutes('nv7001', 'other@example.com');
    expect(await (await naverLogin()).json()).toEqual({ customToken: 'custom:naver:nv7001' });

    // 같은 이메일이어도 이미 카카오가 이어진 회원에 다른 카카오 계정을 잇지 않는다
    routes = kakaoRoutes(7002, 'other@example.com');
    expect(await (await kakaoLogin()).json()).toEqual({ customToken: 'custom:naver:nv7001' });
    routes = kakaoRoutes(7003, 'other@example.com');
    expect(await (await kakaoLogin()).json()).toEqual({ customToken: 'custom:kakao:7003' });
  });

  it('does not link an unverified Kakao email', async () => {
    routes = naverRoutes('nv8001', 'unv@example.com');
    await naverLogin();
    routes = {
      'https://kauth.kakao.com/oauth/token': { body: { access_token: 'k' } },
      'https://kapi.kakao.com/v2/user/me': { body: kakaoMe(8001, { email: 'unv@example.com', is_email_valid: true, is_email_verified: false }) },
    };
    expect(await (await kakaoLogin()).json()).toEqual({ customToken: 'custom:kakao:8001' });
  });

  it('does not link to admin/test accounts, and a suspended member stays blocked on the other provider', async () => {
    await db.query("insert into users (firebase_uid, email) values ('google-uid-1', 'boss@marketmile.net')");
    routes = naverRoutes('nv9001', 'boss@marketmile.net');
    expect(await (await naverLogin()).json()).toEqual({ customToken: 'custom:naver:nv9001' });

    routes = kakaoRoutes(9002, 'banned@example.com');
    await kakaoLogin();
    await db.query("update users set status = 'suspended' where firebase_uid = 'kakao:9002'");
    routes = naverRoutes('nv9002', 'banned@example.com');
    expect((await naverLogin()).status).toBe(403);
    expect(await memberCount('banned@example.com')).toBe(1);
  });
});
