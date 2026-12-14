// 카카오 · 네이버 로그인(웹). 원본은 apps/shared/js — 앱 폴더의 js/shared는 복사본이다.
// 흐름: 버튼 → 회사 로그인 화면(authorize) → /oauth/<회사>?code&state 로 돌아옴 → 서버 POST /auth/<회사>
//      → Firebase 커스텀 토큰 → signInWithCustomToken. 회사 키 · 시크릿은 서버에만 있다.

import { t } from "../i18n.js";
const AUTHORIZE = {
  kakao: "https://kauth.kakao.com/oauth/authorize",
  naver: "https://nid.naver.com/oauth2.0/authorize",
};
const STORE_KEY = "oauth.pending";

export const PROVIDERS = Object.keys(AUTHORIZE);

/** 돌아올 주소. 카카오 · 네이버 개발자 콘솔에 이 주소를 그대로 등록한다. */
export function redirectUriFor(provider, origin) {
  return `${origin}/oauth/${provider}`;
}

function randomState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * 회사 로그인 화면 주소를 만들고, 돌아왔을 때 확인할 state와 다음 화면을 저장한다.
 * @param {"kakao"|"naver"} provider
 * @param {string} clientId 서버 GET /auth/providers가 준 공개 값
 * @param {{ origin: string, next?: string, storage: Storage, reprompt?: boolean }} opts
 *   reprompt: 탈퇴 직후처럼 회사 쪽 로그인이 남아 있어도 계정 선택(카카오) · 동의(네이버) 화면을 다시 보여 준다.
 */
export function buildAuthorizeUrl(provider, clientId, { origin, next = "/", storage, reprompt = false }) {
  if (!AUTHORIZE[provider]) throw new Error(`알 수 없는 로그인: ${provider}`);
  const state = randomState();
  storage.setItem(STORE_KEY, JSON.stringify({ provider, state, next }));
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUriFor(provider, origin),
    state,
  });
  if (reprompt) {
    if (provider === "kakao") q.set("prompt", "select_account");
    else q.set("auth_type", "reprompt");
  }
  return `${AUTHORIZE[provider]}?${q}`;
}

/**
 * 지금 주소가 로그인에서 돌아온 주소면 서버에 보낼 값을 돌려준다. 아니면 null.
 * 저장해 둔 state와 다르면(다른 곳에서 만든 요청) 오류. 저장 값은 한 번 쓰고 지운다.
 * @returns {null | { provider: string, next: string, body?: object, error?: string }}
 */
export function readCallback({ origin, pathname, search, storage }) {
  const m = /^\/oauth\/(kakao|naver)\/?$/.exec(pathname);
  if (!m) return null;
  const provider = m[1];
  const params = new URLSearchParams(search);
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(STORE_KEY) ?? "null");
  } catch {
    saved = null;
  }
  storage.removeItem(STORE_KEY);
  const next = typeof saved?.next === "string" && /^\/(?![/\\])/.test(saved.next) ? saved.next : "/";

  if (params.get("error")) {
    // 사용자가 동의 화면에서 취소한 경우 등
    return { provider, next, error: t("login.oauth_cancelled") };
  }
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !saved || saved.provider !== provider || !state || saved.state !== state) {
    return { provider, next, error: t("login.oauth_invalid") };
  }
  const body = provider === "kakao" ? { code, redirectUri: redirectUriFor(provider, origin) } : { code, state };
  return { provider, next, body };
}
