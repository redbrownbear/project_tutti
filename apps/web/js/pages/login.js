// 로그인 — 카카오 · 네이버(서버가 회사 토큰 확인 → Firebase 커스텀 토큰) · 구글(Firebase가 바로 처리, 웹 v4 #22).
import { api } from "../api.js";
import { showJoinNotice, startSocialLogin } from "../login-flow.js";
import { landingAfterLogin, logout, onSession, refreshMe, safeNext, session, whenReady } from "../session.js";
import { prepareGoogleSignIn, signInWithEmail, signInWithGoogle } from "../shared/api/auth.js";
import { busy, html, toast } from "../shared/ui.js";
import { go } from "../router.js";

export async function loginPage(el, ctx) {
  const next = safeNext(ctx.query.next || "/");
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Link</b></div>
    <div class="fm"><div><div class="eyebrow">Sign in</div><h1>Lesson Link에 오신 것을<br>환영해요</h1>
      <button type="button" class="lg-kk" data-p="kakao" aria-label="카카오 로그인">카카오 로그인</button>
      <button type="button" class="lg-nv" data-p="naver" aria-label="네이버 로그인">네이버 로그인</button>
      <button type="button" class="lg-gg" data-g aria-label="Google 계정으로 로그인"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Google 계정으로 로그인</span></button>
      <p class="note" style="margin-top:20px">학생 · 선생님 같은 입구예요. 처음이면 가입으로, 이미 가입했다면 바로 홈으로 가요. 따로 만들 아이디나 비밀번호는 없어요.</p>
      <p class="note" style="margin-top:6px">만 14세 미만은 보호자 동의가 필요해요.</p>
      <p style="margin-top:22px"><a class="lnk" href="/">먼저 둘러볼게요</a></p></div></div></div>`);
  await whenReady();
  if (session.user) {
    go(landingAfterLogin(next));
    return;
  }
  // Safari는 클릭과 팝업 사이에 기다림이 끼면 막으므로 SDK를 미리 받아 둔다
  prepareGoogleSignIn().catch(() => {});
  el.addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]");
    if (g) {
      busy(g, async () => {
        try {
          await signInWithGoogle();
        } catch (err) {
          if (err?.code === "auth/popup-closed-by-user" || err?.code === "auth/cancelled-popup-request") return;
          throw new Error("구글로 로그인하지 못했어요. 잠시 후 다시 해 주세요.");
        }
        await new Promise((resolve) => {
          if (session.user && session.me) return resolve();
          const off = onSession((s) => s.user && s.me && (off(), resolve()));
        });
        await refreshMe();
        const isNew = session.me?.joinedJustNow && !session.me?.ageConfirmedAt;
        go(landingAfterLogin(next));
        if (isNew) showJoinNotice({ provider: "google", rejoin: false }, { withdraw: () => api.withdraw("가입 직후 취소"), logout, toast }).catch((err) => toast(err?.message ?? "처리하지 못했어요"));
      }).then(() => {});
      return;
    }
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
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Link</b></div>
    <div class="fm"><div><div class="eyebrow">Test sign in</div><h1>테스트 계정 로그인</h1>
      <form class="test-login" autocomplete="on">
        <label class="lab">아이디(이메일)</label><input class="inp" name="email" type="email" required autocomplete="username">
        <label class="lab" style="margin-top:12px">비밀번호</label><input class="inp" name="password" type="password" required autocomplete="current-password">
        <button type="submit" class="b dk w" style="margin-top:18px">로그인</button>
      </form>
      <p class="note" style="margin-top:20px">심사 · 테스트용으로 발급된 계정만 들어갈 수 있어요.</p>
      <p style="margin-top:22px"><a class="lnk" href="/login">카카오 · 네이버 · 구글로 로그인</a></p></div></div></div>`);
  await whenReady();
  if (session.user) {
    // 이미 로그인돼 있으면 바로 넘기지 않고, 로그아웃하고 테스트 계정으로 다시 들어갈 수 있게 한다
    const who = session.me?.displayName || session.me?.email || session.user.email || "다른 계정";
    el.querySelector(".test-login").outerHTML = String(html`<p>지금 <b>${who}</b>(으)로 로그인돼 있어요.</p>
      <button type="button" class="b dk w" style="margin-top:18px" data-out>로그아웃하고 테스트 계정으로 로그인</button>
      <a class="b w" style="margin-top:10px" href="${landingAfterLogin(next)}">이 계정으로 계속</a>`);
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
      // 방금 들어온 계정의 정보 · 선생님 프로필까지 받은 뒤에 갈 곳을 정한다(앞 계정이 남아 있을 수 있어 이메일로 확인)
      const email = String(fd.get("email")).trim().toLowerCase();
      await new Promise((resolve) => {
        if (session.user?.email?.toLowerCase() === email && session.me) return resolve();
        const off = onSession((s) => s.user?.email?.toLowerCase() === email && s.me && (off(), resolve()));
      });
      go(landingAfterLogin(next));
    }).then(() => {});
  });
}
