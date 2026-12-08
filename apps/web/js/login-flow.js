// 카카오 · 네이버 로그인 흐름. 주소 계산 · state 확인은 shared/api/oauth.js, 여기는 화면 이동과 Firebase 로그인.
import { api } from "./api.js";
import { onAuthChange, signInWithCustomToken } from "./shared/api/auth.js";
import { buildAuthorizeUrl, readCallback } from "./shared/api/oauth.js";

const NAMES = { kakao: "카카오", naver: "네이버" };

/** 버튼을 누르면 회사 로그인 화면으로 보낸다. 서버에 키가 아직 없으면 '준비 중' 오류. */
export async function startSocialLogin(provider, next = "/") {
  const providers = await api.authProviders();
  const p = providers?.[provider];
  if (!p?.clientId) throw new Error(`${NAMES[provider] ?? provider} 로그인은 아직 준비 중이에요.`);
  location.assign(buildAuthorizeUrl(provider, p.clientId, { origin: location.origin, next, storage: sessionStorage }));
}

/** Firebase가 로그인한 사용자를 알려 줄 때까지(최대 5초) 기다린다 — 화면 권한 확인이 그 뒤에 돌게. */
function waitForUser() {
  return new Promise((resolve) => {
    let off = () => {};
    const timer = setTimeout(() => (off(), resolve()), 5000);
    onAuthChange((u) => {
      if (u) {
        clearTimeout(timer);
        off();
        resolve();
      }
    }).then((o) => (off = o));
  });
}

/**
 * /oauth/kakao · /oauth/naver 로 돌아왔으면 로그인을 마치고 해시 주소로 바꾼다. 라우터를 시작하기 전에 부른다.
 * @returns {Promise<string|null>} 보여 줄 오류 문구(없으면 null)
 */
export async function finishSocialLogin() {
  const cb = readCallback({ origin: location.origin, pathname: location.pathname, search: location.search, storage: sessionStorage });
  if (!cb) return null;
  let error = cb.error ?? null;
  if (!error) {
    try {
      const { customToken } = await api.socialLogin(cb.provider, cb.body);
      await signInWithCustomToken(customToken);
      await waitForUser();
    } catch (err) {
      error = err?.message ?? "로그인하지 못했어요.";
    }
  }
  // code가 주소창 · 방문 기록에 남지 않게 바꾼다
  const target = error ? `#/login?next=${encodeURIComponent(cb.next)}` : `#${cb.next}`;
  history.replaceState(null, "", `/${target}`);
  return error;
}
