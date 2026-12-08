import { ApiError } from '../../lib/errors.js';

/**
 * 카카오 · 네이버 간편로그인. 서버가 각 회사에 직접 물어 사용자를 확인한 뒤 Firebase 커스텀 토큰을 내준다.
 * 클라이언트가 보낸 사용자 id · 이메일은 믿지 않는다 — 회사 API가 돌려준 값만 쓴다.
 */
export type SocialProvider = 'kakao' | 'naver';

export type KakaoConfig = {
  /** REST API 키(공개 값 — 로그인 주소에 들어간다) */
  restApiKey: string;
  /** 보안 > Client Secret을 켰으면 넣는다 */
  clientSecret?: string | undefined;
  /** 앱 ID(숫자). 앱(SDK)에서 받은 액세스 토큰이 우리 앱 것인지 확인할 때 쓴다. 없으면 액세스 토큰 로그인은 막는다 */
  appId?: string | undefined;
  /** 어드민 키(비공개). 있으면 탈퇴할 때 카카오와의 연결을 끊어, 다시 로그인하면 동의 화면부터 나오게 한다 */
  adminKey?: string | undefined;
};

export type NaverConfig = {
  clientId: string;
  clientSecret: string;
};

export type SocialLoginDeps = {
  kakao?: KakaoConfig | undefined;
  naver?: NaverConfig | undefined;
  /** Firebase 커스텀 토큰 발급. 테스트에서는 가짜로 바꿔 끼운다 */
  createCustomToken: (uid: string, claims: Record<string, unknown>) => Promise<string>;
  /** 회사 API 호출. 테스트에서는 가짜로 바꿔 끼운다 */
  fetch?: typeof fetch | undefined;
};

/** 회사 API가 확인해 준 사용자 */
export type SocialProfile = {
  provider: SocialProvider;
  /** 회사가 준 사용자 번호(앱마다 다르다) */
  providerUserId: string;
  email: string | null;
  nickname: string | null;
};

export type SocialCredential = { code: string; redirectUri?: string | undefined; state?: string | undefined } | { accessToken: string };

const KAKAO_TOKEN = 'https://kauth.kakao.com/oauth/token';
const KAKAO_ME = 'https://kapi.kakao.com/v2/user/me';
const KAKAO_TOKEN_INFO = 'https://kapi.kakao.com/v1/user/access_token_info';
const KAKAO_UNLINK = 'https://kapi.kakao.com/v1/user/unlink';
const NAVER_TOKEN = 'https://nid.naver.com/oauth2.0/token';
const NAVER_ME = 'https://openapi.naver.com/v1/nid/me';

/** Firebase uid. 회사 이름을 앞에 붙여 두 회사의 번호가 겹치지 않게 한다 */
export function socialUid(provider: SocialProvider, providerUserId: string): string {
  return `${provider}:${providerUserId}`;
}

class SocialRejected extends Error {}

function rejected(provider: SocialProvider): ApiError {
  const name = provider === 'kakao' ? '카카오' : '네이버';
  return new ApiError(400, 'auth.social_failed', `${name} 로그인을 확인하지 못했어요. 다시 시도해 주세요.`);
}

async function getJson(f: typeof fetch, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await f(url, { ...init, signal: AbortSignal.timeout(10_000) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // 아래에서 실패로 처리
  }
  if (!res.ok || !body || typeof body !== 'object') throw new SocialRejected(`${url} ${res.status}`);
  return body as Record<string, unknown>;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

// 카카오 ------------------------------------------------------------------

async function kakaoAccessToken(f: typeof fetch, cfg: KakaoConfig, cred: SocialCredential): Promise<string> {
  if ('accessToken' in cred) {
    // 앱 SDK가 받은 토큰: 다른 카카오 앱에서 받은 토큰이 아닌지 앱 ID로 확인한다
    if (!cfg.appId) throw new ApiError(503, 'auth.provider_unavailable', '카카오 앱 로그인은 아직 준비 중이에요.');
    const info = await getJson(f, KAKAO_TOKEN_INFO, { headers: { Authorization: `Bearer ${cred.accessToken}` } });
    if (String(info.app_id) !== cfg.appId) throw new SocialRejected('kakao app_id mismatch');
    return cred.accessToken;
  }
  if (!cred.redirectUri) throw new ApiError(400, 'validation', 'redirectUri가 필요해요.');
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cfg.restApiKey,
    redirect_uri: cred.redirectUri,
    code: cred.code,
  });
  if (cfg.clientSecret) form.set('client_secret', cfg.clientSecret);
  const token = await getJson(f, KAKAO_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: form,
  });
  const at = str(token.access_token);
  if (!at) throw new SocialRejected('kakao no access_token');
  return at;
}

