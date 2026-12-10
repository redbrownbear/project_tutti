// 코멘트 신청 — 상품 확인 → 주문 만들기(결제 대기) → 주문 화면에서 결제 · 자료 올리기.
// 서버 흐름: 주문(pending_payment) → 결제 확인(paid → waiting_submission) → 자료 제출(submitted).
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { busy, html, state, view, won } from "../shared/ui.js";
import { go } from "../router.js";

export async function requestPage(el, { params, query }) {
  if (!query.t) {
    el.innerHTML = String(html`<div class="wrap pgh">${state.empty("선생님 프로필에서 상품을 골라 주세요", "", html`<a class="b" href="/">선생님 찾기</a>`)}</div>`);
    return;
  }
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }] = await Promise.all([api.expert(query.t), api.expertServices(query.t)]);
      return { expert, service: services.find((s) => s.id === params.serviceId) };
    },
    ({ expert: t, service: s }) => {
      if (!s) return html`<div class="wrap pgh">${state.empty("지금은 신청할 수 없는 상품이에요", "판매가 멈췄거나 없어진 상품이에요.", html`<a class="b" href="/teachers/${query.t}">선생님 프로필</a>`)}</div>`;
      const name = t.displayName || "선생님";
      // 취미 코멘트(a=hobby): 금액은 서버가 계산한 상품별 취미 가격
      const hobbyPrice = query.a === "hobby" ? t.hobby?.priceByService?.[s.id] : undefined;
      const price = hobbyPrice ?? s.priceKrw;
      const title = hobbyPrice ? `${s.title} · 취미 코멘트` : s.title;
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/teachers/${t.id}">${name} 선생님</a>
        <div class="eyebrow">Request</div><h1>신청 내용을 확인해 주세요</h1>
        <p>실시간 수업이 아니에요. 결제한 뒤 주문 화면에서 ${MEDIA_TYPE[s.mediaType] ?? "자료"}을(를) 올리면 선생님이 보고 코멘트를 보내 드려요.</p></div>
        <div class="cols"><div>
          <div class="pn"><h3>상품</h3><dl class="kv"><dt>선생님</dt><dd>${name}</dd><dt>상품</dt><dd>${title}</dd><dt>분야</dt><dd>${s.category?.name ?? "—"}</dd><dt>올리는 자료</dt><dd>${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</dd></dl>
          ${s.description ? html`<p class="sub" style="margin-top:16px;white-space:pre-line">${s.description}</p>` : ""}</div>
          <div class="pn"><h3>진행 순서</h3><ol style="padding-left:18px;color:var(--sub);line-height:2">
            <li>주문을 만들고 결제해요</li><li>주문 화면에서 연주 영상(또는 녹음) · 악보를 올려요</li><li>선생님이 작성을 시작하고, 끝나면 알림이 가요</li><li>받은 코멘트를 확인하고 확정해요</li></ol></div>
        </div><aside class="stick"><div class="pn">
          <dl class="kv"><dt>${title}</dt><dd>${won(price)}</dd><dt class="tot">결제 금액</dt><dd class="tot">${won(price)}</dd></dl>
          <button type="button" class="b dk w" style="margin-top:20px" id="go">주문하고 결제하기</button>
          <p class="note" style="margin-top:12px">주문을 만들면 결제 대기 상태가 돼요. 결제 전에는 언제든 취소할 수 있어요.</p>
        </div></aside></div></div>`;
    },
  );
  el.querySelector("#go")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const hobby = query.a === "hobby" && data.expert.hobby?.priceByService?.[data.service.id] ? "hobby" : undefined;
      const { order } = await api.createOrder(data.service.id, { audience: hobby });
      go(`/orders/${order.id}`);
    }),
  );
}
