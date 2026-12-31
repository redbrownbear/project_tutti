// 코멘트 결과(학생, 12.27 ⑭): 한 줄 흐름 — 진행 막대 → 지금 상황 + 확인 → 코멘트 노트 | 점수 · 한마디 → 내 질문 · 선생님 답 → 보완 요청 → 신청할 때 보낸 내용.
// 큰 악보 보기 화면은 없다. 코멘트 노트는 내려받기만(PDF · 이미지). viewer.js가 코멘트가 도착한 학생에게 이 화면을 보여 준다.
import { api } from "../api.js";
import { go } from "../router.js";
import { teacherName } from "../labels.js";
import { t as tr } from "../shared/i18n.js";
import { busy, confirmDialog, html, msText, toast } from "../shared/ui.js";
import { askEscalate, critState, findPayment, fixRequestDialog, flowBar, issueDialog, labels, md, mountReview, payMethodText, pieceTitle, rvBox } from "./order-buyer.js";
import { bindFold, boldText, classicaCard, pairAnswers, sentFold } from "./order-info.js";

const SCORE_KEYS = ["accuracy", "rhythm", "tone", "pedal", "interpretation"];

/** 코멘트가 도착한 학생인가 */
export const isBuyerResult = (order) => order.myRole !== "expert" && !!order.deliveredAt && ["feedback_completed", "completed"].includes(order.status);

export function buyerResultHtml({ s, order: o }) {
  const sub = tr("v17d.rs_sub", { name: teacherName(o.service?.expertDisplayName), service: o.service?.title ?? "", d: md(o.createdAt) });
  return html`<div class="wrap rs17"><div class="pgh"><a class="back" href="/orders">${tr("v15.nav_my_comments")}</a><div class="rvtg" id="rsTags"></div><h1>${pieceTitle(o, s)}</h1><p>${sub}</p></div>
    <div id="rsFlow"></div><div id="rsBody"></div><div id="rsSent"></div>${classicaCard()}</div>`;
}

/** 파일 내용을 내려받게 한다 */
function saveAs(href, name) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.target = "_blank";
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}

