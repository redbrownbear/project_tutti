import { finishSocialLogin, showJoinNotice } from "./login-flow.js";
import { finishPayment } from "./pay-flow.js";
import { captureRef } from "./referral.js";
import { createRouter, currentPath, go } from "./router.js";
import { routes } from "./routes.js";
import { isTeacher, landingAfterLogin, logout, onSession, onVerified, refreshMe, session, teacherLocked, whenReady, whenUserLoaded } from "./session.js";
import { html, raw, toast } from "./shared/ui.js";
import { drawSuggest } from "./suggest.js";
import { applyStatic, lang, LANGS, setLang, t } from "./shared/i18n.js";

// 예전 초대 링크로 들어왔으면 초대코드를 저장해 둔다(선생님 가입 때 씀)
captureRef();

if (!window.APP_CONFIG?.firebase?.apiKey) {
  console.info("Firebase 웹 설정이 비어 있어 로그인 없이 시작합니다 (js/config.js).");
}

// 웹 v6 머리줄(시안 .fnav): 로그인 전 홈 · 선생님 찾기 · 악보마켓, 로그인 뒤 선생님 찾기 · 악보마켓 · 내 코멘트(마이는 오른쪽 동그라미)
// 웹 v15: 첫 출시는 악보 코멘트 + 악보마켓만이라 레슨 일정 · 채팅(레슨 결제 뒤 열림) 메뉴는 뺐다
// 로그인 뒤에는 "/"가 곧 선생님 찾기다. 소개(랜딩)는 /about
// 넷째 값 true = 휴대폰 아래 메뉴에만 보인다(12.27 ⑱: 로그인 뒤 「마이」)
const GUEST_MENU = [
  ["/", t("nav.home"), ["/", "/about"]],
  ["/find", t("nav.find_teacher"), ["/find", "/teachers", "/request"]],
  ["/market", t("nav.market"), ["/market", "/notes"]],
];
const STUDENT_MENU = [
  ["/", t("nav.find_teacher"), ["/", "/find", "/teachers", "/request"]],
  ["/market", t("nav.market"), ["/market", "/notes"]],
  ["/orders", t("v15.nav_my_comments"), ["/orders", "/submissions"]],
  ["/my", t("nav.my"), ["/my", "/schedules", "/help"], true],
];
// 웹 v15 ⑧: 주문 관리 · 상품 관리 · 정산 · 마이페이지. 심사 중 · 시작 준비 중에는 흐리게 잠근다(누르면 안내만)
const TEACHER_MENU = [
  ["/pro", t("nav.pro_orders"), ["=/pro", "/pro/requests", "/orders", "/submissions"]],
  ["/pro/services", t("nav.pro_services"), ["/pro/services", "/pro/notes"]],
  ["/pro/settle", t("hd.settle"), ["/pro/settle"]],
  ["/pro/profile", t("hd.mypage"), ["/pro/profile"]],
];

let current = "/";
// 개발 사이트에서 로그인 없이 열리는 화면
const OPEN_WITHOUT_LOGIN = new Set(["/login", "/login/test", "/test", "/terms", "/privacy", "/refund", "/copyright"]);

