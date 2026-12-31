// 큰 분류 · 분야(어드민 v8) — 음악 · 체육 · 언어튜터 · 연기 · 입시컨설팅의 오픈 여부와 분야 목록. 분야 하나하나는 「장르 · 악기」에서 고친다.
import { api } from "../api.js";
import { GENRE } from "../labels.js";
import { instGroups } from "../inst-groups.js";
import { busy, confirmDialog, html, state, toast, view } from "../shared/ui.js";

const EN = { music: "MUSIC", sports: "SPORTS", broadcast: "LANGUAGE", language: "LANGUAGE", acting: "ACTING", consulting: "CONSULTING" };
const names = (l, open = true) => l.map((c) => (c.isOpen || !open ? c.name : `${c.name}(오픈예정)`)).join(" · ");
/** 묶음마다 「건반 피아노 · 오르간 / 현악 …」 */
const byFamily = (l, genre) => html`${instGroups(l, genre).map(([n, xs], i) => html`${i ? " / " : ""}<b>${n}</b> ${names(xs)}`)}`;

const li = (n, v) => html`<div class="li"><small>${n}</small><span class="gr">${v}</span></div>`;

export async function fieldsPage(el) {
  el.innerHTML = `<div id="list"></div>`;
  const listEl = el.querySelector("#list");
  let roots = [];
  let waits = new Map(); // 큰 분류마다 오픈 알림을 신청한 사람 수
  const draw = () =>
    view(listEl, () => api.categories(), ({ categories }) => {
      const all = categories.filter((c) => !c.parentId);
      waits = new Map(all.map((r) => [r.id, categories.filter((c) => c.id === r.id || c.parentId === r.id).reduce((a, c) => a + c.waitlistCount, 0)]));
      roots = all.filter((c) => c.isActive);
      const hidden = all.filter((c) => !c.isActive);
      if (!roots.length) return state.empty("큰 분류가 없어요");
      return html`${roots.map((r, i) => {
        const kids = categories.filter((c) => c.parentId === r.id);
        const on = kids.filter((c) => c.isActive);
        const groups = [...Object.entries(GENRE).map(([k, n]) => [n, on.filter((c) => c.genre === k)]), [kids.some((c) => c.genre) ? "그 밖에" : r.name, on.filter((c) => !GENRE[c.genre])]].filter(([, l]) => l.length);
        const music = r.slug === "music";
        const st = r.isOpen ? ["오픈", "g"] : ["오픈예정", "a"];
        return html`<div class="card"><h3><span>${i + 1}. ${r.name} <small>${EN[r.slug] ?? r.slug.toUpperCase()}</small> <span class="chip ${st[1]}">${st[0]}</span></span><button type="button" class="btn tx" data-open="${r.id}">${r.isOpen ? "오픈예정으로 ›" : "오픈하기 ›"}</button></h3>
          <div class="lis fd">${groups.map(([n, l]) => li(`${n} ${l.length}`, l[0].genre ? byFamily(l, l[0].genre) : names(l, r.isOpen)))}
            ${kids.length - on.length ? li("숨긴 분야", kids.filter((c) => !c.isActive).map((c) => c.name).join(" · ")) : ""}
            ${music ? html`${li("목표 칩", html`전공 레슨: 예중 · 예고 입시 / 음대 입시 / 음대생 · 졸업 연주 / 콩쿠르 · 유학<br>취미 초보: 완전 처음 / 기초는 있음<br>취미 심화: 꾸준히 하는 중 / 수준급 곡 도전 / 발표회 · 연주회`)}
            ${li("자료 이름", html`악보 · 연주 <small>신청 · 결과 화면 문구</small>`)}${li("코멘트 가격", html`선생님이 직접 적음 <small>기본 길이 + 넘으면 1분마다 · 기준은 <a href="#/policies?tab=금액">정책 › 금액</a></small>`)}` : ""}
            ${li("선생님 · 등록", html`고른 선생님 ${[r, ...kids].reduce((a, c) => a + c.expertCount, 0).toLocaleString("ko-KR")}명 <small>여러 분야를 고르면 겹쳐 세요</small> · 오픈 알림 ${[r, ...kids].reduce((a, c) => a + c.waitlistCount, 0)}명 · <a href="#/categories?root=${r.id}">장르 · 악기에서 고치기</a>`)}</div></div>`;
      })}${hidden.length ? html`<div class="card"><h3>숨긴 큰 분류</h3><div>${hidden.map((c) => c.name).join(" · ")} <span class="cnt">앱 · 웹에 보이지 않아요</span></div></div>` : ""}`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-open]");
    const r = b && roots.find((x) => x.id === b.dataset.open);
    if (!r) return;
    const open = !r.isOpen;
    const waiting = waits.get(r.id) ?? 0;
    const ok = await confirmDialog({
      title: open ? `${r.name} 오픈하기` : `${r.name} 오픈예정으로 바꾸기`,
      body: open ? "바로 앱 · 웹의 악기 고르기에서 고를 수 있게 돼요. 가르칠 선생님과 상품이 준비됐는지 먼저 확인해 주세요." + (waiting ? `<br>오픈 알림을 신청한 사람이 <b>${waiting}명</b> 있어요. 오픈 문자는 자동으로 가지 않아요.` : "") : "새 신청은 받지 않고 미리 등록 · 오픈 알림만 받아요. 이미 받은 주문은 그대로 진행돼요.",
      ok: open ? "오픈하기" : "오픈예정으로",
      danger: !open,
    });
    if (!ok) return;
    await busy(b, async () => (await api.updateCategory(r.id, { isOpen: open }), toast(open ? "오픈했어요" : "오픈예정으로 바꿨어요"), draw()));
  };
}
