// 카카오 · 네이버 로그인 흐름. 주소 계산 · state 확인은 shared/api/oauth.js, 여기는 화면 이동과 Firebase 로그인.
import { api } from "./api.js";
import { onAuthChange, signInWithCustomToken } from "./shared/api/auth.js";
import { buildAuthorizeUrl, readCallback } from "./shared/api/oauth.js";
import { refreshMe, safeNext, session } from "./session.js";
import { confirmDialog, toast } from "./shared/ui.js";

const NAMES = { kakao: "카카오", naver: "네이버", google: "구글" };
// 탈퇴한 뒤 처음 로그인할 때 회사 쪽 계정 선택 · 동의를 다시 묻게 하는 표시(로그인에 성공하면 지운다)
const REPROMPT_KEY = "oauth.reprompt";

/** 탈퇴 직후 부른다. 같은 카카오 · 네이버로 바로 다시 들어가지 않고 계정을 고를 수 있게 한다. */
export function markReprompt() {
  try {
    localStorage.setItem(REPROMPT_KEY, "1");
  } catch {
    // 저장소를 못 쓰면 표시 없이 진행
  }
}

function needReprompt() {
  try {
    return localStorage.getItem(REPROMPT_KEY) === "1";
  } catch {
    return false;
  }
}

/** 버튼을 누르면 회사 로그인 화면으로 보낸다. 서버에 키가 아직 없으면 '준비 중' 오류. */
export async function startSocialLogin(provider, next = "/") {
  const providers = await api.authProviders();
  const p = providers?.[provider];
  if (!p?.clientId) throw new Error(`${NAMES[provider] ?? provider} 로그인은 아직 준비 중이에요.`);
  location.assign(buildAuthorizeUrl(provider, p.clientId, { origin: location.origin, next: safeNext(next), storage: sessionStorage, reprompt: needReprompt() }));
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
 * @returns {Promise<{ error: string|null, joined: { provider: string, rejoin: boolean }|null }>} 오류 문구 · 새로 가입했는지
 */
export async function finishSocialLogin() {
  const cb = readCallback({ origin: location.origin, pathname: location.pathname, search: location.search, storage: sessionStorage });
  if (!cb) return { error: null, joined: null, loggedIn: false };
  let error = cb.error ?? null;
  let joined = null;
  if (!error) {
    try {
      const rejoin = needReprompt();
      const { customToken, isNew } = await api.socialLogin(cb.provider, cb.body);
      await signInWithCustomToken(customToken);
      await waitForUser();
      if (isNew) joined = { provider: cb.provider, rejoin };
      try {
        localStorage.removeItem(REPROMPT_KEY);
      } catch {
        // 무시
      }
    } catch (err) {
      error = err?.message ?? "로그인하지 못했어요.";
    }
  }
  // code가 주소창 · 방문 기록에 남지 않게 바꾼다
  const safe = safeNext(cb.next);
  const target = error ? `/login?next=${encodeURIComponent(safe)}` : safe;
  history.replaceState(null, "", target);
  return { error, joined, loggedIn: !error };
}

/**
 * 이번 로그인으로 새로 가입했으면 알려 주고 고르게 한다 — 시작하기 / 가입 취소.
 * 탈퇴한 뒤 같은 카카오 · 네이버로 다시 들어온 경우 예전 계정과 다른 새 계정이라는 것을 분명히 적는다.
 * @param {{ provider: string, rejoin: boolean }} joined
 * @param {{ withdraw: () => Promise<unknown>, logout: () => Promise<unknown> }} actions
 */
export async function showJoinNotice(joined, { withdraw, logout, toast }) {
  const name = NAMES[joined.provider] ?? joined.provider;
  const body = joined.rejoin
    ? `${name} 계정으로 <b>새 회원</b> 가입이 됐어요.<br><br>탈퇴한 예전 계정과는 다른 계정이라, 예전 주문 · 코멘트 · 리뷰 · 찜은 이어지지 않아요. 예전 주문 · 결제 기록은 법에 따라 따로 보관돼요(5년).<br><br>가입을 원하지 않으면 ‘가입 취소’를 눌러 주세요.`
    : `${name} 계정으로 가입했어요. 환영해요!<br><br>가입을 원하지 않으면 ‘가입 취소’를 눌러 주세요.`;
  const go = await confirmDialog({ title: joined.rejoin ? "새 회원으로 가입했어요" : "가입을 마쳤어요", body, ok: "시작하기", cancel: "가입 취소" });
  if (go) {
    await askAge(toast);
    return;
  }
  const sure = await confirmDialog({
    title: "가입을 취소할까요?",
    body: "방금 만든 계정을 바로 지우고 로그아웃해요.",
    ok: "가입 취소",
    cancel: "계속 이용하기",
    danger: true,
  });
  if (!sure) return;
  await withdraw();
  markReprompt();
  toast("가입을 취소했어요");
  await logout();
}

/**
 * 가입 정보(웹 v4 #22): 태어난 해를 묻고, 만 14세 미만일 수 있으면 법정대리인(보호자) 동의 체크를 받는다.
 * 서버가 나이 · 동의를 다시 확인하고 동의 시각을 남긴다.
 */
export async function askAge(toast) {
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
  const v = await confirmDialog({
    title: "가입 정보",
    body: "태어난 해를 알려 주세요. 만 14세 미만은 법정대리인(보호자) 동의가 필요해요.",
    fields: [
      { key: "year", label: "태어난 해", type: "number", required: true, placeholder: `예: ${year - 20}` },
      { key: "guardian", label: "법정대리인 동의", type: "checkbox", text: "만 14세 미만이면 법정대리인(보호자)이 가입에 동의했어요" },
    ],
    ok: "확인",
    cancel: "나중에",
    // 창 안에서 확인 · 저장해서, 틀려도 적은 값이 남는다
    validate: async (x) => {
      if (!Number.isInteger(x.year) || x.year < 1900 || x.year > year) return "태어난 해를 확인해 주세요.";
      const minor = year - x.year <= 14;
      if (minor && !x.guardian) return "만 14세 미만은 법정대리인 동의에 체크해 주세요.";
      await api.confirmAge(x.year, minor);
      return null;
    },
  });
  if (v) toast("가입 정보를 저장했어요");
}

/** 신청 전에 가입 정보(태어난 해 · 미성년 동의)를 아직 안 받았으면 다시 묻는다. 받았으면 true */
export async function ensureAge() {
  if (!session.me || session.me.ageConfirmedAt) return true;
  await askAge(toast);
  await refreshMe();
  if (session.me?.ageConfirmedAt) return true;
  toast("신청하려면 가입 정보(태어난 해)를 먼저 알려 주세요");
  return false;
}
