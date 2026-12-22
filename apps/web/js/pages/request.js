// 코멘트 신청 — 시안 v16: 「신청하기」를 누르면 바로 올리기 화면으로 간다(주문은 여기서 만들고, 같은 상품의 결제 전 주문이 있으면 그것을 이어 쓴다).
// 거래가 닫혀 있거나, 먼저 결제하는 정책이거나, 주문을 만들지 못하면 아래 확인 화면을 보여 준다.
// 서버 흐름: 주문(pending_payment) → 결제 확인(paid → waiting_submission) → 자료 제출(submitted).
import { closedButton, tradeOpen } from "../trade.js";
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
      const [{ expert }, { services }, open] = await Promise.all([api.expert(query.t), api.expertServices(query.t), tradeOpen()]);
      const service = services.find((s) => s.id === params.serviceId);
      // 바로 올리기 화면으로: 결제 전 주문을 이어 쓰거나 새로 만든다. 나이 확인을 마치지 않았으면 선생님 화면으로 돌아간다
      if (open && service && expert.policies?.crit_upload_before_pay !== false && !query.confirm) {
        if (!(await ensureAge())) return go(`/teachers/${expert.id}`, { replace: true }), { moved: true };
        try {
          const mine = await api.orders({ role: "buyer", limit: 50 }).then((r) => r.orders ?? [], () => []);
          const order = mine.find((o) => o.serviceId === service.id && o.status === "pending_payment") ?? (await api.createOrder(service.id)).order;
          if (!order.service?.payBeforeUpload) return go(`/orders/${order.id}/submit`, { replace: true }), { moved: true };
        } catch {
          /* 주문을 만들지 못하면 확인 화면에서 다시 시도한다(사유는 그때 보여 준다) */
        }
      }
      return { open, expert, service };
    },
    ({ expert: t, service: s, open, moved }) => {
      if (moved) return null;
      if (!s) return html`<div class="wrap pgh">${state.empty(tr("request.unavailable"), tr("request.unavailable_sub"), html`<a class="b" href="/teachers/${query.t}">${tr("request.teacher_profile")}</a>`)}</div>`;
      const name = t.displayName || tr("common.teacher");
      // 코멘트 금액은 상품 가격 하나(취미 코멘트 별도 가격은 2026-12-16에 없앰)
      const price = s.priceKrw;
      const title = s.title;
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
          <div class="pn"><h3>${tr("request.product")}</h3><dl class="kv"><dt>${tr("common.teacher")}</dt><dd>${name}</dd><dt>${tr("request.product")}</dt><dd>${title}</dd><dt>${tr("request.field")}</dt><dd>${td(s.category?.name) ?? "—"}</dd><dt>${tr("request.upload_kind")}</dt><dd>${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</dd></dl>
          ${s.description ? html`<p class="sub" style="margin-top:16px;white-space:pre-line">${s.description}</p>` : ""}
          ${s.mediaType === "video" || s.mediaType === "audio" ? html`<p class="note" style="margin-top:16px"><b>${s.mediaType === "audio" ? tr("request.one_piece_audio") : tr("request.one_piece_video")}</b> ${tr("request.one_piece_body")}</p>` : ""}</div>
          <div class="pn"><h3>${tr("request.order")}</h3><ol style="padding-left:18px;color:var(--sub);line-height:2">
            ${payFirst
              ? html`<li>${tr("request.step_pay_first")}</li><li>${tr("request.step_upload_after", { kind: s.mediaType === "video" ? tr("request.perf_video") : s.mediaType === "audio" ? tr("request.perf_audio") : kind })}</li>`
              : html`<li>${tr("request.step_upload", { kind: s.mediaType === "video" ? tr("request.perf_video") : s.mediaType === "audio" ? tr("request.perf_audio") : kind })}</li><li>${byLength ? tr("request.step_pay_length") : tr("request.step_pay")}</li>`}<li>${tr("request.step_accept")}</li><li>${tr("request.step_confirm")}</li></ol></div>
        </div><aside class="stick"><div class="pn">
          <dl class="kv"><dt>${title}</dt><dd>${won(price)}</dd><dt class="tot">${byLength ? tr("request.base_amount") : tr("request.pay_amount")}</dt><dd class="tot">${won(price)}</dd></dl>
          ${byLength ? html`<p class="note" style="margin-top:8px">${tr("request.length_rule", { min: inc, price: won(per) })}</p>` : ""}
          <div style="margin-top:20px">${open ? html`<button type="button" class="b dk w" id="go">${payFirst ? tr("orders.208", { amount: won(price) }) : tr("request.next_upload", { kind })}</button>` : closedButton("b dk w")}</div>
          <p class="note" style="margin-top:12px">${payFirst ? tr("request.after_pay_upload") : tr("request.after_upload")}</p>
        </div></aside></div></div>`;
    },
  );
  el.querySelector("#go")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!(await ensureAge())) return;
      const { order } = await api.createOrder(data.service.id);
      // 서버가 주문 때 정한 흐름을 따른다(영상 없이 먼저 결제하는 주문이면 바로 결제창)
      if (order.service?.payBeforeUpload) return void (await startPayment(order.id));
      go(`/orders/${order.id}/submit`);
    }),
  );
}
