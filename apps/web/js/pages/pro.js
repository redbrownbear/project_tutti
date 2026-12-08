// 선생님 모드 — 주문 관리(대시보드 · 받은 요청) · 상품 관리 · 정산 · 마이페이지. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { refreshMe, session } from "../session.js";
import { busy, confirmDialog, html, raw, state, toast, view, won } from "../shared/ui.js";
import { renderOrderList } from "./orders.js";

export async function proHomePage(el) {
  const name = session.expert?.displayName || session.me?.displayName || "";
  el.innerHTML = String(html`<section class="tdash"><div class="wrap"><div><div class="eyebrow">Teacher</div><h1>${name ? `${name} 선생님,` : "선생님,"}<br>받은 요청을 확인해 보세요</h1></div>
    <div class="kpi" id="kpi"></div></div></section>
    <div class="wrap"><div class="cols" style="padding-top:34px"><div class="pn"><h3>지금 할 일</h3><div id="todo"></div><p style="margin-top:14px"><a class="lnk" href="#/pro/requests">받은 요청 전체 보기</a></p></div>
    <div><div class="pn"><h3>레슨 예약 요청</h3><div id="lq"></div></div><div class="pn"><h3>정산</h3><div id="st"></div></div></div></div></div>`);
  const kpi = el.querySelector("#kpi");
  await view(el.querySelector("#todo"), () => api.orders({ role: "expert", limit: 100 }), ({ orders }) => {
    const n = (s) => orders.filter((o) => o.status === s).length;
    kpi.innerHTML = String(html`<div>새 요청<b>${n("submitted")}</b></div><div>작성 중<b>${n("in_review")}</b></div><div>전달 완료<b>${n("feedback_completed") + n("completed")}</b></div>`);
    const todo = orders.filter((o) => o.status === "submitted" || o.status === "in_review");
    return todo.length
      ? html`<div class="lst">${todo.map((o) => html`<a href="#/orders/${o.id}"><span class="st ${o.status === "submitted" ? "k" : "y"}">${o.status === "submitted" ? "새 요청" : "작성 중"}</span><div class="gr"><b>${o.service?.title ?? "코멘트"}</b><small>${o.service?.category?.name ?? ""} · ${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></div><span class="chev"></span></a>`)}</div>`
      : state.empty("지금 처리할 요청이 없어요");
  });
  view(el.querySelector("#lq"), () => api.lessons(), () => null);
  view(el.querySelector("#st"), () => api.settlements(), () => null);
}

export async function proRequestsPage(el, { query }) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Requests</div><h1>받은 요청</h1><p>수강생이 올린 자료를 보고 코멘트를 남겨 보내 주세요.</p></div><div id="list"></div></div>`);
  await renderOrderList(el.querySelector("#list"), { role: "expert", tab: query.tab, base: "/pro/requests" });
}

const STATUS = { active: ["판매 중", "g"], paused: ["판매 멈춤", "m"], deleted: ["삭제됨", "m"] };

export async function proServicesPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Products</div><h1>상품 관리</h1><p>수강생이 신청하는 코멘트 상품이에요. 가격 정책이 정해지면 정책 범위 안에서만 정할 수 있게 바뀌어요.</p></div>
    <div style="padding-bottom:80px"><p style="text-align:right;margin-bottom:12px"><button type="button" class="b dk" id="add">+ 상품 추가</button></p><div id="list"></div>
    <div class="pn" style="margin-top:16px"><h3>코멘트 노트 · 레슨 상품</h3><div id="more"></div></div></div></div>`);
  const listEl = el.querySelector("#list");
  let categories = session.expert?.categories ?? [];
  const draw = () =>
    view(listEl, () => api.myServices(), ({ services }) => {
      const shown = services.filter((s) => s.status !== "deleted");
      return shown.length
        ? html`<div class="tblw"><table class="tbl"><thead><tr><th>상품</th><th>분야</th><th>자료</th><th>상태</th><th class="r">가격</th><th></th></tr></thead><tbody>${shown.map(
            (s) => html`<tr><td><b>${s.title}</b></td><td>${s.category?.name ?? ""}</td><td>${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</td><td>${raw(`<span class="st ${STATUS[s.status][1]}">${STATUS[s.status][0]}</span>`)}</td><td class="r">${won(s.priceKrw)}</td>
              <td class="r" style="white-space:nowrap"><button type="button" class="b sm" data-edit="${s.id}" data-title="${s.title}" data-price="${s.priceKrw}" data-desc="${s.description ?? ""}">수정</button> <button type="button" class="b sm" data-toggle="${s.id}" data-to="${s.status === "active" ? "paused" : "active"}">${s.status === "active" ? "판매 멈춤" : "판매 시작"}</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("아직 만든 상품이 없어요", "상품을 추가하면 프로필에 보여요.");
    });
  draw();
  view(el.querySelector("#more"), () => api.notes(), () => null);

  el.querySelector("#add").addEventListener("click", async () => {
    if (!categories.length) {
      await refreshMe();
      categories = session.expert?.categories ?? [];
    }
    if (!categories.length) return toast("프로필에 가르치는 분야가 없어요. 마이페이지에서 먼저 분야를 정해 주세요.");
    const v = await confirmDialog({
      title: "상품 추가",
      fields: [
        { key: "categoryId", label: "분야", type: "select", options: categories.map((c) => [c.id, c.name]), value: categories[0].id },
        { key: "title", label: "상품 이름", required: true, placeholder: "예: 연주 코멘트" },
        { key: "mediaType", label: "받는 자료", type: "select", options: Object.entries(MEDIA_TYPE), value: "video" },
        { key: "priceKrw", label: "가격(원)", type: "number", required: true },
        { key: "description", label: "설명", type: "textarea" },
      ],
      ok: "추가",
    });
    if (!v) return;
    await busy(null, async () => {
      const body = { categoryId: v.categoryId, title: v.title, mediaType: v.mediaType, priceKrw: v.priceKrw };
      if (v.description) body.description = v.description;
      await api.createService(body);
      toast("상품을 추가했어요");
      draw();
    });
  });
  listEl.addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-edit]");
    const tg = e.target.closest("[data-toggle]");
    if (ed) {
      const v = await confirmDialog({
        title: "상품 수정",
        fields: [
          { key: "title", label: "상품 이름", required: true, value: ed.dataset.title },
          { key: "priceKrw", label: "가격(원)", type: "number", required: true, value: ed.dataset.price },
          { key: "description", label: "설명", type: "textarea", value: ed.dataset.desc },
        ],
        ok: "저장",
      });
      if (!v) return;
      await busy(ed, async () => {
        await api.updateService(ed.dataset.edit, { title: v.title, priceKrw: v.priceKrw, description: v.description });
        toast("저장했어요");
        draw();
      });
    }
    if (tg) {
      await busy(tg, async () => {
        await api.updateService(tg.dataset.toggle, { status: tg.dataset.to });
        draw();
      });
    }
  });
}

