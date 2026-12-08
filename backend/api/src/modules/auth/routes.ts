import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { readBody } from '../../lib/http.js';
import { findOrCreateUser } from '../users/service.js';
import { requireUser } from './middleware.js';
import { resolveSocialUid } from './identities.js';
import { verifySocialLogin } from './social.js';
import type { SocialCredential, SocialProvider } from './social.js';

const token = z.string().trim().min(1).max(2048);
const loginBody = z.union([
  z.object({
    code: token,
    // 카카오는 로그인 화면을 연 주소와 같아야 한다. 회사가 등록된 주소인지 다시 확인한다
    redirectUri: z.url({ protocol: /^https?$/ }).max(500).optional(),
    // 네이버는 로그인 화면을 열 때 보낸 state를 그대로 보내야 한다(위조 확인은 클라이언트가 먼저 한다)
    state: z.string().max(200).optional(),
  }),
  z.object({ accessToken: token }),
]);

export function registerAuthRoutes(app: App, deps: AppDeps) {
  app.use('/auth/me', requireUser(deps));

  app.get('/auth/me', (c) => {
    const { id, uid, email, displayName, roles } = c.get('user');
    return c.json({ id, uid, email, displayName, roles });
  });

  /** 로그인 화면을 여는 데 필요한 공개 값. 설정이 없는 회사는 null — 화면이 버튼을 '준비 중'으로 둔다. */
  app.get('/auth/providers', (c) => {
    const s = deps.socialLogin;
    return c.json({
      kakao: s?.kakao ? { clientId: s.kakao.restApiKey } : null,
      naver: s?.naver ? { clientId: s.naver.clientId } : null,
    });
  });

  for (const provider of ['kakao', 'naver'] as const satisfies SocialProvider[]) {
    /**
     * 웹: { code, redirectUri(카카오) | state(네이버) } — 서버가 회사와 코드를 토큰으로 바꾼다.
     * 앱: { accessToken } — 카카오 · 네이버 SDK가 받은 토큰.
     * 응답의 customToken으로 Firebase에 로그인한 뒤, 그 ID 토큰으로 다른 API를 부른다.
     */
    app.post(`/auth/${provider}`, async (c) => {
      const body = (await readBody(c, loginBody)) as SocialCredential;
      const profile = await verifySocialLogin(deps.socialLogin, provider, body);
      // 같은 사람이 카카오 · 네이버를 둘 다 쓰면(확인된 이메일이 같으면) 한 회원으로 잇는다
      const uid = await resolveSocialUid(deps.db, profile);
      const user = await findOrCreateUser(deps.db, { uid, email: profile.email });
      if (user.status !== 'active') throw new ApiError(403, 'auth.inactive', '이용이 제한된 계정이에요.');
      if (!user.displayName && profile.nickname) {
        // 처음 한 번만 회사 별명을 이름으로 쓴다. 사용자가 바꾼 이름은 덮어쓰지 않는다
        await deps.db.query('update users set display_name = $2 where id = $1 and display_name is null', [
          user.id,
          profile.nickname.slice(0, 50),
        ]);
      }
      const customToken = await deps.socialLogin!.createCustomToken(uid, { provider });
      return c.json({ customToken });
    });
  }
}
