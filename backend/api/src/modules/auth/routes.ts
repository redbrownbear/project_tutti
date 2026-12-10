import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { readBody } from '../../lib/http.js';
import { findOrCreateUser } from '../users/service.js';
import { requireUser } from './middleware.js';
import { socialUid, verifySocialLogin } from './social.js';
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

  app.get('/auth/me', async (c) => {
    const { id, uid, email, displayName, roles } = c.get('user');
    const a = (
      await deps.db.query<{ created_at: string; recent: boolean; birth_year: number | null; age_confirmed_at: string | null; guardian_consent_at: string | null }>(
        `select created_at::text, (created_at > now() - interval '10 minutes') as recent, birth_year, age_confirmed_at::text,
                guardian_consent_at::text from users where id = $1`,
        [id],
      )
    ).rows[0]!;
    return c.json({
      id,
      uid,
      email,
      displayName,
      roles,
      // 로그인 방법(google.com · custom 등) — 화면이 구글로 처음 들어온 회원에게 가입 안내를 띄울 때 쓴다
      signInProvider: c.get('token').signInProvider ?? null,
      createdAt: a.created_at,
      // 방금(10분 안) 만든 계정 — 구글로 처음 들어온 회원에게 가입 안내 · 가입 정보를 묻는 데 쓴다
      joinedJustNow: a.recent,
      // 가입 정보: 태어난 해 · 법정대리인 동의(만 14세 미만일 수 있을 때)
      birthYear: a.birth_year,
      ageConfirmedAt: a.age_confirmed_at,
      guardianConsentAt: a.guardian_consent_at,
    });
  });

  /** 로그인 화면을 여는 데 필요한 공개 값. 설정이 없는 회사는 null — 화면이 버튼을 '준비 중'으로 둔다. */
  app.get('/auth/providers', (c) => {
    const s = deps.socialLogin;
    return c.json({
      kakao: s?.kakao ? { clientId: s.kakao.restApiKey } : null,
      naver: s?.naver ? { clientId: s.naver.clientId } : null,
      // 구글은 Firebase가 바로 처리한다(서버 키 필요 없음)
      google: true,
    });
  });

  for (const provider of ['kakao', 'naver'] as const satisfies SocialProvider[]) {
    /**
     * 웹: { code, redirectUri(카카오) | state(네이버) } — 서버가 회사와 코드를 토큰으로 바꾼다.
     * 앱: { accessToken } — 카카오 · 네이버 SDK가 받은 토큰.
     * 응답: { customToken, isNew } — isNew는 이번에 새로 가입한 회원이면 true.
     * 응답의 customToken으로 Firebase에 로그인한 뒤, 그 ID 토큰으로 다른 API를 부른다.
     */
    app.post(`/auth/${provider}`, async (c) => {
      const body = (await readBody(c, loginBody)) as SocialCredential;
      const profile = await verifySocialLogin(deps.socialLogin, provider, body);
      const uid = socialUid(provider, profile.providerUserId);
      // 처음 들어온 회원인지(탈퇴 뒤 같은 카카오 · 네이버로 다시 온 경우도 새 회원) — 화면이 '새로 가입했어요' 안내를 띄운다
      const existed = (await deps.db.query('select 1 from users where firebase_uid = $1', [uid])).rows.length > 0;
      // 이메일은 비어 있을 때만 회사 값으로 채운다 — 사용자가 내 정보에서 직접 넣은 이메일을 로그인할 때마다 덮어쓰지 않게
      const user = await findOrCreateUser(deps.db, { uid, email: null });
      if (user.status !== 'active') throw new ApiError(403, 'auth.inactive', '이용이 제한된 계정이에요.');
      if (!user.email && profile.email) {
        await deps.db.query('update users set email = $2 where id = $1 and email is null', [user.id, profile.email]);
      }
      if (!user.displayName && profile.nickname) {
        // 처음 한 번만 회사 별명을 이름으로 쓴다. 사용자가 바꾼 이름은 덮어쓰지 않는다
        await deps.db.query('update users set display_name = $2 where id = $1 and display_name is null', [
          user.id,
          profile.nickname.slice(0, 50),
        ]);
      }
      const customToken = await deps.socialLogin!.createCustomToken(uid, { provider });
      return c.json({ customToken, isNew: !existed });
    });
  }
}