export async function proSettlePage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Settlement</div><h1>정산</h1></div><div style="padding-bottom:80px"><div class="pn"><div id="st"></div></div></div></div>`);
  await view(el.querySelector("#st"), () => api.settlements(), () => null);
}

export async function proProfilePage(el) {
  const p = session.expert ?? {};
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Teacher Profile</div><h1>${p.displayName ?? "선생님"}</h1><p>${(p.categories ?? []).map((c) => c.name).join(" · ")}</p></div>
    <div class="cols"><div>
      <div class="pn"><h3>프로필</h3>
        <label class="lab">활동 이름</label><input class="inp" id="dn" maxlength="30" value="${p.displayName ?? ""}">
        <label class="lab">직함</label><input class="inp" id="hl" maxlength="100" value="${p.headline ?? ""}">
        <label class="lab">선생님 한마디</label><textarea class="inp" id="bio" maxlength="2000">${p.bio ?? ""}</textarea>
        <p style="margin-top:16px;text-align:right"><a class="b" href="#/teachers/${p.id}">수강생에게 보이는 프로필</a> <button type="button" class="b dk" id="save">저장</button></p></div>
      <div class="pn"><h3>소개 영상 · 인증 서류</h3><div id="docs"></div></div>
    </div><aside><div class="pn"><h3>접수 설정</h3><div id="quota"></div></div>
      <a class="b w" href="#/">수강생으로 전환</a></aside></div></div>`);
  view(el.querySelector("#docs"), () => api.expertDocuments(), () => null);
  view(el.querySelector("#quota"), () => api.acceptQuota(), () => null);
  el.querySelector("#save").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const v = (id) => el.querySelector(id).value.trim();
      await api.updateExpertProfile({ ...(v("#dn") ? { displayName: v("#dn") } : {}), headline: v("#hl"), bio: v("#bio") });
      await refreshMe();
      toast("저장했어요");
    }),
  );
}
