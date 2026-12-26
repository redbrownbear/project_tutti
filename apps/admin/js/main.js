// 관리자 웹 시작점 — 왼쪽 메뉴(처리 대기 수) · 위쪽 제목 · 로그인 확인.
import { api } from "./api.js";
import { createRouter } from "./router.js";
import { MENU, routes } from "./routes.js";
import { isAdmin, logout, onSession, session, whenReady } from "./session.js";
import { html } from "./shared/ui.js";

const nav = document.getElementById("nav");
const meEl = document.getElementById("me");
const ttl = document.getElementById("ttl");
const tds = document.getElementById("tds");
const day = document.getElementById("day");

let badges = {};
let badgeAt = 0;
let showLater = false;
let current = "";

function drawNav() {
  const item = (m) => {
    const n = m.badge ? badges[m.badge] : 0;
    return html`<a href="#${m.path}" data-path="${m.path}" class="${m.path === current ? "on" : ""}">${m.label}${n ? html`<em aria-label="처리 대기 ${n}건">${n}</em>` : ""}</a>`;
  };
  nav.innerHTML = String(html`${MENU.map((g) => html`${g.group ? html`<h6>${g.group}</h6>` : ""}${g.later
    ? html`<button type="button" class="later" aria-expanded="${showLater ? "true" : "false"}"><span>출시 뒤 메뉴 ${showLater ? "접기" : "보기"}</span><b>${g.items.length}</b></button>${showLater ? g.items.map(item) : ""}`
    : g.items.map(item)}`)}`);
}
nav.addEventListener("click", (e) => {
  if (!e.target.closest(".later")) return;
  showLater = !showLater;
  drawNav();
});
drawNav();

/** 메뉴 옆 처리 대기 수. 화면을 옮길 때마다 다시 읽되 20초 안에는 다시 묻지 않는다 */
async function loadBadges() {
  if (!isAdmin() || Date.now() - badgeAt < 20_000) return;
  badgeAt = Date.now();
  try {
    badges = await api.dashboard();
    drawNav();
  } catch {
    // 숫자를 못 읽어도 메뉴는 그대로 쓴다
  }
}

function drawDay() {
  const d = new Date(Date.now() + 9 * 3600_000);
  const p = (n) => String(n).padStart(2, "0");
  day.textContent = `오늘 ${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} (${"일월화수목금토"[d.getUTCDay()]})`;
}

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
    current = route?.path ?? "";
    if (route?.later) showLater = true;
    drawDay();
    drawNav();
    // 좁은 화면은 메뉴가 가로 줄이라 지금 메뉴가 보이게 민다
    const on = nav.querySelector("a.on");
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - 16;
    loadBadges();
  },
});
router.start();
