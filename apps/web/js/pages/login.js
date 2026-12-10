// 로그인 — 카카오 · 네이버 간편로그인만(시안). 서버가 각 회사 토큰을 확인하고 Firebase 커스텀 토큰을 내준다.
import { startSocialLogin } from "../login-flow.js";
import { landingAfterLogin, logout, onSession, session, whenReady } from "../session.js";
import { signInWithEmail } from "../shared/api/auth.js";
import { busy, html } from "../shared/ui.js";
import { go } from "../router.js";

export async function loginPage(el, ctx) {
  const next = ctx.query.next || "/";
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Link</b></div>
    <div class="fm"><div><div class="eyebrow">Sign in</div><h1>Lesson Link에 오신 것을<br>환영해요</h1>
      <button type="button" class="lg-kk" data-p="kakao" aria-label="카카오 로그인">카카오 로그인</button>
      <button type="button" class="lg-nv" data-p="naver" aria-label="네이버 로그인">네이버 로그인</button>
      <p class="note" style="margin-top:20px">처음이면 가입, 이미 회원이면 로그인돼요. 따로 만들 아이디나 비밀번호는 없어요.</p>
      <p style="margin-top:22px"><a class="lnk" href="/">먼저 둘러볼게요</a></p></div></div></div>`);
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
  const next = ctx.query.next || "/";
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Link</b></div>
    <div class="fm"><div><div class="eyebrow">Test sign in</div><h1>테스트 계정 로그인</h1>
      <form class="test-login" autocomplete="on">
        <label class="lab">아이디(이메일)</label><input class="inp" name="email" type="email" required autocomplete="username">
        <label class="lab" style="margin-top:12px">비밀번호</label><input class="inp" name="password" type="password" required autocomplete="current-password">
        <button type="submit" class="b dk w" style="margin-top:18px">로그인</button>
      </form>
      <p class="note" style="margin-top:20px">심사 · 테스트용으로 발급된 계정만 들어갈 수 있어요.</p>
      <p style="margin-top:22px"><a class="lnk" href="/login">카카오 · 네이버로 로그인</a></p></div></div></div>`);
  await whenReady();
  if (session.user) {
    // 이미 로그인돼 있으면 바로 넘기지 않고, 로그아웃하고 테스트 계정으로 다시 들어갈 수 있게 한다
    const who = session.me?.displayName || session.me?.email || session.user.email || "다른 계정";
    el.querySelector(".test-login").outerHTML = String(html`<p>지금 <b>${who}</b>(으)로 로그인돼 있어요.</p>
      <button type="button" class="b dk w" style="margin-top:18px" data-out>로그아웃하고 테스트 계정으로 로그인</button>
      <a class="b w" style="margin-top:10px" href="${next}">이 계정으로 계속</a>`);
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
      try {
        await signInWithEmail(String(fd.get("email")).trim(), String(fd.get("password")));
      } catch {
        throw new Error("아이디 또는 비밀번호가 맞지 않아요.");
      }
      await new Promise((resolve) => {
        if (session.user) return resolve();
        const off = onSession((s) => s.user && (off(), resolve()));
      });
      go(landingAfterLogin(next));
    }).then(() => {});
  });
}