export async function mountBuyerResult(el, data, reload) {
  const { s, order: o } = data;
  // 리뷰 쓰기(?review): 이미 썼거나 확인할 수 없는 때(보완 답 · 운영팀을 기다리는 중)면 결과 화면을 그대로 보여 준다
  if (new URLSearchParams(location.search).has("review") && !o.review && (o.status === "completed" || !(o.opsReview || o.fixRequest?.status === "waiting"))) {
    const back = `/submissions/${s.id}`;
    return mountReview(el, o, back, async (v) => {
      if (o.status !== "completed") await api.completeOrder(o.id);
      await api.review(o.id, v);
      toast(tr(o.status === "completed" ? "orders.175" : "ov.confirmed"));
      go(back, { replace: true });
    });
  }
  const comments = data.comments ?? [];
  const pages = comments.filter((c) => c.attachment && c.pageNo).sort((a, b) => a.pageNo - b.pageNo);
  const texts = comments.filter((c) => !(c.attachment && c.pageNo)).sort((a, b) => (a.atMs ?? -1) - (b.atMs ?? -1));
  const name = teacherName(o.service?.expertDisplayName);
  const piece = pieceTitle(o, s);
  const fb = o.feedback;
  const rule = o.ratingRule ?? { max: 10 };
  const f = o.fixRequest;
  const waitingFix = f?.status === "waiting";
  const v = critState(o, { autoDays: data.autoDays });
  el.querySelector("#rsTags").innerHTML = String(html`${labels(v)}<span class="st ${v.chip[0]}">${v.chip[1]}</span>`);
  el.querySelector("#rsFlow").innerHTML = String(flowBar(v));
  const { pairs, loose, numbered } = pairAnswers(s, texts);
  const answer = (c) => html`<p class="a"><b>A</b>${c.targetType === "time" ? html`<span class="at">${msText(c.atMs)}</span>` : ""}${c.body ?? (c.voice ? tr("viewer.voice") : "")}</p>`;

  // 지금 상황 오른쪽: 확인 · 리뷰
  const act = () => {
    if (o.status === "completed") return o.review ? html`<p class="note">${tr("v17c.rs_thanks")}</p>` : html`<a class="b" href="/submissions/${s.id}?review">${tr("orders.168")}</a>`;
    if (o.opsReview || waitingFix) return "";
    return html`<button type="button" class="b dk" data-act="complete">${tr("ov.confirm_ok")}</button>${o.review || f ? "" : html`<a class="b" href="/submissions/${s.id}?review">${tr("ov.review_confirm")}</a>`}`;
  };
  const now = v.now ? boldText(v.now) : o.status === "completed" ? (o.review ? tr("w16c.after_done_review") : tr("w16c.after_done")) : waitingFix ? tr("w16c.after_wait_note") : "";
  const issue = o.issueReportedAt || o.status === "completed" || o.opsReview ? "" : html`<button type="button" class="lnk m" data-act="issue">${tr("v17d.rs_issue")}</button>`;
  // 보완 요청: 주고받은 내용이 있으면 그것, 없으면 보낼 수 있는지
  const fix = () => {
    if (f) return html`<section class="pn rvb">${rvBox(o)}</section>`;
    if (o.opsReview || o.status === "completed") return "";
    const box = (text, btn) => html`<section class="pn now"><div><h3>${tr("v17d.rs_fix_title")}</h3><p class="w17now">${text}</p></div><div class="ac">${btn}${issue}</div></section>`;
    if (o.fixRequestOpenUntil) return box(boldText(tr("v17d.rs_fix_body", { d: md(o.fixRequestOpenUntil) })), html`<button type="button" class="b" data-act="fixreq">${tr("orders.103")}</button>`);
    return box(tr("w16c.fix_over"), html`<a class="b" href="/help">${tr("ov.contact")}</a>`);
  };
  const hasRate = fb?.rating != null || !!fb?.headline;

  const bodyEl = el.querySelector("#rsBody");
  bodyEl.innerHTML = String(html`<section class="pn now"><div><h3>${tr("w16c.now_title")}</h3><p class="w17now">${now}</p></div><div class="ac">${act()}</div></section>
    <div class="${hasRate ? "g2" : ""}"><section class="pn nt"><h3>${tr("v17d.rs_note_title")}</h3>
      ${pages.length
        ? html`<div class="fl"><i aria-hidden="true">PDF</i><div><b>${tr("v17d.rs_note_name", { piece })}</b><small>${tr("v17d.rs_note_sub", { n: pages.length, d: md(f?.status === "resent" && f.resolvedAt ? f.resolvedAt : o.deliveredAt) })}</small></div></div>
          <p>${tr("v17d.rs_note_p", { name })}</p><div class="dl"><button type="button" class="b" data-act="pdf">${tr("v17d.rs_pdf")}</button><button type="button" class="b" data-act="images">${tr("v17d.rs_img")}</button></div>`
        : html`<p class="note" style="margin:0">${tr("w16c.vw_empty")}</p>`}</section>
      ${hasRate ? html`<section class="pn sc"><h3>${tr("w16c.rate_title")}</h3>
        ${fb.rating != null ? html`<div class="pt"><b>${fb.rating}</b><small>/ ${rule.max}</small></div>` : ""}${fb.headline ? html`<p>${fb.headline}</p>` : ""}
            ${fb.scores ? html`<dl class="kv" style="margin-top:14px">${SCORE_KEYS.filter((k) => fb.scores[k] != null).map((k) => html`<dt>${tr(`score.${k}`)}</dt><dd>${fb.scores[k]} / 100</dd>`)}</dl>` : ""}</section>` : ""}</div>
    <section class="pn"><h3>${tr("w16c.qa_title")}</h3>
      ${pairs.length || loose.length
        ? html`<ol class="qa">${pairs.map(({ q, a }, i) => html`<li><p class="q"><b>${pairs.length > 1 ? `Q${i + 1}` : "Q"}</b>${q}</p>${a ? answer(a) : numbered || !loose.length ? html`<p class="a no"><b>A</b>${tr("v17c.noans")}</p>` : ""}</li>`)}${loose.map((c) => html`<li>${answer(c)}</li>`)}</ol>`
        : html`<p class="note" style="margin:0">${tr("v17c.noq")}</p>`}</section>
    ${fix()}
    ${o.expertEmail ? html`<section class="pn now"><div><h3>${tr("v17e.mail_title")}</h3><p class="w17now">${tr("v17e.mail_body", { name })}</p></div><div class="ac"><a class="b" href="mailto:${o.expertEmail}">${o.expertEmail}</a></div></section>` : ""}`);

  const [all, pay] = await Promise.all([api.submissions(o.id).then((r) => r.submissions ?? []).catch(() => [s]), findPayment(o.id)]);
  o.payMethod = payMethodText(pay);
  el.querySelector("#rsSent").innerHTML = String(sentFold(o, all, piece, md, true));
  bindFold(el.querySelector("#rsSent"));

  bodyEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const run = {
      // 코멘트 노트: 서버가 쪽 이미지를 묶은 PDF 한 파일, 또는 쪽 이미지 그대로
      pdf: async () => {
        const url = URL.createObjectURL(await api.commentNotePdf(s.id));
        saveAs(url, `comment-note-${o.id.slice(0, 8)}.pdf`);
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      images: async () => {
        const urls = await Promise.all(pages.map((c) => api.mediaAccess(c.attachment.mediaId).then((a) => a.url)));
        urls.forEach((u, i) => setTimeout(() => saveAs(u, `comment-note-p${pages[i].pageNo}.jpg`), i * 400));
      },
      complete: async () => {
        if (!(await confirmDialog({ title: tr("ov.confirm_title"), body: tr("ov.confirm_body"), ok: tr("ov.confirm_ok") }))) return;
        await api.completeOrder(o.id);
        toast(tr("ov.confirmed"));
        reload();
      },
      fixreq: async () => {
        const v = await fixRequestDialog(pages.length);
        if (!v) return;
        await api.fixRequest(o.id, v);
        toast(tr("orders.098"));
        reload();
      },
      fixescalate: async () => {
        if (await askEscalate(o)) reload();
      },
      issue: async () => {
        const reason = await issueDialog();
        if (!reason) return;
        await api.reportFeedback(o.id, reason);
        toast(tr("orders.180"));
        reload();
      },
    }[b.dataset.act];
    if (run) busy(b, run);
  });
}
