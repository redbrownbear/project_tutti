// 로그인 — 카카오 · 네이버 간편로그인만(시안). 서버가 각 회사 토큰을 확인하고 Firebase 커스텀 토큰을 내준다.
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, html } from "../shared/ui.js";

export async function loginPage(el, ctx) {
  const next = ctx.query.next || "/";
  el.innerHTML = String(html`<div class="login"><div class="art" aria-hidden="true"><b>Lesson Note</b></div>
    <div class="fm"><div><div class="eyebrow">Sign in</div><h1>Lesson Note에 오신 것을<br>환영해요</h1>
      <button type="button" class="lg-kk" data-p="kakao">카카오톡으로 시작하기</button>
      <button type="button" class="lg-nv" data-p="naver">네이버로 시작하기</button>
      <p class="note" style="margin-top:20px">처음이면 가입, 이미 회원이면 로그인돼요. 따로 만들 아이디나 비밀번호는 없어요.</p>
      <p style="margin-top:22px"><a class="lnk" href="#/">먼저 둘러볼게요</a></p></div></div></div>`);
  await whenReady();
  if (session.user) {
    location.hash = `#${next}`;
    return;
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    // 카카오 · 네이버 SDK로 받은 토큰을 서버에 보내 커스텀 토큰을 받는 부분 — 서버 API가 생기면 연결한다
    busy(b, async () => {
      if (b.dataset.p === "kakao") await api.loginKakao();
      else await api.loginNaver();
    }).then(() => {});
  });
}
