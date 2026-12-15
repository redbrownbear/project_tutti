import { finishSocialLogin, showJoinNotice } from "./login-flow.js";
import { api } from "./api.js";
import { finishPayment } from "./pay-flow.js";
import { captureRef } from "./referral.js";
import { createRouter, currentPath } from "./router.js";
import { routes } from "./routes.js";
import { isTeacher, landingAfterLogin, logout, onSession, refreshMe, session, whenReady, whenUserLoaded } from "./session.js";
import { html, raw, toast } from "./shared/ui.js";
import { applyStatic, lang, LANGS, setLang, t } from "./shared/i18n.js";

// 친구 초대 링크로 들어왔으면 추천 코드를 저장해 둔다(선생님 가입 때 씀)
captureRef();

if (!window.APP_CONFIG?.firebase?.apiKey) {
  console.info("Firebase 웹 설정이 비어 있어 로그인 없이 시작합니다 (js/config.js).");
}

// 웹 v6 머리줄(시안 .fnav): 로그인 전 홈 · 선생님 찾기 · 악보마켓, 로그인 뒤 선생님 찾기 · 악보마켓 · 내 수업 · 채팅(마이는 오른쪽 동그라미)
// 로그인 뒤에는 "/"가 곧 선생님 찾기다. 소개(랜딩)는 /about
const GUEST_MENU = [
  ["/", t("nav.home"), ["/", "/about"]],
  ["/find", t("nav.find_teacher"), ["/find", "/teachers", "/request"]],
  ["/market", t("nav.market"), ["/market", "/notes"]],
];
const STUDENT_MENU = [
  ["/", t("nav.find_teacher"), ["/", "/find", "/teachers", "/request"]],
  ["/market", t("nav.market"), ["/market", "/notes"]],
  ["/orders", t("nav.my_lessons"), ["/orders", "/submissions", "/lessons"]],
  ["/chat", t("nav.chat"), ["/chat"]],
];
// 정산은 메뉴에서 빠지고 선생님 홈의 "정산" 카드로 들어간다(앱 v14)
const TEACHER_MENU = [
  ["/pro", t("nav.pro_orders"), ["=/pro", "/pro/requests", "/orders", "/submissions", "/pro/settle"]],
  ["/pro/lessons", t("nav.pro_lessons"), ["/pro/lessons", "/lessons"]],
  ["/pro/services", t("nav.pro_services"), ["/pro/services", "/pro/notes"]],
  ["/chat?as=expert", t("nav.chat"), ["/chat"]],
  ["/pro/profile", t("nav.pro_profile"), ["/pro/profile"]],
];

let current = "/";
// 개발 사이트에서 로그인 없이 열리는 화면
const OPEN_WITHOUT_LOGIN = new Set(["/login", "/login/test", "/terms", "/privacy", "/refund"]);

