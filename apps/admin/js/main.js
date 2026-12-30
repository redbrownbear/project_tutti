// 관리자 웹 시작점 — 왼쪽 메뉴(처리 대기 수) · 위쪽 제목 · 로그인 확인.
import { api } from "./api.js";
import { createRouter } from "./router.js";
import { MENU, routes } from "./routes.js";
import { isAdmin, logout, onSession, session, whenReady } from "./session.js";
import { mountPager } from "./pager.js";
import { html, raw } from "./shared/ui.js";

const nav = document.getElementById("nav");
const meEl = document.getElementById("me");
const ttl = document.getElementById("ttl");
const tds = document.getElementById("tds");
const day = document.getElementById("day");

let badges = {};
let badgeAt = 0;
let current = "";

/** 펼쳐 둔 메뉴 묶음. 처음에는 자주 쓰는 회원 · 거래만 펴 두고, 바꾼 것은 이 브라우저에 기억한다 */
const OPEN_KEY = "ll.admin.nav";
/** 저장소를 막아 둔 브라우저에서도 메뉴는 그대로 쓴다(기억만 못 한다) */
function savedOpen() {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "null");
  } catch {
    return null;
  }
}
const open = new Set(savedOpen() ?? MENU.filter((g) => g.open).map((g) => g.group));

/** 메뉴 옆 처리 대기 수. 한 화면에서 여러 가지를 보면 더한다 */
const waiting = (m) => [m.badge ?? []].flat().reduce((a, k) => a + Number(badges[k] ?? 0), 0);

function drawNav() {
  const item = (m) => {
    const n = waiting(m);
    return html`<a href="#${m.path}" data-path="${m.path}" class="${m.path === current ? "on" : ""}">${m.label}${n ? html`<em aria-label="처리 대기 ${n}건">${n}</em>` : ""}</a>`;
  };
  nav.innerHTML = String(html`${MENU.map((g) => {
    if (!g.group) return g.items.map(item);
    const on = open.has(g.group);
    // 접힌 묶음은 안에 있는 처리 대기 수를 제목 옆에 모아 보인다
    const sum = on ? 0 : g.items.reduce((a, m) => a + waiting(m), 0);
    const head = g.later
      ? html`<button type="button" class="ngh later" data-group="${g.group}" aria-expanded="${on ? "true" : "false"}"><span>출시 뒤 메뉴 ${on ? "접기" : "보기"}</span><em>${g.items.length}</em></button>`
      : html`<button type="button" class="ngh" data-group="${g.group}" aria-expanded="${on ? "true" : "false"}"><span>${g.group}<i></i></span>${sum ? html`<em aria-label="처리 대기 ${sum}건">${sum}</em>` : ""}</button>`;
    return html`<div class="ngw ${g.later ? "ngs" : ""}">${head}<div class="ng"${on ? "" : raw(" hidden")}>${g.items.map(item)}</div></div>`;
  })}`);
}
nav.addEventListener("click", (e) => {
  const h = e.target.closest(".ngh");
  if (!h) return;
  const g = h.dataset.group;
  if (!open.delete(g)) open.add(g);
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify([...open]));
  } catch {
    // 기억하지 못해도 접고 펴기는 된다
  }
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
    ? String(html`<b>${session.me?.displayName || "관리자"}</b> · ${isAdmin() ? "관리자" : "관리자 권한 없음"}<br><span>${session.me?.email || session.user.email || ""}</span><br><button type="button" id="out">로그아웃</button>`)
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
    document.title = `${route?.title ? `${route.title} · ` : ""}Lesson Link 관리자`;
    current = route?.path ?? "";
    // 지금 화면이 든 묶음은 펴 둔다(주소로 바로 들어온 경우)
    if (route?.group) open.add(route.group);
    drawDay();
    drawNav();
    // 좁은 화면은 메뉴가 가로 줄이라 지금 메뉴가 보이게 민다
    const on = nav.querySelector("a.on");
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - 16;
    loadBadges();
  },
});
mountPager();
router.start();