async function kakaoProfile(f: typeof fetch, accessToken: string): Promise<SocialProfile> {
  const me = await getJson(f, KAKAO_ME, { headers: { Authorization: `Bearer ${accessToken}` } });
  const id = me.id;
  if (typeof id !== 'number' && typeof id !== 'string') throw new SocialRejected('kakao no id');
  const account = obj(me.kakao_account);
  const profile = obj(account.profile);
  // 확인된 · 유효한 이메일만 저장한다
  const email = account.is_email_valid === true && account.is_email_verified === true ? str(account.email) : null;
  return {
    provider: 'kakao',
    providerUserId: String(id),
    email,
    nickname: str(profile.nickname) ?? str(obj(me.properties).nickname),
  };
}

// 네이버 ------------------------------------------------------------------

async function naverAccessToken(f: typeof fetch, cfg: NaverConfig, cred: SocialCredential): Promise<string> {
  // 네이버 사용자 번호는 앱마다 달라서, 다른 앱에서 받은 토큰으로는 우리 사용자의 번호가 나오지 않는다
  if ('accessToken' in cred) return cred.accessToken;
  if (!cred.state) throw new ApiError(400, 'validation', 'state가 필요해요.');
  const q = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code: cred.code,
    state: cred.state,
  });
  const token = await getJson(f, `${NAVER_TOKEN}?${q}`, { method: 'POST' });
  const at = str(token.access_token);
  if (!at) throw new SocialRejected(`naver ${String(token.error ?? 'no access_token')}`);
  return at;
}

async function naverProfile(f: typeof fetch, accessToken: string): Promise<SocialProfile> {
  const me = await getJson(f, NAVER_ME, { headers: { Authorization: `Bearer ${accessToken}` } });
  const r = obj(me.response);
  const id = str(r.id);
  if (me.resultcode !== '00' || !id) throw new SocialRejected('naver no id');
  return { provider: 'naver', providerUserId: id, email: str(r.email), nickname: str(r.nickname) ?? str(r.name) };
}

// ------------------------------------------------------------------------

/** 회사에 물어 사용자를 확인한다. 설정이 없는 회사면 503, 회사가 거절하면 400. */
export async function verifySocialLogin(
  deps: SocialLoginDeps | undefined,
  provider: SocialProvider,
  cred: SocialCredential,
): Promise<SocialProfile> {
  const f = deps?.fetch ?? fetch;
  try {
    if (provider === 'kakao') {
      if (!deps?.kakao) throw new ApiError(503, 'auth.provider_unavailable', '카카오 로그인은 아직 준비 중이에요.');
      return await kakaoProfile(f, await kakaoAccessToken(f, deps.kakao, cred));
    }
    if (!deps?.naver) throw new ApiError(503, 'auth.provider_unavailable', '네이버 로그인은 아직 준비 중이에요.');
    return await naverProfile(f, await naverAccessToken(f, deps.naver, cred));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // 회사 응답 내용(토큰 · 개인정보)은 남기지 않고 원인만 남긴다
    console.warn(`social login rejected: ${provider}: ${err instanceof Error ? err.message : 'unknown'}`);
    throw rejected(provider);
  }
}

/**
 * 탈퇴한 회원의 카카오 연결 끊기(어드민 키가 있을 때만). 끊으면 카카오가 동의 기록을 지워서, 같은 카카오로 다시 로그인하면
 * 동의 화면이 다시 나온다(= 새로 가입하는 것이 보인다). 실패해도 탈퇴는 이미 끝났으니 로그만 남긴다.
 * 네이버는 서버가 회원의 네이버 토큰을 갖고 있지 않아 끊을 수 없다 — 화면이 재동의(auth_type=reprompt)로 대신한다.
 * @returns 끊었으면 true
 */
export async function unlinkSocial(deps: SocialLoginDeps | undefined, firebaseUid: string): Promise<boolean> {
  const m = /^kakao:(.+)$/.exec(firebaseUid);
  const adminKey = deps?.kakao?.adminKey;
  if (!m?.[1] || !adminKey) return false;
  const f = deps?.fetch ?? fetch;
  try {
    await getJson(f, KAKAO_UNLINK, {
      method: 'POST',
      headers: { Authorization: `KakaoAK ${adminKey}`, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({ target_id_type: 'user_id', target_id: m[1] }),
    });
    return true;
  } catch (err) {
    console.warn(`kakao unlink failed: ${err instanceof Error ? err.message : 'unknown'}`);
    return false;
  }
}
