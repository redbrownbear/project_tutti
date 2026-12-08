// 관리자 웹 시작점 — 왼쪽 메뉴 · 위쪽 제목 · 로그인 확인.
import { createRouter } from "./router.js";
import { MENU, routes } from "./routes.js";
import { isAdmin, logout, onSession, session, whenReady } from "./session.js";
import { html } from "./shared/ui.js";

const nav = document.getElementById("nav");
const meEl = document.getElementById("me");
const ttl = document.getElementById("ttl");
const tds = document.getElementById("tds");

nav.innerHTML = String(
  html`${MENU.map((g) => html`${g.group ? html`<h6>${g.group}</h6>` : ""}${g.items.map((m) => html`<a href="#${m.path}" data-path="${m.path}">${m.label}${m.ready ? "" : html`<i>준비 중</i>`}</a>`)}`)}`,
);

function drawMe() {
  meEl.innerHTML = session.user
    ? String(html`<b>${session.me?.displayName || session.me?.email || session.user.email || "관리자"}</b><br>${isAdmin() ? "관리자" : "관리자 권한 없음"}<br><button type="button" id="out">로그아웃</button>`)
    : "";
  meEl.querySelector("#out")?.addEventListener("click", logout);
}
onSession(drawMe);

const router = createRouter(routes, document.getElementById("main"), {
  notFound: (el) => (el.innerHTML = '<div class="state"><b>찾을 수 없는 화면이에요</b></div>'),
  async before(route, ctx) {
    if (route.path === "/login") return undefined;
    await whenReady();
    if (!session.user || !isAdmin()) return `#/login?next=${encodeURIComponent(location.hash.slice(1) || "/")}`;
    return undefined;
  },
  after(route) {
    ttl.textContent = route?.title ?? "";
    tds.textContent = route?.desc ?? "";
    document.title = `${route?.title ? `${route.title} · ` : ""}Lesson Link admin`;
    for (const a of nav.querySelectorAll("a")) a.classList.toggle("on", a.dataset.path === route?.path);
  },
});
router.start();
