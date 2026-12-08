// 관리자 로그인 — Firebase 이메일 · 비밀번호. 관리자 역할은 서버 DB(user_roles)가 정한다.
import { isAdmin, logout, refreshMe, session, whenReady } from "../session.js";
import { signInWithEmail } from "../shared/api/auth.js";
import { busy, html } from "../shared/ui.js";

export async function loginPage(el, { query }) {
  await whenReady();
  const next = query.next || "/";
  if (session.user && isAdmin()) {
    location.hash = `#${next}`;
    return;
  }
  el.innerHTML = String(html`<form class="login" novalidate><h2>관리자 로그인</h2>
    <p class="cnt">관리자 역할이 있는 계정만 들어올 수 있어요.</p>
    ${session.user ? html`<div class="note" style="margin-top:12px">${session.user.email ?? "이 계정"}에는 관리자 권한이 없어요. <button type="button" class="b sm" id="out">다른 계정으로</button></div>` : ""}
    <label class="lab">이메일<input class="inp" type="email" name="email" autocomplete="username" required></label>
    <label class="lab">비밀번호<input class="inp" type="password" name="pw" autocomplete="current-password" required></label>
    <div class="err" id="err"></div>
    <button class="btn p" style="width:100%;margin-top:6px">로그인</button></form>`);
  el.querySelector("#out")?.addEventListener("click", logout);
  const form = el.querySelector("form");
  const err = el.querySelector("#err");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.textContent = "";
    busy(form.querySelector("button.p"), async () => {
      try {
        const cred = await signInWithEmail(form.email.value.trim(), form.pw.value);
        session.user = cred.user;
        await refreshMe();
      } catch (e2) {
        err.textContent = /invalid|wrong|not-found|credential/i.test(e2?.code ?? "") ? "이메일이나 비밀번호가 맞지 않아요." : (e2?.message ?? "로그인하지 못했어요.");
        return;
      }
      if (isAdmin()) location.hash = `#${next}`;
      else err.textContent = "이 계정에는 관리자 권한이 없어요.";
    });
  });
}
