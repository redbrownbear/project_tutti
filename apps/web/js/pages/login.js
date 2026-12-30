// 로그인 — 카카오 · 네이버(서버가 회사 토큰 확인 → Firebase 커스텀 토큰) · 구글(Firebase가 바로 처리).
// 웹 v15(2026-12-19): 제목 + 시작하기 버튼만 둔다. 구글은 그때 뺐다가 2026-12-22 사용자 요청으로 다시 넣었다.
import { api } from "../api.js";
import { showJoinNotice, startSocialLogin } from "../login-flow.js";
import { ADMIN_ONLY, landingAfterLogin, logout, onSession, refreshMe, safeNext, session, whenReady, whenUserLoaded } from "../session.js";
import { prepareGoogleSignIn, signInWithEmail, signInWithGoogle } from "../shared/api/auth.js";
import { busy, esc, html, raw, toast } from "../shared/ui.js";
import { t } from "../shared/i18n.js";
import { go } from "../router.js";

export async function loginPage(el, ctx) {
  const next = safeNext(ctx.query.next || "/");
  const devSite = window.APP_CONFIG?.requireLogin === true;
  // 개발 사이트는 테스트 로그인(이메일 · 비밀번호)만(2026-12-14 사용자)
  if (devSite) {
    await testLoginPage(el, ctx);
    if (ctx.query.devonly) toast(t("login.dev_only"));
    if (ctx.query.adminonly) toast(t("login.admin_only"));
    return;
  }
  if (ctx.query.adminonly) toast(t("login.admin_only"));
  // 「선생님으로 시작하기」로 왔으면 제목과 안내가 다르다(시안 v17)
  const teacher = /^\/join(\/|\?|$)/.test(next);
  el.innerHTML = String(html`<div class="login v16"><div class="art" aria-hidden="true"><img src="/img/logo.png" alt=""></div>
    <div class="fm"><div>${teacher ? html`<h1 class="tj">${t("v17e.t_start_1")}<br>${t("v17e.t_start_2")}</h1><p class="tjp">${t("v17e.t_start_sub")}</p>` : html`<h1>${t("v16.welcome_1")}<br>${t("login.welcome_2")}</h1>`}
      <button type="button" class="lg-kk" data-p="kakao"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#191919" d="M12 4C7 4 3 7.1 3 11c0 2.5 1.7 4.7 4.2 5.9L6.3 20.3c-.1.3.3.6.6.4l4-2.7c.4 0 .7.1 1.1.1 5 0 9-3.1 9-7s-4-7-9-7z"/></svg>${t("v15.kakao_start")}</button>
      <button type="button" class="lg-nv" data-p="naver"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M15.2 12.700L8.6 4H4v16h4.800v-8.700L15.400 20H20V4h-4.800z"/></svg>${t("v15.naver_start")}</button>
      <button type="button" class="lg-gg" data-g aria-label="${t("login.google")}"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>${t("login.google")}</span></button>
      ${teacher ? html`<p class="tjb"><a class="lnk m" href="/login">${t("v17e.s_start")}</a></p>` : ""}</div></div></div>`);
  await whenReady();
  if (session.user) {
    if (!session.me && !session.meError) await whenUserLoaded(); // 선생님이면 갈 곳이 달라 내 정보를 기다린다
    go(landingAfterLogin(next));
    return;
  }
  // Safari는 클릭과 팝업 사이에 기다림이 끼면 막으므로 SDK를 미리 받아 둔다
  prepareGoogleSignIn().catch(() => {});
  el.addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]");
    if (g) return void busy(g, () => googleLogin(next));
    const b = e.target.closest("[data-p]");
    if (!b) return;
    // 회사 로그인 화면으로 갔다가 /oauth/<회사>로 돌아온다(main.js가 finishSocialLogin으로 마무리)
    busy(b, () => startSocialLogin(b.dataset.p, next)).then(() => {});
  });
}

