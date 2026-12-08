// 관리자 로그인 — 회사 Google 계정(@marketmile.net)만. 들어올 수 있는지는 서버(GET /admin/me)가
// 로그인 방법 · 도메인 · 관리자 역할(user_roles)을 보고 정한다.
// 버튼을 누를 때마다 Google 계정 선택 창을 띄우고, 들어올 수 없는 계정이면 바로 로그아웃해 둔다.
import { isAdmin, refreshMe, session, whenReady } from "../session.js";
import { prepareGoogleSignIn, signInWithGoogle, signOut } from "../shared/api/auth.js";
import { busy, html } from "../shared/ui.js";

const domain = window.APP_CONFIG?.adminGoogleDomain ?? "";

function reason(code, email) {
  const who = email ?? "이 계정";
  if (code === "auth.admin_account_required") return `${who}은 회사 Google 계정이 아니에요. ${domain ? `@${domain} ` : ""}계정을 골라 주세요.`;
  if (code === "auth.forbidden") return `${who}에는 관리자 역할이 없어요.`;
  return `${who}으로는 들어올 수 없어요.`;
}

export async function loginPage(el, { query }) {
  await whenReady();
  const next = query.next || "/";
  if (session.user && isAdmin()) {
    location.hash = `#${next}`;
    return;
  }
  // 웹에서 로그인해 둔 다른 계정(카카오 · 네이버 · 개인 Google)이 남아 있으면 정리해 둔다
  let notice = "";
  if (session.user) {
    notice = reason(session.meError, session.user.email);
    await signOut();
    session.user = null;
    session.me = null;
  }
  render(el, next, notice);
  // Safari 팝업 차단을 피하려고 SDK를 미리 받아 둔다(버튼을 누르면 기다림 없이 바로 창을 연다)
  prepareGoogleSignIn().catch(() => {});
}

function render(el, next, notice) {
  el.innerHTML = String(html`<div class="login"><h2>관리자 로그인</h2>
    <p class="cnt">회사 Google 계정${domain ? html`(@${domain})` : ""}으로만 들어올 수 있어요. 누르면 계정 선택 창이 열려요.</p>
    <div class="err" id="err">${notice}</div>
    <button type="button" class="btn p" id="google" style="width:100%;margin-top:6px">Google 계정으로 로그인</button></div>`);
  const err = el.querySelector("#err");
  const btn = el.querySelector("#google");
  btn.addEventListener("click", () => {
    err.textContent = "";
    busy(btn, async () => {
      let cred;
      try {
        cred = await signInWithGoogle();
      } catch (e2) {
        if (/popup-closed|cancelled-popup/i.test(e2?.code ?? "")) return;
        const code = e2?.code ?? "";
        err.textContent = /popup-blocked/i.test(code)
          ? "팝업이 막혔어요. 주소창 옆에서 팝업을 허용해 주세요."
          : /operation-not-allowed/i.test(code)
            ? "Firebase에서 Google 로그인이 꺼져 있어요. Authentication › 로그인 방법에서 Google을 켜 주세요."
            : /unauthorized-domain/i.test(code)
              ? "이 주소가 Firebase 승인된 도메인에 없어요. Authentication › 설정 › 승인된 도메인에 추가해 주세요."
              : (e2?.message ?? "로그인하지 못했어요.");
        return;
      }
      session.user = cred.user;
      await refreshMe();
      if (isAdmin()) {
        location.hash = `#${next}`;
        return;
      }
      const msg = reason(session.meError, cred.user.email);
      await signOut();
      session.user = null;
      session.me = null;
      render(el, next, msg);
    });
  });
}