// 지구본 언어 선택(머리줄, '선생님으로 시작하기' 왼쪽). 펼친 채로 다른 곳을 누르면 닫는다
const GLOBE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>';
const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0112 0v6l1.5 2h-15z"/><path d="M10 21h4"/></svg>';
function langPicker() {
  return html`<details class="lang"><summary aria-label="${t("lang.label")}" title="${t("lang.label")}">${raw(GLOBE)}<span>${lang.toUpperCase()}</span></summary>
    <div class="lang-menu" role="menu">${LANGS.map(([k, name]) => html`<button type="button" role="menuitemradio" aria-checked="${String(k === lang)}" data-lang="${k}" class="${k === lang ? "on" : ""}">${name}</button>`)}</div></details>`;
}
document.addEventListener("click", (e) => {
  const pick = e.target.closest?.(".lang [data-lang]");
  if (pick) setLang(pick.dataset.lang);
  for (const d of document.querySelectorAll("details.lang[open]")) if (!d.contains(e.target)) d.open = false;
});
// 주문 상세 · 코멘트 보기는 수강생 · 선생님이 같이 쓰는 화면이라, 선생님 모드에서 들어왔으면 선생님 메뉴를 그대로 둔다
let teacherCtx = false;
let lessonPath = null;
const SHARED = /^\/(orders|submissions)\/[^/]+$/;
// 로그인 확인이 늦어도(네트워크 · Firebase 불러오기 실패) 3초 뒤에는 오른쪽 버튼을 보여 준다
let headerTimedOut = false;
setTimeout(() => {
  headerTimedOut = true;
  drawHeader();
}, 3000);
// 로그인 방식(카카오 · 네이버는 uid 앞에 회사 이름이 붙는다)
function loginMethod() {
  const uid = session.user?.uid ?? "";
  return uid.startsWith("kakao:") ? t("hd.login_kakao") : uid.startsWith("naver:") ? t("hd.login_naver") : session.user?.email ?? "";
}
function drawHeader() {
  const locked = !!session.user && teacherLocked();
  // 심사 중 · 시작 준비 화면(/join)은 선생님 머리줄(메뉴 잠김)을 보여 준다
  const teacherMode = current.startsWith("/pro") || (locked && current === "/join") || (teacherCtx && isTeacher() && (SHARED.test(current) || current === "/lessons"));
  const menu = teacherMode ? TEACHER_MENU : session.user ? STUDENT_MENU : GUEST_MENU;
  // 신청 화면은 주문을 먼저 만들고 그 아래 주소에서 열리지만, 메뉴에서는 「선생님 찾기」 안이다(시안 v17)
  const cur = lessonPath && lessonPath === current ? "/lessons" : /^\/orders\/[^/]+\/submit$/.test(current) ? "/request" : current;
  const on = (prefixes) => prefixes.some((p) => (p === "/" ? cur === "/" : p.startsWith("=") ? cur === p.slice(1) : cur === p || cur.startsWith(`${p}/`)));
  const name = session.me?.displayName || session.me?.email || "";
  const right = [langPicker()];
  // 웹 v16: 전환 버튼은 검정 테두리 버튼 + 꺾쇠
  if (teacherMode) right.push(html`<a class="fsw" href="/">${t("hd.to_student")}<i aria-hidden="true"></i></a>`);
  else if (session.user) right.push(html`<a class="fsw" href="${isTeacher() && !locked ? "/pro" : "/join"}">${t("hd.to_teacher")}<i aria-hidden="true"></i></a>`);
  else right.push(html`<a class="ftx" href="/join">${t("header.become_teacher")}</a>`);
  if (teacherMode && !locked) right.push(html`<a class="bell" href="/my/notifications" aria-label="${t("w16c.my_menu_noti")}" title="${t("w16c.my_menu_noti")}">${raw(BELL)}</a>`);
  const meHref = teacherMode ? "/pro/profile" : "/my";
  // 프로필을 누르면 펼침: 이름 · 학생/선생님 · 로그인 방식 + 마이페이지 · 로그아웃(잠긴 동안은 로그아웃만)
  right.push(session.user
    ? html`<details class="pmenu"><summary class="fme${teacherMode ? " hme" : ""}${on([meHref, "/help", ...(teacherMode ? [] : ["/schedules"])]) ? " on" : ""}" title="${name ? t("header.user_name", { name }) : t("header.my_info")}" aria-label="${t("header.my_info")}"><i>${((teacherMode && session.expert?.displayName) || name || "나")[0]}</i>${teacherMode && session.expert?.displayName ? html`<span>${t("hd.teacher_name", { name: session.expert.displayName })}</span>` : ""}</summary>
        <div class="lang-menu pm" role="menu"><div class="pmh"><b>${teacherMode && session.expert?.displayName ? t("hd.teacher_name", { name: session.expert.displayName }) : name}</b><small>${!teacherMode ? t("hd.student") : !locked ? t("common.teacher") : session.expert?.status === "pending" ? t("hd.t_review") : t("hd.t_setup")} · ${loginMethod()}</small></div>
          ${teacherMode && locked ? "" : html`<a role="menuitem" href="${meHref}">${t("hd.mypage")}</a>`}<button type="button" role="menuitem" data-logout>${t("hd.logout")}</button></div></details>`
    : html`<a class="fbt ln" href="/login">${t("header.login")}</a>`);
  const lockedMenu = teacherMode && locked;
  document.getElementById("hd").innerHTML = String(html`<nav class="fnav${teacherMode ? " tch" : ""}" aria-label="${t("header.main_menu")}"><div class="fin">
    <a class="flogo" href="${teacherMode ? (lockedMenu ? "/join" : "/pro") : "/"}"><img src="/img/logo.png" alt="LessonLink" width="155" height="26">${teacherMode ? html`<small>${t("common.teacher")}</small>` : ""}</a>
    <div class="mn">${menu.map((m) => (lockedMenu ? html`<a href="${m[0]}" class="lock" data-locked aria-disabled="true">${m[1]}</a>` : html`<a href="${m[0]}" class="${[on(m[2]) ? "on" : "", m[3] ? "mo1" : ""].filter(Boolean).join(" ")}">${m[1]}</a>`))}</div>
    <div class="rt${session.ready || headerTimedOut ? "" : " wait"}">${right}</div></div></nav>`);
  // 구석의 「건의하기」도 로그인 · 화면에 맞춰 같이 그린다
  drawSuggest(session.user, current);
}
// 잠긴 선생님 메뉴 · 프로필 펼침 메뉴
document.addEventListener("click", (e) => {
  const lock = e.target.closest?.("[data-locked]");
  if (lock) {
    e.preventDefault();
    e.stopPropagation();
    toast(session.expert?.status === "pending" ? t("hd.locked_review") : t("hd.locked_setup"));
    return;
  }
  if (e.target.closest?.("[data-logout]")) {
    logout("/").then(() => toast(t("hd.logged_out"))).catch(() => {});
    return;
  }
  for (const d of document.querySelectorAll("details.pmenu[open]")) if (!d.contains(e.target) || e.target.closest("a")) d.open = false;
}, true);

