// 코멘트 신청 — 상품 확인 → 주문 만들기(결제 대기) → 주문 화면에서 결제 · 자료 올리기.
// 서버 흐름: 주문(pending_payment) → 결제 확인(paid → waiting_submission) → 자료 제출(submitted).
import { api } from "../api.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { busy, html, state, view, won } from "../shared/ui.js";
import { t as tr, td } from "../shared/i18n.js";
import { go } from "../router.js";
import { ensureAge } from "../login-flow.js";
import { startPayment } from "../pay-flow.js";

export async function requestPage(el, { params, query }) {
  if (!query.t) {
    el.innerHTML = String(html`<div class="wrap pgh">${state.empty(tr("request.pick_from_profile"), "", html`<a class="b" href="/">${tr("nav.find_teacher")}</a>`)}</div>`);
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
      if (!s) return html`<div class="wrap pgh">${state.empty(tr("request.unavailable"), tr("request.unavailable_sub"), html`<a class="b" href="/teachers/${query.t}">${tr("request.teacher_profile")}</a>`)}</div>`;
      const name = t.displayName || tr("common.teacher");
      // 취미 코멘트(a=hobby): 금액은 서버가 계산한 상품별 취미 가격. 프로필 버튼은 하나(코멘트 받기)라 여기서 고른다(2026-12-15 사용자)
      const hobbyOf = repeat ? undefined : t.hobby?.priceByService?.[s.id];
      const hobbyPrice = query.a === "hobby" ? hobbyOf : undefined;
      const price = hobbyPrice ?? s.priceKrw;
      const title = hobbyPrice ? `${s.title} · ${tr("request.hobby_crit")}` : s.title;
      // 영상 길이 가격(정책값이 있을 때): 기본가에 N분 포함, 넘으면 1분당 추가
      const inc = t.policies?.crit_included_minutes;
      const per = s.perMinuteKrw;
      // 정책 crit_upload_before_pay=false: 영상 없이 바로 결제 → 결제 뒤에 올림(길이 추가 금액 없음)
      const payFirst = t.policies?.crit_upload_before_pay === false;
      const kind = MEDIA_TYPE[s.mediaType] ?? tr("request.material");
      const byLength = !payFirst && typeof inc === "number" && typeof per === "number" && (s.mediaType === "video" || s.mediaType === "audio");
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/teachers/${t.id}">${teacherName(name)}</a>
        <div class="eyebrow">Request</div><h1>${tr("request.confirm_title")}</h1>
        <p>${tr("request.intro", { kind: MEDIA_TYPE[s.mediaType] ?? tr("request.material") })}</p></div>
        <div class="cols"><div>
          ${repeat ? html`<div class="alert gd" style="margin-bottom:16px"><b>${tr("request.repeat")}</b><p style="margin-top:6px">${tr("request.repeat_body", { pct: repeat.pct })}</p></div>` : query.repeat ? html`<div class="alert" style="margin-bottom:16px">${tr("request.no_repeat")}</div>` : ""}
          <div class="pn"><h3>${tr("request.product")}</h3><dl class="kv"><dt>${tr("common.teacher")}</dt><dd>${name}</dd><dt>${tr("request.product")}</dt><dd>${title}</dd><dt>${tr("request.field")}</dt><dd>${td(s.category?.name) ?? "—"}</dd><dt>${tr("request.upload_kind")}</dt><dd>${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</dd></dl>
          ${s.description ? html`<p class="sub" style="margin-top:16px;white-space:pre-line">${s.description}</p>` : ""}
          ${s.mediaType === "video" || s.mediaType === "audio" ? html`<p class="note" style="margin-top:16px"><b>${s.mediaType === "audio" ? tr("request.one_piece_audio") : tr("request.one_piece_video")}</b> ${tr("request.one_piece_body")}</p>` : ""}</div>
          <div class="pn"><h3>${tr("request.order")}</h3><ol style="padding-left:18px;color:var(--sub);line-height:2">
            ${payFirst
              ? html`<li>${tr("request.step_pay_first")}</li><li>${tr("request.step_upload_after", { kind: s.mediaType === "video" ? tr("request.perf_video") : s.mediaType === "audio" ? tr("request.perf_audio") : kind })}</li>`
              : html`<li>${tr("request.step_upload", { kind: s.mediaType === "video" ? tr("request.perf_video") : s.mediaType === "audio" ? tr("request.perf_audio") : kind })}</li><li>${byLength ? tr("request.step_pay_length") : tr("request.step_pay")}</li>`}<li>${tr("request.step_accept")}</li><li>${tr("request.step_confirm")}</li></ol></div>
        </div><aside class="stick"><div class="pn">
          ${hobbyOf ? html`<div class="chips" style="margin-bottom:14px"><a class="chip${hobbyPrice ? "" : " on"}" href="/request/${s.id}?t=${t.id}">${tr("request.normal_crit")} · ${won(s.priceKrw)}</a><a class="chip${hobbyPrice ? " on" : ""}" href="/request/${s.id}?t=${t.id}&a=hobby">${tr("request.hobby_crit")} · ${won(hobbyOf)}</a></div>` : ""}
          <dl class="kv"><dt>${title}</dt><dd>${won(repeat ? repeat.priceKrw : price)}</dd>${repeat ? html`<dt>${tr("request.repeat_discount", { pct: repeat.pct })}</dt><dd>−${won(repeat.discountKrw)}</dd>` : ""}<dt class="tot">${byLength ? tr("request.base_amount") : tr("request.pay_amount")}</dt><dd class="tot">${won(repeat ? repeat.amountKrw : price)}</dd></dl>
          ${byLength ? html`<p class="note" style="margin-top:8px">${tr("request.length_rule", { min: inc, price: won(per) })}</p>` : ""}
          <button type="button" class="b dk w" style="margin-top:20px" id="go">${payFirst ? tr("orders.208", { amount: won(repeat ? repeat.amountKrw : price) }) : tr("request.next_upload", { kind })}</button>
          <p class="note" style="margin-top:12px">${payFirst ? tr("request.after_pay_upload") : tr("request.after_upload")}</p>
        </div></aside></div></div>`;
    },
  );
  el.querySelector("#go")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!(await ensureAge())) return;
      const hobby = !data.repeat && query.a === "hobby" && data.expert.hobby?.priceByService?.[data.service.id] ? "hobby" : undefined;
      const { order } = await api.createOrder(data.service.id, { audience: hobby, repeatOfOrderId: data.repeat ? query.repeat : undefined });
      // 서버가 주문 때 정한 흐름을 따른다(영상 없이 먼저 결제하는 주문이면 바로 결제창)
      if (order.service?.payBeforeUpload) return void (await startPayment(order.id));
      go(`/orders/${order.id}/submit`);
    }),
  );
}
