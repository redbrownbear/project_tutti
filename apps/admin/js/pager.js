// 긴 표를 12줄씩 나눠 보인다(시안 어드민 v8). 화면마다 부르지 않아도 되게 표가 새로 그려질 때마다 여기서 붙인다.
// 서버 커서로 이어 받는 표(더 보기 단추가 있는 표)는 마지막 쪽에서 ›를 누르면 다음 줄들을 받아 온다.
import { html, raw } from "./shared/ui.js";

const SIZE = 12;
/** 이만큼까지는 나누지 않는다(한두 줄짜리 쪽이 생기지 않게) */
const WHOLE = SIZE + 3;
/** 주소 + 몇 번째 표 → 보던 쪽. 처리한 뒤 다시 그려도 그 쪽에 머문다 */
const seen = new Map();

function bar(p, total, more) {
  if (p.all) return html`<span class="c">${total}개</span><button type="button" class="a" data-pg="all">나눠 보기</button>`;
  const last = Math.ceil(total / SIZE) - 1;
  const from = Math.max(0, Math.min(p.n - 3, last - 6));
  const nums = Array.from({ length: Math.min(last, from + 6) - from + 1 }, (_, i) => from + i);
  const at = p.n * SIZE;
  return html`<span class="c">${total}개${more ? " 넘게" : ""} 중 ${at + 1}–${Math.min(total, at + SIZE)}</span><button type="button" data-pg="${p.n - 1}" aria-label="이전"${p.n ? "" : raw(" disabled")}>‹</button>${nums.map((i) => html`<button type="button" data-pg="${i}" class="${i === p.n ? "on" : ""}"${i === p.n ? raw(' aria-current="page"') : ""}>${i + 1}</button>`)}<button type="button" data-pg="${p.n + 1}" aria-label="다음"${p.n < last || more ? "" : raw(" disabled")}>›</button><button type="button" class="a" data-pg="all">모두 보기</button>`;
}

function setup(table, index) {
  table.dataset.paged = "1";
  const rows = [...(table.tBodies[0]?.rows ?? [])];
  if (rows.length <= WHOLE) return;
  const box = table.closest(".tw, .miniw") ?? table;
  const moreBtn = box.nextElementSibling?.querySelector?.("[data-more]");
  const key = `${location.hash}|${table.closest("#panel") ? "p" : "m"}${index}`;
  let p = seen.get(key);
  if (!p || (p.total !== rows.length && !p.next)) p = { n: 0, all: false };
  if (p.next) p.n = Math.min(p.n + 1, Math.ceil(rows.length / SIZE) - 1);
  p.next = false;
  p.total = rows.length;
  p.n = Math.min(p.n, Math.ceil(rows.length / SIZE) - 1);
  seen.set(key, p);
  const nav = document.createElement("div");
  nav.className = "pgr";
  box.after(nav);
  const draw = () => {
    rows.forEach((r, i) => {
      r.hidden = !p.all && Math.floor(i / SIZE) !== p.n;
      r.classList.toggle("end", !p.all && i % SIZE === SIZE - 1);
    });
    nav.innerHTML = String(bar(p, rows.length, !!moreBtn));
    if (moreBtn) moreBtn.parentElement.hidden = !p.all;
  };
  nav.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pg]");
    if (!b) return;
    e.stopPropagation();
    if (b.dataset.pg === "all") {
      p.all = !p.all;
      p.n = 0;
    } else if (Number(b.dataset.pg) * SIZE >= rows.length) {
      p.next = true;
      b.disabled = true;
      moreBtn.click();
      return;
    } else p.n = Number(b.dataset.pg);
    draw();
  });
  draw();
}

export function mountPager() {
  let queued = false;
  const run = () => {
    queued = false;
    for (const root of document.querySelectorAll("#main, #panel")) root.querySelectorAll("table.t, table.mini").forEach((t, i) => t.dataset.paged || setup(t, i));
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(run);
  }).observe(document.body, { childList: true, subtree: true });
}
