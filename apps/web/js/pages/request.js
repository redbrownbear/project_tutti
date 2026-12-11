// 코멘트 신청 — 상품 확인 → 주문 만들기(결제 대기) → 주문 화면에서 결제 · 자료 올리기.
// 서버 흐름: 주문(pending_payment) → 결제 확인(paid → waiting_submission) → 자료 제출(submitted).
import { api } from "../api.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { busy, html, state, view, won } from "../shared/ui.js";
import { go } from "../router.js";
import { ensureAge } from "../login-flow.js";

export async function requestPage(el, { params, query }) {
  if (!query.t) {
    el.innerHTML = String(html`<div class="wrap pgh">${state.empty("선생님 프로필에서 상품을 골라 주세요", "", html`<a class="b" href="/">선생님 찾기</a>`)}</div>`);
    return;
  }
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }, repeat] = await Promise.all([
        api.expert(query.t),
        api.expertServices(query.t),
        // 같은 곡 다시 신청: 금액은 서버가 계산한다(조건이 안 맞으면 보통 신청으로)
        query.repeat ? api.repeatOffer(query.repeat, params.serviceId).then((r) => r.offer).catch(() => null) : null,
      ]);
      return { expert, service: services.find((s) => s.id === params.serviceId), repeat };
    },
    ({ expert: t, service: s, repeat }) => {
      if (!s) return html`<div class="wrap pgh">${state.empty("지금은 신청할 수 없는 상품이에요", "판매가 멈췄거나 없어진 상품이에요.", html`<a class="b" href="/teachers/${query.t}">선생님 프로필</a>`)}</div>`;
      const name = t.displayName || "선생님";
      // 취미 코멘트(a=hobby): 금액은 서버가 계산한 상품별 취미 가격
      const hobbyPrice = !repeat && query.a === "hobby" ? t.hobby?.priceByService?.[s.id] : undefined;
      const price = hobbyPrice ?? s.priceKrw;
      const title = hobbyPrice ? `${s.title} · 취미 코멘트` : s.title;
      // 영상 길이 가격(정책값이 있을 때): 기본가에 N분 포함, 넘으면 1분당 추가
      const inc = t.policies?.crit_included_minutes;
      const per = s.perMinuteKrw;
      const byLength = typeof inc === "number" && typeof per === "number" && (s.mediaType === "video" || s.mediaType === "audio");
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/teachers/${t.id}">${teacherName(name)}</a>
        <div class="eyebrow">Request</div><h1>신청 내용을 확인해 주세요</h1>
        <p>실시간 수업이 아니에요. ${MEDIA_TYPE[s.mediaType] ?? "자료"}을(를) 먼저 올리고 결제하면 선생님이 보고 코멘트를 보내 드려요.</p></div>
        <div class="cols"><div>
          ${repeat ? html`<div class="alert gd" style="margin-bottom:16px"><b>같은 곡 다시 신청</b><p style="margin-top:6px">선생님이 켜 둔 ${repeat.pct}% 할인이 결제에서 빠져요. 지난번과 같은 곡을 올려 주세요.</p></div>` : query.repeat ? html`<div class="alert" style="margin-bottom:16px">지금은 같은 곡 할인을 받을 수 없어요. 보통 신청으로 진행돼요.</div>` : ""}
          <div class="pn"><h3>상품</h3><dl class="kv"><dt>선생님</dt><dd>${name}</dd><dt>상품</dt><dd>${title}</dd><dt>분야</dt><dd>${s.category?.name ?? "—"}</dd><dt>올리는 자료</dt><dd>${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</dd></dl>
          ${s.description ? html`<p class="sub" style="margin-top:16px;white-space:pre-line">${s.description}</p>` : ""}
          ${s.mediaType === "video" || s.mediaType === "audio" ? html`<p class="note" style="margin-top:16px"><b>${s.mediaType === "audio" ? "한 녹음" : "한 영상"}에는 한 곡만</b> 담아 주세요. 다른 곡이 섞여 있으면 선생님이 보완을 요청할 수 있어요. 곡마다 따로 신청해 주세요.</p>` : ""}</div>
          <div class="pn"><h3>진행 순서</h3><ol style="padding-left:18px;color:var(--sub);line-height:2">
            <li>${s.mediaType === "video" ? "연주 영상" : s.mediaType === "audio" ? "연주 녹음" : MEDIA_TYPE[s.mediaType] ?? "자료"} · 악보를 올려요</li><li>${byLength ? "길이로 정해진 금액을 확인하고 결제해요" : "금액을 확인하고 결제해요"}. 선생님에게는 결제한 뒤에 전달돼요</li><li>선생님이 수락하고 코멘트를 써요. 기한 안에 수락하지 않으면 자동으로 전액 환불돼요</li><li>받은 코멘트를 확인하고 확정해요</li></ol></div>
        </div><aside class="stick"><div class="pn">
          <dl class="kv"><dt>${title}</dt><dd>${won(repeat ? repeat.priceKrw : price)}</dd>${repeat ? html`<dt>같은 곡 할인 ${repeat.pct}%</dt><dd>−${won(repeat.discountKrw)}</dd>` : ""}<dt class="tot">${byLength ? "기본 금액" : "결제 금액"}</dt><dd class="tot">${won(repeat ? repeat.amountKrw : price)}</dd></dl>
          ${byLength ? html`<p class="note" style="margin-top:8px">${inc}분까지 기본 금액이고, 넘으면 1분마다 ${won(per)}이 더해져요(시작한 분은 1분으로 세요). 올린 길이로 금액이 정해져요.</p>` : ""}
          <button type="button" class="b dk w" style="margin-top:20px" id="go">다음: ${MEDIA_TYPE[s.mediaType] ?? "자료"} 올리기</button>
          <p class="note" style="margin-top:12px">올린 뒤 금액을 확인하고 결제해요. 결제 전에는 언제든 취소할 수 있어요.</p>
        </div></aside></div></div>`;
    },
  );
  el.querySelector("#go")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!(await ensureAge())) return;
      const hobby = !data.repeat && query.a === "hobby" && data.expert.hobby?.priceByService?.[data.service.id] ? "hobby" : undefined;
      const { order } = await api.createOrder(data.service.id, { audience: hobby, repeatOfOrderId: data.repeat ? query.repeat : undefined });
      go(`/orders/${order.id}/submit`);
    }),
  );
}