const router = createRouter(routes, document.getElementById("app"), {
  notFound: (el) => {
    el.innerHTML = String(html`<div class="wrap"><div class="state empty"><b>${t("common.page_not_found")}</b><p>${t("common.not_found_sub")}</p><a class="b sm" href="/">${t("common.go_home")}</a></div></div>`);
  },
  before: async (route, ctx) => {
    if (route.redirect) return route.redirect(ctx);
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
    // 방금 로그인해 선생님 정보가 아직 오지 않았으면 기다린다(안 기다리면 선생님이 가입 화면으로 밀려난다)
    if (route.teacher && !session.me && !session.meError) await whenUserLoaded();
    // 심사 중에 승인됐으면 이 탭의 정보는 아직 "심사 중"이다. 막기 전에 한 번 새로 받는다
    if (route.teacher && !isTeacher() && session.expert) await refreshMe();
    if (route.teacher && !isTeacher()) return "/join";
    // 승인됐어도 시작 준비(악보 코멘트 상품 · 정산 계좌)를 마치기 전에는 선생님 화면 대신 시작 준비 화면
    if (route.teacher && teacherLocked()) return "/join";
    return null;
  },
  after: (_route, ctx) => {
    current = ctx.path;
    // 가입 전체 화면(머리줄 · 바닥글 숨김)은 /join에서만
    if (current !== "/join") document.body.classList.remove("onb");
    if (current.startsWith("/pro") || (current === "/lessons" && new URLSearchParams(location.search).get("as") === "expert")) teacherCtx = true;
    else if (!SHARED.test(current)) teacherCtx = false;
    drawHeader();
    drawFooter(current);
    askSignup();
  },
});
// 처음 로그인한 학생에게 가입 질문을 띄운다(웹 v17: 어느 화면이든 로그인 바로 뒤). 방금 가입했으면 가입 안내 창을 닫은 뒤에
let joinNotice = Promise.resolve();
function askSignup() {
  (session.user ? whenUserLoaded() : whenReady())
    .then(async () => {
      if (!session.user) return;
      const { maybeOnboard } = await import("./onboarding.js"); // 가입 질문 화면은 로그인한 사람에게만 필요하다
      await maybeOnboard({ user: session.user, expert: session.expert, path: () => current, before: joinNotice });
    })
    .catch(() => {});
}
window.addEventListener("lessonlink:onboarded", async (e) => {
  await refreshMe();
  drawHeader();
  // 찾기 화면은 방금 고른 값으로 다시 그린다. 다른 화면에서 마쳤으면 찾기로 간다(신청하던 중이면 그대로 둔다)
  if (current === "/" || current === "/find") router.reload();
  else if (e.detail?.find) go("/find");
});
// 주문 · 코멘트 화면은 링크(알림 · 공유)로 바로 들어와도 내 역할(선생님 · 수강생)에 맞는 메뉴를 보여 준다
window.addEventListener("lessonlink:role", (e) => {
  // detail: 'expert' | 'buyer' 또는 { role, lesson } — 레슨 주문 화면이면 '레슨' 메뉴에 불을 켠다(QA L-10)
  const d = typeof e.detail === "object" && e.detail ? e.detail : { role: e.detail };
  teacherCtx = d.role === "expert";
  lessonPath = d.lesson ? location.pathname : null;
  drawHeader();
});

