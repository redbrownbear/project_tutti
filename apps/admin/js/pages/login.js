// 관리자 로그인 — 회사 Google 계정(@marketmile.net)만. 들어올 수 있는지는 서버(GET /admin/me)가
// 로그인 방법 · 도메인 · 관리자 역할(user_roles)을 보고 정한다.
import { isAdmin, logout, refreshMe, session, whenReady } from "../session.js";
import { signInWithGoogle } from "../shared/api/auth.js";
import { busy, html } from "../shared/ui.js";

const domain = window.APP_CONFIG?.adminGoogleDomain ?? "";

export async function loginPage(el, { query }) {
  await whenReady();
  const next = query.next || "/";
  if (session.user && isAdmin()) {
    location.hash = `#${next}`;
    return;
  }
  el.innerHTML = String(html`<div class="login"><h2>관리자 로그인</h2>
    <p class="cnt">회사 Google 계정${domain ? html`(@${domain})` : ""}으로만 들어올 수 있어요. 관리자 역할이 있어야 해요.</p>
    ${session.user ? html`<div class="note" style="margin-top:12px">${session.user.email ?? "이 계정"}으로는 들어올 수 없어요. <button type="button" class="b sm" id="out">다른 계정으로</button></div>` : ""}
    <div class="err" id="err"></div>
    <button type="button" class="btn p" id="google" style="width:100%;margin-top:6px">Google 계정으로 로그인</button></div>`);
  el.querySelector("#out")?.addEventListener("click", logout);
  const err = el.querySelector("#err");
  const btn = el.querySelector("#google");
  btn.addEventListener("click", () => {
    err.textContent = "";
    busy(btn, async () => {
      try {
        const cred = await signInWithGoogle({ hd: domain || undefined });
        session.user = cred.user;
        await refreshMe();
      } catch (e2) {
        if (/popup-closed|cancelled-popup/i.test(e2?.code ?? "")) return;
        err.textContent = e2?.message ?? "로그인하지 못했어요.";
        return;
      }
      if (isAdmin()) location.hash = `#${next}`;
      else loginPage(el, { query });
    });
  });
}
