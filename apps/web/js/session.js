// 로그인 상태와 내 정보. 화면은 여기서 받은 값만 쓰고, 사용자 id를 서버에 보내 무엇을 정하지 않는다.
import { api } from "./api.js";
import { disablePush } from "./push.js";
import { onAuthChange, signOut } from "./shared/api/auth.js";
import { go } from "./router.js";

const listeners = new Set();
export const session = {
  ready: false,
  user: null, // Firebase 사용자(로그인 안 했으면 null)
  me: null, // GET /auth/me
  expert: null, // GET /experts/profile — 없으면 null
  setup: null, // 승인된 선생님의 시작 준비 { hasProduct, hasAccount, hasNote } (웹 v15 ⑤⑦)
  meError: null, // GET /auth/me 실패 코드(개발 환경에서 허가 안 된 계정이면 'auth.dev_only', 관리자 계정이면 'auth.admin_account')
};

let readyResolve;
const readyPromise = new Promise((r) => (readyResolve = r));

export function whenReady() {
  return readyPromise;
}

export function onSession(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit() {
  for (const cb of listeners) cb(session);
}

/** 내 정보와 선생님 프로필을 다시 받는다(선생님 승인 · 프로필 수정 뒤). */
export async function refreshMe() {
  if (!session.user) {
    session.me = null;
    session.expert = null;
    session.setup = null;
    session.meError = null;
  } else {
    // 둘은 서로 기다릴 필요가 없어 한 번에 보낸다(첫 화면이 왕복 한 번만큼 빨라진다)
    session.meError = null;
    let ex;
    [session.me, ex] = await Promise.all([
      api.me().catch((err) => {
        session.meError = err?.code ?? "unknown";
        return null;
      }),
      api.myExpertProfile().catch(() => null),
    ]);
    session.expert = ex?.profile ?? null;
    session.setup = ex?.setup ?? null;
  }
  emit();
  // 관리자 계정은 이 사이트에서 쓰지 못한다(서버가 auth.admin_account로 거절). 로그아웃시키고 로그인 화면에서 알린다
  if (session.user && session.meError === ADMIN_ONLY) await logout("/login?adminonly=1");
}

export const ADMIN_ONLY = "auth.admin_account";

export function isTeacher() {
  return session.expert?.status === "approved";
}

/**
 * 선생님 메뉴가 잠겨 있는지(웹 v15): 심사 중이거나, 승인됐지만 악보 코멘트 상품 · 정산 계좌를 아직 안 만들었으면 잠근다.
 * 잠긴 동안 선생님 화면 주소로 들어와도 가입(/join) 화면 — 제출 완료 또는 시작 준비 — 이 보인다.
 */
export function teacherLocked() {
  const st = session.expert?.status;
  if (st === "pending") return true;
  if (st !== "approved" || !session.setup) return false;
  // 정산 계좌 등록 창구가 아직 없는 환경이면 계좌 없이도 연다
  return !(session.setup.hasProduct && (session.setup.hasAccount || session.setup.accountAvailable === false));
}

/**
 * 로그인한 뒤 갈 곳(사용자 요청 2026-12-10: 선생님이면 선생님 화면부터).
 * 따로 가려던 곳(next)이 있으면 그대로, 첫 화면('/')으로 가는 길이면 승인된 선생님은 '/pro'로.
 */
export function landingAfterLogin(next = "/") {
  next = safeNext(next);
  // 심사 중 · 시작 준비 중이면 로그인할 때마다 그 화면부터(웹 v15)
  if (next === "/" && teacherLocked()) return "/join";
  return next === "/" && isTeacher() ? "/pro" : next;
}

/**
 * 로그인 뒤 갈 곳은 이 사이트 안 경로만 받는다(QA H-1: javascript: · 외부 주소 · //host 차단).
 * '/'로 시작하고 '//' · '/\'로 시작하지 않으며, 같은 출처로 풀리는 경로만. 아니면 '/'.
 */
export function safeNext(next) {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\\]/.test(next)) return "/";
  try {
    const u = new URL(next, location.origin);
    if (u.origin !== location.origin) return "/";
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}

/** 방금 로그인한 사용자의 내 정보 · 선생님 프로필을 받을 때까지(최대 5초) 기다린다 */
export function whenUserLoaded() {
  if (session.user && session.me) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => (off(), resolve()), 5000);
    const off = onSession((s) => {
      if (s.user) {
        clearTimeout(timer);
        off();
        resolve();
      }
    });
  });
}

export async function logout(to = "/") {
  await disablePush();
  await signOut();
  session.user = null;
  await refreshMe();
  go(typeof to === "string" ? to : "/");
}

onAuthChange(async (user) => {
  session.user = user ?? null;
  await refreshMe();
  // 이미 알림을 허용한 브라우저면 토큰을 새로 등록해 둔다(토큰은 가끔 바뀐다). 권한은 여기서 묻지 않는다
  // 브라우저 푸시 등록은 알림 기능을 잠시 뺀 동안 하지 않는다(사용자 요청 2026-12-08)
  if (!session.ready) {
    session.ready = true;
    readyResolve();
  }
});

// 선생님 신청을 한 적이 있으면 다른 탭 · 앱에 다녀올 때 상태를 새로 받는다(승인 · 해제 뒤 머리줄 · 메뉴가 옛 상태에 멈춰 있지 않게)
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && session.user && session.expert) refreshMe().catch(() => {});
});
