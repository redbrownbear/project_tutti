import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { readBody } from '../../lib/http.js';
import { registerPushToken, removePushToken } from './service.js';

const token = z.string().trim().min(10).max(4096);
const registerBody = z.object({ token, platform: z.enum(['web', 'android', 'ios']) }).strict();
const removeBody = z.object({ token }).strict();

/** 기기 푸시 토큰(로그인은 /me/* 미들웨어가 확인한다). 앱 · 웹이 로그인 뒤(그리고 토큰이 바뀔 때) 등록하고, 로그아웃할 때 지운다. */
export function registerPushRoutes(app: App, deps: AppDeps) {
  app.post('/me/push-tokens', async (c) => {
    const body = await readBody(c, registerBody);
    await registerPushToken(deps.db, c.get('user').id, body.token, body.platform);
    return c.json({ ok: true });
  });

  app.delete('/me/push-tokens', async (c) => {
    const body = await readBody(c, removeBody);
    await removePushToken(deps.db, c.get('user').id, body.token);
    return c.json({ ok: true });
  });
}
