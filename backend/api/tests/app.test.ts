import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';

const fakeVerify: VerifyIdToken = async (token) => {
  if (token === 'good-token') return { uid: 'user-1', email: 'user1@example.com' };
  throw new Error('invalid token');
};

const app = createApp({ verifyIdToken: fakeVerify });

describe('GET /healthz', () => {
  it('returns ok', async () => {
    const res = await app.request('/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});

describe('GET /auth/me', () => {
  it('401 without Authorization header', async () => {
    const res = await app.request('/auth/me');
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: 'auth.unauthorized' } });
  });

  it('401 with invalid token', async () => {
    const res = await app.request('/auth/me', { headers: { Authorization: 'Bearer bad-token' } });
    expect(res.status).toBe(401);
  });

  it('401 with non-Bearer scheme', async () => {
    const res = await app.request('/auth/me', { headers: { Authorization: 'Basic good-token' } });
    expect(res.status).toBe(401);
  });

  it('200 with valid token returns uid and email from the token', async () => {
    const res = await app.request('/auth/me?uid=someone-else', {
      headers: { Authorization: 'Bearer good-token', 'x-user-id': 'someone-else' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ uid: 'user-1', email: 'user1@example.com' });
  });
});
