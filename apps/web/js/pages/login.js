// 로그인 — 카카오 · 네이버(서버가 회사 토큰 확인 → Firebase 커스텀 토큰).
// 웹 v15(2026-12-19): 제목 + 카카오톡 · 네이버로 시작하기만 둔다(구글 · 안내 문구 · 둘러보기 링크는 뺐다).
import { startSocialLogin } from "../login-flow.js";
import { landingAfterLogin, logout, onSession, safeNext, session, whenReady } from "../session.js";
import { signInWithEmail } from "../shared/api/auth.js";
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
    return;
  }
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Link</b></div>
    <div class="fm"><div><h1>${t("login.welcome_1")}<br>${t("login.welcome_2")}</h1>
      <button type="button" class="lg-kk" data-p="kakao" aria-label="${t("v15.kakao_start")}">${t("v15.kakao_start")}</button>
      <button type="button" class="lg-nv" data-p="naver" aria-label="${t("v15.naver_start")}">${t("v15.naver_start")}</button>
      </div></div></div>`);
  await whenReady();
  if (session.user) {
    go(landingAfterLogin(next));
    return;
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    // 회사 로그인 화면으로 갔다가 /oauth/<회사>로 돌아온다(main.js가 finishSocialLogin으로 마무리)
    busy(b, () => startSocialLogin(b.dataset.p, next)).then(() => {});
  });
}

/**
 * 숨은 테스트 로그인(/login/test) — PG 심사 등에 줄 이메일 · 비밀번호 계정용. 어디에도 링크하지 않는다.
 * 서버는 허용 목록(TEST_LOGIN_EMAILS)에 있는 이메일만 받는다.
 */
export async function testLoginPage(el, ctx) {
  const next = safeNext(ctx.query.next || "/");
  const devSite = window.APP_CONFIG?.requireLogin === true;
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Link</b></div>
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
      // 방금 들어온 계정의 정보 · 선생님 프로필까지 받은 뒤에 갈 곳을 정한다(앞 계정이 남아 있을 수 있어 uid로 확인).
      // 서버가 거절하면(개발 사이트 허가 목록 밖 등) 내 정보 대신 오류가 오므로 그때도 넘어간다
      const done = (s) => s.user && (!uid || s.user.uid === uid) && (s.me || s.meError);
      await new Promise((resolve) => {
        if (done(session)) return resolve();
        const off = onSession((s) => done(s) && (off(), resolve()));
      });
      go(landingAfterLogin(next));
    }).then(() => {});
  });
}

/** 테스트 계정은 아이디만 써도 된다(marketmile001 → marketmile001@lesson-link.co) */
export function testEmail(v) {
  const id = String(v ?? "").trim();
  return id.includes("@") ? id : `${id}@lesson-link.co`;
}