// 지구본 언어 선택(머리줄, '선생님으로 시작하기' 왼쪽). 펼친 채로 다른 곳을 누르면 닫는다
const GLOBE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>';
function langPicker() {
  return html`<details class="lang"><summary aria-label="${t("lang.label")}" title="${t("lang.label")}">${raw(GLOBE)}<span>${lang.toUpperCase()}</span></summary>
    <div class="lang-menu" role="menu">${LANGS.map(([k, name]) => html`<button type="button" role="menuitemradio" aria-checked="${k === lang}" data-lang="${k}" class="${k === lang ? "on" : ""}">${name}</button>`)}</div></details>`;
}
document.addEventListener("click", (e) => {
  const pick = e.target.closest?.(".lang [data-lang]");
  if (pick) setLang(pick.dataset.lang);
  for (const d of document.querySelectorAll("details.lang[open]")) if (!d.contains(e.target)) d.open = false;
});
// 주문 상세 · 코멘트 보기는 수강생 · 선생님이 같이 쓰는 화면이라, 선생님 모드에서 들어왔으면 선생님 메뉴를 그대로 둔다
let teacherCtx = false;
let lessonPath = null;
const SHARED = /^\/(orders|submissions)\/[^/]+$|^\/chat(\/[^/]+)?$/;
// 로그인 확인이 늦어도(네트워크 · Firebase 불러오기 실패) 3초 뒤에는 오른쪽 버튼을 보여 준다
let headerTimedOut = false;
setTimeout(() => {
  headerTimedOut = true;
  drawHeader();
}, 3000);
function drawHeader() {
  const teacherMode = current.startsWith("/pro") || (teacherCtx && isTeacher() && (SHARED.test(current) || current === "/lessons"));
  const menu = teacherMode ? TEACHER_MENU : session.user ? STUDENT_MENU : GUEST_MENU;
  const cur = lessonPath && lessonPath === current ? "/lessons" : current;
  const on = (prefixes) => prefixes.some((p) => (p === "/" ? cur === "/" : p.startsWith("=") ? cur === p.slice(1) : cur === p || cur.startsWith(`${p}/`)));
  const name = session.me?.displayName || session.me?.email || "";
  const right = [langPicker()];
  if (teacherMode) right.push(html`<a class="ftx" href="/">${t("header.to_student")}</a>`);
  else if (isTeacher()) right.push(html`<a class="ftx" href="/pro">${t("header.teacher_mode")}</a>`);
  else if (session.expert) right.push(html`<a class="ftx" href="/join">${t("header.review_status")}</a>`);
  else right.push(html`<a class="ftx" href="/join">${t("header.become_teacher")}</a>`);
  const meHref = teacherMode ? "/pro/profile" : "/my";
  right.push(session.user
    ? html`<a class="fme${on([meHref, "/help", "/join"]) ? " on" : ""}" href="${meHref}" title="${name ? t("header.user_name", { name }) : t("header.my_info")}" aria-label="${t("header.my_info")}"><i>${(name || "나")[0]}</i></a>`
    : html`<a class="fbt ln" href="/login">${t("header.login")}</a>`);
  document.getElementById("hd").innerHTML = String(html`<nav class="fnav" aria-label="${t("header.main_menu")}"><div class="fin">
    <a class="flogo" href="${teacherMode ? "/pro" : "/"}"><img src="/img/logo.png" alt="LessonLink" width="155" height="26">${teacherMode ? html`<small>${t("common.teacher")}</small>` : ""}</a>
    <div class="mn">${menu.map((m) => html`<a href="${m[0]}" class="${on(m[2]) ? "on" : ""}">${m[1]}</a>`)}</div>
    <div class="rt${session.ready || headerTimedOut ? "" : " wait"}">${right}</div></div></nav>`);
}

const router = createRouter(routes, document.getElementById("app"), {
  notFound: (el) => {
    el.innerHTML = String(html`<div class="wrap pgh"><h1>${t("common.page_not_found")}</h1><p><a class="lnk" href="/">${t("common.go_home")}</a></p></div>`);
  },
  before: async (route, ctx) => {
    // 개발 사이트(dev 빌드)는 로그인부터: 로그인 화면 · 약관 말고는 로그인해야 들어간다. 허가 여부는 서버가 정한다(DEV_ACCESS)
    if (window.APP_CONFIG?.requireLogin && !OPEN_WITHOUT_LOGIN.has(ctx.path)) {
      await whenReady();
      if (!session.user) return `/login?next=${encodeURIComponent(currentPath())}`;
      if (session.meError === "auth.dev_only") {
        // 로그아웃하면서 로그인 화면으로 보낸다(이 이동이 지금 화면 그리기를 대신한다)
        await logout("/login?devonly=1");
        return null;
      }
    }
    if (!route.auth && !route.teacher) return null;
    await whenReady();
    if (!session.user) return `/login?next=${encodeURIComponent(currentPath())}`;
    // 심사 중에 승인됐으면 이 탭의 정보는 아직 "심사 중"이다. 막기 전에 한 번 새로 받는다
    if (route.teacher && !isTeacher() && session.expert) await refreshMe();
    if (route.teacher && !isTeacher()) return "/join";
    return null;
  },
  after: (_route, ctx) => {
    current = ctx.path;
    if (current.startsWith("/pro") || ((current === "/lessons" || current === "/chat") && new URLSearchParams(location.search).get("as") === "expert")) teacherCtx = true;
    else if (!SHARED.test(current)) teacherCtx = false;
    drawHeader();
  },
});
// 주문 · 코멘트 화면은 링크(알림 · 공유)로 바로 들어와도 내 역할(선생님 · 수강생)에 맞는 메뉴를 보여 준다
window.addEventListener("lessonlink:role", (e) => {
  // detail: 'expert' | 'buyer' 또는 { role, lesson } — 레슨 주문 화면이면 '레슨' 메뉴에 불을 켠다(QA L-10)
  const d = typeof e.detail === "object" && e.detail ? e.detail : { role: e.detail };
  teacherCtx = d.role === "expert";
  lessonPath = d.lesson ? location.pathname : null;
  drawHeader();
});