// 바닥글(웹 v17 시안): 소개 · 선생님 찾기 · 선생님 상세는 다섯 칸, 나머지 화면은 두 칸. 아래 사업자 정보는 둘 다 같다.
// 사업자 정보 값은 js/config.js의 business에서. 빈 칸은 빼고 보여 준다
const WIDE_FOOTER = /^\/(find|about|teachers|market)?(\/|$)/;
const footCol = (title, links) => html`<div class="c"><h5>${title}</h5>${links.map(([href, name]) => html`<a href="${href}">${name}</a>`)}</div>`;
function bizInfo() {
  const b = window.APP_CONFIG?.business ?? {};
  const rows = [
    [[t("footer.biz_name"), b.name], [t("footer.biz_ceo"), b.ceo], [t("footer.biz_no"), b.bizNo], [t("footer.biz_mail_order"), b.mailOrderNo]],
    [[t("footer.biz_address"), b.address]],
    [[t("footer.support"), b.phone], [t("footer.biz_email"), b.email], [t("footer.biz_privacy"), b.privacyOfficer], [t("footer.biz_hosting"), b.hosting]],
  ].map((r) => r.filter((x) => x[1])).filter((r) => r.length);
  const digits = String(b.bizNo ?? "").replace(/\D/g, "");
  const check = digits.length === 10 ? html`<a href="https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${digits}" target="_blank" rel="noopener">${t("footer.biz_check")} ↗</a>` : "";
  return html`${rows.map((r) => html`<p>${r.map((x) => html`<span>${x[0]} ${x[1]}</span>`)}</p>`)}
    <p class="cp"><span>© ${new Date().getFullYear()} ${b.name || "LessonLink"}</span>${check ? html`<span>${check}</span>` : ""}</p>`;
}
let footKind = null;
function drawFooter(path) {
  const wide = WIDE_FOOTER.test(path);
  if (footKind === wide) return; // 같은 바닥글이면 다시 그리지 않는다
  footKind = wide;
  const el = document.getElementById("ft");
  el.className = wide ? "fft" : "ft0";
  const logo = html`<a class="flogo" href="/" aria-label="${t("footer.brand_home")}"><img src="/img/logo.png" alt="LessonLink" height="26"></a>`;
  const [t1, t2 = ""] = t("footer.tagline").split("|");
  el.innerHTML = String(wide
    ? html`<div class="fin"><div class="l">${logo}<p>${t1}<br>${t2}</p></div>
        ${footCol(t("footer.col_student"), [["/find", t("nav.find_teacher")], ["/market", t("nav.market")]])}
        ${footCol(t("footer.col_teacher"), [["/join", t("header.become_teacher")], ["/help", t("footer.settle_guide")]])}
        ${footCol(t("footer.col_service"), [["/find", t("landing.mq_comment")], ["/market", t("nav.market")], ["/help", t("footer.fix_request")]])}
        ${footCol(t("footer.support"), [["/help", t("footer.email_ask")]])}
        ${footCol(t("footer.col_terms"), [["/privacy", t("footer.privacy_short")], ["/terms", t("footer.terms_short")], ["/refund", t("footer.refund")]])}</div>
      <div class="fin bt"><div class="ftbiz">${bizInfo()}</div></div>`
    : html`<div class="wrap"><div>${logo}</div>
        ${footCol(t("footer.col_service"), [["/", t("nav.home")], ["/orders", t("v15.nav_my_comments")], ["/market", t("nav.market")], ["/join", t("header.become_teacher")]])}
        ${footCol(t("footer.help"), [["/help", t("footer.support")], ["/terms", t("footer.terms")], ["/privacy", t("footer.privacy")], ["/refund", t("footer.refund")]])}</div>
      <div class="wrap ftbiz">${bizInfo()}</div>`);
}
applyStatic();
drawFooter(location.pathname);

onSession(drawHeader);
whenReady().then(drawHeader);
drawHeader();
// 카카오 · 네이버 로그인에서 돌아왔으면 먼저 마무리한다(로그인이 필요한 화면 확인이 그 뒤에 돌게)
const { error: loginError, joined, loggedIn } = await finishSocialLogin();
// 첫 화면으로 들어오면(방금 로그인했거나 로그인된 채로 사이트를 열었을 때) 승인된 선생님은 선생님 화면부터
// (2026-12-11 사용자 요청: 선생님이 됐으면 로그인 때 바로 선생님으로. 새로 가입한 사람은 아직 선생님이 아니라 그대로)
async function openTeacherHome() {
  if (location.pathname !== "/" || location.search) return;
  await (loggedIn ? whenUserLoaded() : whenReady());
  const to = landingAfterLogin("/");
  if (to !== "/") history.replaceState(null, "", to);
}
await openTeacherHome();
// 기억해 둔 로그인 상태로 먼저 그렸는데 실제와 달랐으면(다른 기기에서 승인 · 로그아웃됨 등) 맞는 화면으로 다시 그린다
let started = false;
onVerified(() => started && openTeacherHome().then(router.reload));
// 토스 결제창에서 돌아왔으면 로그인 상태를 확인한 뒤 승인한다
const payMessage = location.search.includes("paid=") || location.search.includes("payfail=") ? (await whenReady(), await finishPayment()) : null;
if (joined) joinNotice = showJoinNotice(joined);
started = true;
router.start();
if (loginError) toast(loginError);
if (payMessage) toast(payMessage);
