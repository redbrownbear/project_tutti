// 큰 분류 · 분야(어드민 v8) — 음악 · 체육 · 언어튜터 · 연기 · 입시컨설팅의 오픈 여부와 분야 목록. 분야 하나하나는 「장르 · 악기」에서 고친다.
import { api } from "../api.js";
import { GENRE } from "../labels.js";
import { busy, confirmDialog, html, state, toast, view } from "../shared/ui.js";

export async function fieldsPage(el) {
  el.innerHTML = String(html`<p class="note">큰 분류는 앱 · 웹의 악기 고르기 창 맨 위에 보여요. <b>오픈예정</b>으로 두면 신청은 받지 않고 「선생님으로 미리 등록」과 「학생 오픈 알림」만 받아요. 선생님 가입 · 학생 가입 질문 · 선생님 찾기가 모두 같은 목록을 써요.</p><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  let roots = [];
  const draw = () =>
    view(listEl, () => api.categories(), ({ categories }) => {
      const all = categories.filter((c) => !c.parentId);
      roots = all.filter((c) => c.isActive);
      const hidden = all.filter((c) => !c.isActive);
      if (!roots.length) return state.empty("큰 분류가 없어요");
      return html`${roots.map((r, i) => {
        const kids = categories.filter((c) => c.parentId === r.id);
        const on = kids.filter((c) => c.isActive);
        const groups = [...Object.entries(GENRE).map(([k, n]) => [n, on.filter((c) => c.genre === k)]), [kids.some((c) => c.genre) ? "그 밖" : "분야", on.filter((c) => !GENRE[c.genre])]].filter(([, l]) => l.length);
        const st = r.isOpen ? ["오픈", "g"] : ["오픈예정", "a"];
        return html`<div class="card"><h3><span>${i + 1}. ${r.name} <span class="chip ${st[1]}">${st[0]}</span></span><button type="button" class="btn s ${r.isOpen ? "" : "p"}" data-open="${r.id}">${r.isOpen ? "오픈예정으로" : "오픈하기"}</button></h3>
          <div><dl class="kv">${groups.map(([n, l]) => html`<dt>${n} ${l.length}</dt><dd>${l.map((c) => (c.isOpen ? c.name : `${c.name}(오픈예정)`)).join(" · ")}</dd>`)}
            ${kids.length - on.length ? html`<dt>숨긴 분야</dt><dd>${kids.filter((c) => !c.isActive).map((c) => c.name).join(" · ")}</dd>` : ""}
            <dt>선생님 · 등록</dt><dd>고른 선생님 ${[r, ...kids].reduce((a, c) => a + c.expertCount, 0).toLocaleString("ko-KR")}명 <small>여러 분야를 고르면 겹쳐 세요</small> · 오픈 알림 ${[r, ...kids].reduce((a, c) => a + c.waitlistCount, 0)}명</dd>
            <dt>분야 고치기</dt><dd><a href="#/categories?root=${r.id}">장르 · 악기에서 열기</a></dd></dl></div></div>`;
      })}${hidden.length ? html`<div class="card"><h3>숨긴 큰 분류</h3><div>${hidden.map((c) => c.name).join(" · ")} <span class="cnt">앱 · 웹에 보이지 않아요</span></div></div>` : ""}`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-open]");
    const r = b && roots.find((x) => x.id === b.dataset.open);
    if (!r) return;
    const open = !r.isOpen;
    const ok = await confirmDialog({
      title: open ? `${r.name} 오픈하기` : `${r.name} 오픈예정으로 바꾸기`,
      body: open ? "바로 앱 · 웹의 악기 고르기에서 고를 수 있게 돼요. 가르칠 선생님과 상품이 준비됐는지 먼저 확인해 주세요." : "새 신청은 받지 않고 미리 등록 · 오픈 알림만 받아요. 이미 받은 주문은 그대로 진행돼요.",
      ok: open ? "오픈하기" : "오픈예정으로",
      danger: !open,
    });
    if (!ok) return;
    await busy(b, async () => (await api.updateCategory(r.id, { isOpen: open }), toast(open ? "오픈했어요" : "오픈예정으로 바꿨어요"), draw()));
  };
}