// 푸터 사업자 정보 — 값은 js/config.js의 business에서. 빈 칸은 빼고 보여 준다
function drawFooter() {
  const b = window.APP_CONFIG?.business ?? {};
  const items = [
    [t("footer.biz_name"), b.name],
    [t("footer.biz_ceo"), b.ceo],
    [t("footer.biz_no"), b.bizNo],
    [t("footer.biz_mail_order"), b.mailOrderNo],
    [t("footer.biz_address"), b.address],
    [t("footer.support"), b.phone],
    [t("footer.biz_email"), b.email],
    [t("footer.biz_privacy"), b.privacyOfficer],
    [t("footer.biz_hosting"), b.hosting],
  ].filter((x) => x[1]);
  const digits = String(b.bizNo ?? "").replace(/\D/g, "");
  const wide = new Set([t("footer.biz_address"), t("footer.biz_hosting")]);
  const check = digits.length === 10 ? html`<a href="https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${digits}" target="_blank" rel="noopener">${t("footer.biz_check")} ↗</a>` : "";
  document.getElementById("ftbiz").innerHTML = String(html`${items.length ? html`<dl class="fbiz">${items.map((x) => html`<div class="${wide.has(x[0]) ? "w" : ""}"><dt>${x[0]}</dt><dd>${x[1]}</dd></div>`)}</dl>` : ""}
    <div class="fbot"><p class="cp">© ${new Date().getFullYear()} ${b.name || "Lesson Link"}. All rights reserved.</p>${check}</div>`);
}
applyStatic();
drawFooter();

onSession(drawHeader);
whenReady().then(drawHeader);
drawHeader();
// 카카오 · 네이버 로그인에서 돌아왔으면 먼저 마무리한다(로그인이 필요한 화면 확인이 그 뒤에 돌게)
const { error: loginError, joined, loggedIn } = await finishSocialLogin();
// 첫 화면으로 들어오면(방금 로그인했거나 로그인된 채로 사이트를 열었을 때) 승인된 선생님은 선생님 화면부터
// (2026-12-11 사용자 요청: 선생님이 됐으면 로그인 때 바로 선생님으로. 새로 가입한 사람은 아직 선생님이 아니라 그대로)
if (location.pathname === "/" && !location.search) {
  await (loggedIn ? whenUserLoaded() : whenReady());
  const to = landingAfterLogin("/");
  if (to !== "/") history.replaceState(null, "", to);
}
// 토스 결제창에서 돌아왔으면 로그인 상태를 확인한 뒤 승인한다
const payMessage = location.search.includes("paid=") || location.search.includes("payfail=") ? (await whenReady(), await finishPayment()) : null;
router.start();
if (loginError) toast(loginError);
if (joined) showJoinNotice(joined, { withdraw: () => api.withdraw("가입 직후 취소"), logout, toast }).catch((err) => toast(err?.message ?? t("common.failed")));
if (payMessage) toast(payMessage);