async function googleLogin(next) {
  let uid;
  try {
    uid = (await signInWithGoogle())?.user?.uid;
  } catch (err) {
    if (/popup-closed|cancelled-popup/.test(err?.code ?? "")) return;
    throw new Error(t(/popup-blocked/.test(err?.code ?? "") ? "login.popup_blocked" : "login.google_failed"));
  }
  await sessionOf(uid);
  // 관리자 계정이면 session.js가 로그아웃시키고 안내한다
  if (session.meError === ADMIN_ONLY) return;
  if (!session.me) throw new Error(t("login.google_failed"));
  await refreshMe();
  const isNew = session.me?.joinedJustNow && !session.me?.ageConfirmedAt;
  go(landingAfterLogin(next));
  if (isNew) await showJoinNotice({ provider: "google", rejoin: false });
}

/** 방금 들어온 계정(uid)의 정보까지 받을 때까지 기다린다. 앞 계정이 남아 있을 수 있어 uid로 확인하고, 서버가 거절해도(meError) 끝난다 */
function sessionOf(uid) {
  const done = (s) => s.user && (!uid || s.user.uid === uid) && (s.me || s.meError);
  return new Promise((resolve) => {
    if (done(session)) return resolve();
    const off = onSession((s) => done(s) && (off(), resolve()));
  });
}

/**
 * 숨은 테스트 로그인(/login/test) — PG 심사 등에 줄 이메일 · 비밀번호 계정용. 어디에도 링크하지 않는다.
 * 서버는 허용 목록(TEST_LOGIN_EMAILS)에 있는 이메일만 받는다.
 */
export async function testLoginPage(el, ctx) {
  const next = safeNext(ctx.query.next || "/");
  const devSite = window.APP_CONFIG?.requireLogin === true;
  el.innerHTML = String(html`<div class="login v16"><div class="art" aria-hidden="true"><img src="/img/logo.png" alt=""></div>
    <div class="fm"><div><div class="eyebrow">Test sign in</div><h1>${t("login.test_title")}</h1>
      <form class="test-login" autocomplete="on">
        <label class="lab">${t("login.test_id")}</label><input class="inp" name="email" type="text" inputmode="email" autocapitalize="none" required autocomplete="username">
        <label class="lab" style="margin-top:12px">${t("login.test_pw")}</label><input class="inp" name="password" type="password" required autocomplete="current-password">
        <button type="submit" class="b dk w" style="margin-top:18px">${t("header.login")}</button>
      </form>
      ${devSite
        ? html`<p class="note" style="margin-top:20px"><b>${t("login.dev_notice")}</b></p>`
        : html`<p class="note" style="margin-top:20px">${t("login.test_only")}</p>
      <p style="margin-top:22px"><a class="lnk" href="/login">${t("login.back_social")}</a></p>`}</div></div></div>`);
  await whenReady();
  if (session.user) {
    // 이미 로그인돼 있으면 바로 넘기지 않고, 로그아웃하고 테스트 계정으로 다시 들어갈 수 있게 한다
    const who = session.me?.displayName || session.me?.email || session.user.email || t("login.other_account");
    el.querySelector(".test-login").outerHTML = String(html`<p>${raw(t("login.signed_in_as", { who: esc(who) }))}</p>
      <button type="button" class="b dk w" style="margin-top:18px" data-out>${t("login.logout_test")}</button>
      <a class="b w" style="margin-top:10px" href="${landingAfterLogin(next)}">${t("login.continue_this")}</a>`);
    el.querySelector("[data-out]").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        await logout();
        go(`/login/test?next=${encodeURIComponent(next)}`);
      }),
    );
    return;
  }
  const form = el.querySelector("form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    busy(form.querySelector("button"), async () => {
      let uid;
      try {
        uid = (await signInWithEmail(testEmail(fd.get("email")), String(fd.get("password"))))?.user?.uid;
      } catch {
        throw new Error(t("login.wrong_pw"));
      }
      await sessionOf(uid);
      if (session.meError === ADMIN_ONLY) return;
      go(landingAfterLogin(next));
    }).then(() => {});
  });
}

/** 테스트 계정은 아이디만 써도 된다(marketmile001 → marketmile001@lesson-link.co) */
export function testEmail(v) {
  const id = String(v ?? "").trim();
  return id.includes("@") ? id : `${id}@lesson-link.co`;
}
