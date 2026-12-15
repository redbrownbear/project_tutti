// 선생님 프로필 — 공개 프로필 · 숫자(누적 코멘트 · 평점 · 평균 회신) · 서비스 안내 · 커리큘럼 · 수업하는 나이 · 취미 카드
// · 경력(확인된 서류 · 학교) · 소개 영상 · 코멘트 상품 · 1:1 레슨 예약 · 악보 판매 · 리뷰.
// 안내 문구 속 숫자(마감 · 취소 · 입장 시간 등)는 서버 정책값(expert.policies)으로만 그린다 — 값이 없으면 그 줄을 숨긴다.
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { credentialsView, mediaView } from "./credentials.js";
import { NOTE_KIND } from "./notes.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, toast, view, won } from "../shared/ui.js";
import { go } from "../router.js";
import { bookingDialog } from "../lesson-ui.js";
import { startPayment } from "../pay-flow.js";
import { ensureAge } from "../login-flow.js";
// 이 파일은 선생님 정보를 t라는 이름으로 쓰고 있어 문구 함수는 tr로 들여온다
import { t as tr, td } from "../shared/i18n.js";
import { isProfessor, pic } from "./v6-parts.js";

export async function teacherPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }] = await Promise.all([api.expert(params.id), api.expertServices(params.id)]);
      return { expert, services };
    },
    ({ expert: t, services: all }) => {
      const services = all.filter((s) => s.kind !== "lesson");
      const lessons = all.filter((s) => s.kind === "lesson");
      const name = t.displayName || tr("home.no_name");
      const st = t.stats ?? {};
      const cats = (t.categories ?? []).map((c) => td(c.name));
      const prices = [
        ...services.map((s) => s.priceKrw),
        ...lessons.flatMap((s) => [s.lessonOptions?.online?.priceKrw, s.lessonOptions?.offline?.priceKrw]),
      ].filter((n) => typeof n === "number" && n > 0);
      const from = prices.length ? Math.min(...prices) : null;
      const modes = [
        services.length ? tr("teacher.v6_mode_comment") : null,
        lessons.some((s) => s.lessonOptions?.online) ? tr("method.online") : null,
        lessons.some((s) => s.lessonOptions?.offline) ? tr("method.offline") : null,
      ].filter(Boolean);
      const region = t.offlineRegion?.sido ? `${td(t.offlineRegion.sido)}${t.offlineRegion.sigungu ? ` ${t.offlineRegion.sigungu}` : ""}` : "";
      const sm = [isProfessor(t) ? tr("teacher.chip_professor") : "", region, cats.join(" · ")].filter(Boolean).join(" · ");
      const label = t.careerLine || cats[0] || "";
      const hl = highlights(t);
      const creds = credChips(t);
      const bio = (t.bio ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      const sections = [
        (hl.length || creds.length || t.teachingStyle) && ["hl", tr("teacher.v6_highlight")],
        ["ab", tr("teacher.v6_about")],
        ["sv", tr("teacher.service_guide")],
        ["pp", tr("teacher.v6_products")],
        ["rv", tr("teacher.v6_reviews")],
        ["vd", tr("teacher.v6_video")],
        ["nt", tr("teacher.sheet_sales")],
        ["cr", tr("teacher.creds")],
      ].filter(Boolean);
      return html`<div class="w5F tpv6"><div class="fpr"><div class="cv"></div><div class="shade"></div><div class="fin">
        ${label ? html`<span class="lbp">${label}</span>` : ""}
        <div class="id"><span class="av">${pic(t)}</span><div>
          <h1>${name}${t.verified ? html` <span class="vf" title="${tr("teacher.verified")}">✓</span>` : ""}</h1>
          ${t.headline ? html`<p class="tl">${t.headline}</p>` : ""}
          ${sm ? html`<p class="sm">${sm}</p>` : ""}
          ${headChips(t)}
        </div></div>
        <div class="kp">
          <div><i>★</i><span><small>${tr("teacher.v6_kp_reviews")}</small><b>${st.reviewCount ? `${Number(st.averageStars ?? 0).toFixed(1)} (${st.reviewCount})` : "—"}</b></span></div>
          <div><i class="o">₩</i><span><small>${tr("teacher.v6_kp_from")}</small><b>${from != null ? won(from) : "—"}</b></span></div>
          <div><i class="p">♪</i><span><small>${tr("teacher.total_comments")}</small><b>${st.commentCount ?? 0}</b></span></div>
          <div><i class="g">◷</i><span><small>${tr("teacher.avg_reply")}</small><b>${replyText(st.replyAvgHours)}</b></span></div>
        </div>
        ${modes.length ? html`<div class="kp2"><i class="g">◎</i><span><small>${tr("teacher.v6_kp_modes")}</small><b class="lw">${modes.map((m) => html`<em>${m}</em>`)}</b></span></div>` : ""}
        <div class="bt"><button type="button" class="fbt or" data-fsc="pp">${tr("teacher.v6_products")}</button><button type="button" class="fbt dk" data-fsc="rv">${tr("teacher.v6_reviews")}</button><button type="button" class="fbt dk" id="fav">${tr("teacher.fav")}</button></div>
        <p class="vn">${tr("teacher.verified_only")}${t.anonymous ? ` ${tr("teacher.anonymous_note")}` : ""}</p>
      </div></div>
      <div class="fin fpb"><aside class="sn">${sections.map(([k, n], i) => html`<button type="button" class="${i === 0 ? "on" : ""}" data-fsc="${k}">${n}</button>`)}</aside><div class="mc">
        <div id="own"></div>
        ${sections.some(([k]) => k === "hl") ? html`<section id="fs-hl" class="hls">
          ${creds.length ? html`<h6>${tr("teacher.v6_cred")}</h6><div class="spc lt">${creds.map((c) => html`<span>${c}</span>`)}</div>` : ""}
          ${hl.length ? html`<h6>${tr("teacher.v6_highlight")}</h6><ul class="hlg">${hl.map((v) => html`<li>${v}</li>`)}</ul>` : ""}
          ${t.teachingStyle ? html`<h6>${tr("teacher.teaching_style")}</h6><p style="white-space:pre-line">${t.teachingStyle}</p>` : ""}
        </section>` : ""}
        <section id="fs-ab"><h2>${tr("teacher.v6_about")}</h2>
          ${bio.length ? html`<div class="abt">${bio.map((p) => html`<p style="white-space:pre-line">${p}</p>`)}</div><button type="button" class="more" data-abx hidden>${tr("teacher.v6_more")}</button>` : html`<p class="sub">${tr("teacher.no_bio")}</p>`}
          ${(t.specialties ?? []).length ? html`<h6>${tr("teacher.v6_specialty")}</h6><div class="spc">${t.specialties.map((s) => html`<span>${td(s)}</span>`)}</div>` : ""}
          ${t.teachAges?.length ? html`<h6>${tr("teacher.teach_ages")}</h6>${agesView(t.teachAges)}` : ""}
          ${t.curriculum ? curriculumView(t.curriculum) : ""}
          ${hobbyCard(t)}
        </section>
        <section id="fs-sv"><h2>${tr("teacher.service_guide")}</h2><div id="guide"></div>
          <div class="alert" style="margin-top:16px"><b>${tr("teacher.cancel_refund")}</b><p style="margin-top:4px">${tr("teacher.refund_rule", { period: hoursText(typeof t.policies?.lesson_free_cancel_hours === "number" ? t.policies.lesson_free_cancel_hours : 72) })}</p></div></section>
        <section id="fs-pp"><div class="ph2"><h2>${tr("teacher.v6_products")}</h2></div>
          ${services.map(
            (s) => html`<div class="pk"><div class="t"><h3>${s.title}</h3><span>◷ ${tr("teacher.v6_mode_comment")}</span></div>
              <ul>${s.description ? html`<li>${s.description}</li>` : ""}<li>${[td(s.category?.name), tr("teacher.upload_kind", { kind: MEDIA_TYPE[s.mediaType] ?? s.mediaType })].filter(Boolean).join(" · ")}</li>
              ${s.perMinuteKrw && typeof t.policies?.crit_included_minutes === "number" ? html`<li>${tr("teacher.per_minute", { min: t.policies.crit_included_minutes, price: won(s.perMinuteKrw) })}</li>` : ""}</ul>
              <div class="f"><div><b>${won(s.priceKrw)}</b><small>${tr("teacher.v6_once")}</small></div><span>
                ${t.hobby?.priceByService?.[s.id] ? html`<a class="fbt ol" data-crit href="/request/${s.id}?t=${t.id}&a=hobby">${tr("teacher.hobby_crit", { price: won(t.hobby.priceByService[s.id]) })}</a>` : ""}
                <a class="fbt or" data-crit href="/request/${s.id}?t=${t.id}">${tr("teacher.get_feedback")}</a></span></div></div>`,
          )}
          <div id="lesson"></div>
          ${!services.length && !lessons.length ? html`<p class="nr">${tr("teacher.no_products")}</p>` : ""}
        </section>
        <section id="fs-rv"><h2>${tr("teacher.v6_reviews")}</h2><div id="reviews"></div></section>
        <section id="fs-vd"><h2>${tr("teacher.v6_video")}</h2><div id="media"></div></section>
        <section id="fs-nt"><h2>${tr("teacher.sheet_sales")} <small class="note">${tr("teacher.sheet_sales_hint")}</small></h2><div id="notes"></div></section>
        <section id="fs-cr"><h2>${tr("teacher.creds")}</h2>${careerPanel(t)}<div id="creds"></div>
          <p class="rp"><button type="button" class="lnk" id="rep">${tr("teacher.report")}</button></p></section>
      </div></div></div>`;
    },
  );
  if (!data) return;
  bindProfileNav(el);
  // 내 프로필이면 신청 · 찜 · 신고 버튼을 숨긴다(QA L-14). 보이는 모습은 그대로 확인할 수 있다
  await whenReady();
  if (session.expert?.id && session.expert.id === params.id) {
    el.classList.add("own-profile");
    el.querySelector("#own").innerHTML = String(html`<p class="note" style="margin-bottom:24px">${tr("teacher.own_profile")}</p>`);
  }
  view(el.querySelector("#creds"), () => api.expertCredentials(params.id), (c) => {
    // 영상이 없으면 영상 칸과 왼쪽 메뉴 줄을 숨긴다
    if (!c.media?.length) hideSection(el, "vd");
    else el.querySelector("#media").innerHTML = String(mediaView(c.media));
    return credentialsView(c);
  });
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), ({ reviews, summary }) => reviewsView(reviews, summary));
  const lessonSvcs = data.services.filter((s) => s.kind === "lesson");
  const lessonEl = el.querySelector("#lesson");
  lessonEl.innerHTML = String(
    lessonSvcs.length
      ? html`${lessonSvcs.map((s) => {
          const o = s.lessonOptions;
          const ps = [o.online?.priceKrw, o.offline?.priceKrw].filter((n) => typeof n === "number");
          return html`<div class="pk"><div class="t"><h3>${s.title}</h3><span>◷ ${tr("unit.minutes", { n: o.durationMin })}</span></div>
            <ul>${o.offline ? html`<li>${tr("method.offline")} ${won(o.offline.priceKrw)}${o.offline.location ? ` · ${o.offline.location}` : ""}</li>` : ""}
            ${o.online ? html`<li>${tr("method.online")} ${won(o.online.priceKrw)}</li>` : ""}
            ${o.weekdays?.length ? html`<li>${o.weekdays.map((d) => tr("date.weekdays_sun").split(",")[d]).join(tr("date.weekday_join"))}${o.timeNote ? ` · ${o.timeNote}` : ""}</li>` : o.timeNote ? html`<li>${o.timeNote}</li>` : ""}</ul>
            <div class="f"><div><b>${ps.length ? won(Math.min(...ps)) : ""}</b><small>${tr("teacher.lesson_note")}</small></div><span><button type="button" class="fbt or" data-book="${s.id}">${tr("teacher.pick_time")}</button></span></div></div>`;
        })}`
      : "",
  );
  lessonEl.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-book]");
    if (!b) return;
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    const s = lessonSvcs.find((x) => x.id === b.dataset.book);
    if (!(await ensureAge())) return;
    const v = await bookingDialog(params.id, s, b.dataset.mode);
    if (!v) return;
    busy(b, async () => {
      const { order } = await api.createLessonOrder(s.id, v);
      // 먼저 결제 → 선생님 수락(2026-12-12 회의). 예전 흐름(확정 대기)이면 주문 화면으로
      if (order.status === "pending_payment") {
        toast(tr("teacher.pay_then_request"));
        await startPayment(order.id);
        return;
      }
      toast(tr("teacher.requested"));
      go(`/orders/${order.id}`);
    });
  });
  view(el.querySelector("#notes"), () => api.notes({ expertId: params.id }), ({ notes }) =>
    notes.length
      ? html`<div class="lst">${notes.map((n) => html`<a href="/notes/${n.id}"><span class="st m">${NOTE_KIND[n.kind] ?? tr("teacher.sheet")}</span><div class="gr"><b>${n.title}</b><small>${n.composer ? `${n.composer} · ` : ""}${tr("teacher.note_pages", { n: n.pageCount, preview: n.previewPages.length })}</small></div><b>${won(n.priceKrw)}</b><span class="chev"></span></a>`)}</div>
        <p class="note" style="margin-top:8px">${tr("teacher.sheet_refund")}</p>`
      : (hideSection(el, "nt"), ""),
  );
  renderGuide(el.querySelector("#guide"), data.expert, data.services);
  // 접수 멈춤 · 이번 주 마감이면 '코멘트 받기'를 막는다
  api.expertIntake(params.id).then((i) => {
    if (i.accepting) return;
    for (const a of el.querySelectorAll("[data-crit]")) {
      const span = document.createElement("span");
      span.className = "fbt dk";
      span.setAttribute("aria-disabled", "true");
      span.style.opacity = ".5";
      span.textContent = i.paused ? tr("teacher.paused") : tr("teacher.week_full");
      a.replaceWith(span);
    }
  }).catch(() => {});
  // 찜: 로그인했으면 지금 상태를 받아 버튼에 보여 주고, 누르면 바꾼다
  const favBtn = el.querySelector("#fav");
  let fav = false;
  const drawFav = () => (favBtn.textContent = fav ? `♥ ${tr("teacher.faved")}` : `♡ ${tr("teacher.fav")}`);
  await whenReady();
  if (session.user) api.favoriteIds().then(({ ids }) => ((fav = ids.includes(params.id)), drawFav())).catch(() => {});
  favBtn.addEventListener("click", (e) => {
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    busy(e.currentTarget, async () => {
      await api.setFavorite(params.id, !fav);
      fav = !fav;
      drawFav();
      toast(fav ? tr("teacher.fav_done") : tr("teacher.unfav_done"));
    });
  });
  el.querySelector("#rep").addEventListener("click", async (e) => {
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    const v = await confirmDialog({
      title: tr("teacher.report_title"),
      body: tr("teacher.report_body"),
      fields: [
        { key: "reason", label: tr("teacher.reason"), type: "select", options: [["허위 경력", tr("teacher.report_fake")], ["부적절한 소개 · 영상", tr("teacher.report_inappropriate")], ["외부 거래 유도", tr("teacher.report_offsite")], ["기타", tr("media.other")]], value: "허위 경력" },
        { key: "detail", label: tr("teacher.detail_optional"), type: "textarea" },
      ],
      ok: tr("teacher.report"),
      danger: true,
    });
    if (!v) return;
    busy(e.currentTarget, async () => {
      await api.report({ targetType: "expert", targetId: params.id, reason: v.reason, ...(v.detail?.trim() ? { detail: v.detail.trim() } : {}) });
      toast(tr("teacher.report_done"));
    });
  });
}

const AGES = [["kid", tr("teacher.age_kid")], ["ele", tr("teacher.age_ele")], ["teen", tr("teacher.age_teen")], ["adult", tr("teacher.age_adult")]];

function replyText(h) {
  if (h == null) return "—";
  return h < 24 ? tr("unit.hours", { n: Math.max(1, Math.round(h)) }) : tr("unit.days", { n: Math.round(h / 24) });
}
/** 시간(정책값) → "3일" / "36시간" */
function hoursText(h) {
  return h >= 24 && h % 24 === 0 ? tr("unit.days", { n: h / 24 }) : tr("unit.hours", { n: h });
}

function agesView(ages) {
  return html`<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;text-align:center">${AGES.map(
    ([k, label]) => html`<div style="border:1px solid var(--line2);padding:10px 4px;${ages.includes(k) ? "" : "color:var(--mute)"}">${ages.includes(k) ? "✓ " : ""}${label}</div>`,
  )}</div>${ages.includes("kid") ? "" : html`<p class="note" style="margin-top:8px">${tr("teacher.no_kids")}</p>`}`;
}

function curriculumView(c) {
  return html`<div class="pn"><h3>${tr("teacher.curriculum")}</h3><p><b>${c.title}</b></p>${c.description ? html`<p class="sub" style="margin-top:6px;white-space:pre-line">${c.description}</p>` : ""}
    ${c.steps?.length ? html`<dl class="kv" style="grid-template-columns:auto 1fr;margin-top:12px">${c.steps.map((x) => html`<dt>${x.period}</dt><dd style="text-align:left">${x.content}</dd>`)}</dl>` : ""}</div>`;
}

const HOBBY_ITEM = { years: tr("teacher.hobby_years"), songs: tr("teacher.hobby_songs"), time: tr("teacher.hobby_time"), reviewWords: tr("teacher.hobby_words") };
function hobbyCard(t) {
  if (!t.hobby) return "";
  const c = t.hobbyCard ?? {};
  const value = (k) => (k === "reviewWords" ? t.hobby.reviewWords.join(" · ") : c[k]);
  const items = (c.show ?? []).filter((k) => value(k));
  return html`<div class="pn" style="border-color:var(--aul)"><h3>${tr("teacher.for_hobby")}${t.hobby.fromPriceKrw ? html` <small class="note">${tr("teacher.hobby_from", { price: won(t.hobby.fromPriceKrw) })}</small>` : ""}</h3>
    ${c.message ? html`<p class="quote">“${c.message}”</p>` : ""}
    ${items.length ? html`<dl class="kv" style="grid-template-columns:auto 1fr;margin-top:10px">${items.map((k) => html`<dt>${HOBBY_ITEM[k]}</dt><dd style="text-align:left">${value(k)}</dd>`)}</dl>` : ""}</div>`;
}

/** 서비스 안내 3종(연주 코멘트 / 온라인 레슨 / 대면 레슨). 상품이 없는 탭은 숨긴다 */
function renderGuide(box, t, services) {
  const p = t.policies ?? {};
  const crit = services.filter((s) => s.kind === "crit");
  const lessons = services.filter((s) => s.kind === "lesson");
  const minOf = (xs) => (xs.length ? Math.min(...xs) : null);
  const online = lessons.filter((s) => s.lessonOptions?.online);
  const offline = lessons.filter((s) => s.lessonOptions?.offline);
  const cancel = typeof p.lesson_free_cancel_hours === "number" ? tr("teacher.cancel_rule", { period: hoursText(p.lesson_free_cancel_hours) }) : null;
  const tabs = [
    crit.length && {
      key: "comment",
      name: tr("teacher.crit_name"),
      price: minOf(crit.map((s) => s.priceKrw)),
      line: tr("teacher.crit_line"),
      steps: [tr("teacher.crit_step1"), tr("teacher.crit_step2"), tr("teacher.crit_step3")],
      gets: [tr("teacher.crit_get1"), tr("teacher.crit_get2"), tr("teacher.crit_get3")],
      rules: [
        typeof p.order_feedback_deadline_hours === "number" ? [tr("step.arrived"), tr("teacher.rule_arrive", { period: hoursText(p.order_feedback_deadline_hours) })] : null,
        typeof p.crit_included_minutes === "number" && crit.some((s) => s.perMinuteKrw) ? [tr("teacher.rule_length_k"), tr("teacher.rule_length", { min: p.crit_included_minutes })] : null,
        typeof p.order_followup_days === "number" ? [tr("teacher.rule_followup_k"), tr("teacher.rule_followup", { n: p.order_followup_days })] : null,
        typeof p.order_auto_confirm_days === "number" ? [tr("step.confirmed"), tr("teacher.rule_confirm", { n: p.order_auto_confirm_days })] : null,
      ],
      cta: html`<a class="b dk" data-crit href="/request/${crit[0]?.id}?t=${t.id}">${tr("teacher.crit_cta")}</a>`,
    },
    online.length && {
      key: "online",
      name: tr("teacher.online_name"),
      price: minOf(online.map((s) => s.lessonOptions.online.priceKrw)),
      line: tr("teacher.online_line"),
      steps: [tr("teacher.book_step1"), tr("teacher.book_step2"), typeof p.lesson_room_open_before_min === "number" ? tr("teacher.enter_before", { min: p.lesson_room_open_before_min }) : tr("teacher.enter_on_time")],
      gets: [tr("teacher.online_get1"), tr("teacher.online_get2")],
      rules: [[tr("teacher.rule_time_k"), tr("teacher.rule_time_online")], cancel ? [tr("teacher.rule_cancel_k"), cancel] : null],
      cta: html`<button type="button" class="b dk" data-guide-book="${online[0].id}" data-mode="online">${tr("teacher.online_cta")}</button>`,
    },
    offline.length && {
      key: "offline",
      name: tr("teacher.offline_name"),
      price: minOf(offline.map((s) => s.lessonOptions.offline.priceKrw)),
      line: tr("teacher.offline_line"),
      steps: [tr("teacher.book_step1"), tr("teacher.book_step2"), tr("teacher.offline_step3")],
      gets: [tr("teacher.offline_get1")],
      rules: [
        [tr("teacher.rule_place_k"), [t.offlineRegion ? `${td(t.offlineRegion.sido)}${t.offlineRegion.sigungu ? ` ${t.offlineRegion.sigungu}` : ""}` : "", offline[0].lessonOptions.offline.location].filter(Boolean).join(" · ")],
        [tr("teacher.rule_time_k"), tr("teacher.rule_time_kst")],
        cancel ? [tr("teacher.rule_cancel_k"), cancel] : null,
      ],
      cta: html`<button type="button" class="b dk" data-guide-book="${offline[0].id}" data-mode="offline">${tr("teacher.offline_cta")}</button>`,
    },
  ].filter(Boolean);
  if (!tabs.length) return void (box.innerHTML = String(html`<p class="sub">${tr("teacher.no_services")}</p>`));
  let cur = tabs[0].key;
  const draw = () => {
    const tb = tabs.find((x) => x.key === cur);
    box.innerHTML = String(html`<div class="gtabs" role="tablist">${tabs.map((x) => html`<button type="button" data-tab="${x.key}" class="${x.key === cur ? "on" : ""}">${x.name}${x.price != null ? ` · ${won(x.price)}` : ""}</button>`)}</div>
      <p>${tb.line}</p>
      <h4 style="margin:14px 0 6px">${tr("teacher.how_it_goes")}</h4><ol style="padding-left:18px;color:var(--sub);line-height:1.9">${tb.steps.map((x) => html`<li>${x}</li>`)}</ol>
      <h4 style="margin:14px 0 6px">${tr("teacher.what_you_get")}</h4><ul style="padding-left:18px;color:var(--sub);line-height:1.9">${tb.gets.map((x) => html`<li>${x}</li>`)}</ul>
      ${tb.rules.filter(Boolean).length ? html`<dl class="kv" style="grid-template-columns:auto 1fr;margin-top:12px">${tb.rules.filter(Boolean).map(([k, v]) => html`<dt>${k}</dt><dd style="text-align:left">${v}</dd>`)}</dl>` : ""}
      <p style="margin-top:14px">${tb.cta}</p>`);
  };
  draw();
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) {
      cur = b.dataset.tab;
      draw();
      return;
    }
    // 레슨 예약은 오른쪽 레슨 칸의 예약 버튼과 같은 흐름을 쓴다
    const g = e.target.closest("[data-guide-book]");
    if (!g) return;
    const btn = document.querySelector(`[data-book="${g.dataset.guideBook}"]`);
    if (!btn) return;
    // 안내에서 고른 방식(대면 · 온라인)으로 예약 창을 연다
    btn.dataset.mode = g.dataset.mode ?? "";
    btn.click();
    delete btn.dataset.mode;
  });
}

const TEACH_ROLE = { full: tr("role.full"), assoc: tr("role.assoc"), adjunct: tr("role.adjunct"), lecturer: tr("role.lecturer"), arts_school: tr("role.arts_school") };
const DEGREE = { hs: tr("degree.hs"), un: tr("degree.un"), ms: tr("degree.ms"), dr: tr("degree.dr") };

/** 프로필 v13 머리 칩: 현직 교수 · 현역 연주자 · 심사위원 경력 */
function headChips(t) {
  const c = t.career ?? {};
  const chips = [];
  if (t.professorType === "professor" || (c.teaching ?? []).some((x) => x.role === "full" || x.role === "assoc")) chips.push(tr("teacher.chip_professor"));
  if ((c.performing ?? []).length) chips.push(tr("filter.career_performer"));
  if ((c.judging ?? []).length) chips.push(tr("teacher.chip_judge"));
  for (const sp of t.specialties ?? []) chips.push(`#${td(sp)}`);
  return chips.length ? html`<p class="chips" style="margin-top:10px">${chips.map((x) => html`<span class="chip">${x}</span>`)}</p>` : "";
}

/** 학력(고등학교 → 대학 → 대학원) · 출강 · 수상 · 심사 · 연주 활동 · 매니지먼트 */
function careerPanel(t) {
  const c = t.career;
  if (!c) return "";
  const order = { hs: 0, un: 1, ms: 2, dr: 3 };
  const edu = [...(c.education ?? [])].sort((a, b) => order[a.level] - order[b.level]);
  const rows = [];
  if (edu.length) rows.push(html`<dt>${tr("teacher.education")}</dt><dd>${edu.map((e) => html`<div>${e.school}${e.major ? ` · ${e.major}` : ""} <small class="note">${DEGREE[e.level]}${e.status === "enrolled" ? ` ${tr("teacher.enrolled")}` : e.status === "completed" ? ` ${tr("teacher.completed_course")}` : ""}</small></div>`)}</dd>`);
  if ((c.teaching ?? []).length) rows.push(html`<dt>${tr("home.row_teaching")}</dt><dd>${c.teaching.map((x) => html`<div>${x.school} <small class="note">${TEACH_ROLE[x.role] ?? ""}</small></div>`)}</dd>`);
  if ((c.awards ?? []).length) rows.push(html`<dt>${tr("home.row_awards")}</dt><dd>${c.awards.map((x) => html`<div>${x.title}${x.intl ? html` <span class="st k">${tr("teacher.intl")}</span>` : ""}</div>`)}</dd>`);
  if ((c.judging ?? []).length) rows.push(html`<dt>${tr("teacher.judging")}</dt><dd>${c.judging.map((x) => html`<div>${x}</div>`)}</dd>`);
  if ((c.performing ?? []).length) rows.push(html`<dt>${tr("teacher.performing")}</dt><dd>${c.performing.map((x) => html`<div>${x}</div>`)}</dd>`);
  if (c.management) rows.push(html`<dt>${tr("teacher.management")}</dt><dd>${c.management}</dd>`);
  if (!rows.length) return "";
  return html`<div class="pn"><h3>${tr("teacher.profile")} ${c.degree ? html`<small>${tr("teacher.final_degree", { degree: DEGREE[c.degree] })}</small>` : ""}</h3><dl class="kv">${rows}</dl></div>`;
}

/** 하이라이트(실제 입력된 경력만): 수상 · 출강 · 심사 · 연주 · 매니지먼트 · 레슨링크 코멘트 수 */
function highlights(t) {
  const c = t.career ?? {};
  const out = [];
  for (const x of c.awards ?? []) out.push(x.title);
  for (const x of c.teaching ?? []) out.push([x.school, TEACH_ROLE[x.role]].filter(Boolean).join(" "));
  for (const x of c.judging ?? []) out.push(x);
  for (const x of c.performing ?? []) out.push(x);
  if (c.management) out.push(c.management);
  if (t.stats?.commentCount) out.push(tr("teacher.v6_hl_comments", { n: t.stats.commentCount }));
  return out.filter(Boolean).slice(0, 8);
}

/** 자격 · 학력 칩: 학력(높은 학위부터) */
function credChips(t) {
  const order = { dr: 0, ms: 1, un: 2, hs: 3 };
  return [...(t.career?.education ?? [])]
    .sort((a, b) => order[a.level] - order[b.level])
    .map((e) => [e.school, e.major, DEGREE[e.level]].filter(Boolean).join(" "));
}

/** 후기: 평균 · 별점 분포(받아 온 후기가 전부일 때만) · 후기 줄 */
function reviewsView(reviews, summary) {
  if (!reviews.length)
    return html`<p class="nr">${tr("teacher.no_reviews")}${summary.completedCount ? ` ${tr("teacher.done_count", { n: summary.completedCount })}` : ""}</p>`;
  const all = reviews.length === summary.reviewCount;
  const dist = [5, 4, 3, 2, 1].map((n) => [n, Math.round((reviews.filter((r) => r.stars === n).length / reviews.length) * 100)]);
  const stars = (n) => `${"★".repeat(n)}${"☆".repeat(5 - n)}`;
  return html`<div class="rs${all ? "" : " one"}"><div class="ra"><b>${summary.averageStars ?? "-"} <small>/ 5</small></b><span class="srs">${stars(Math.round(summary.averageStars ?? 0))}</span><small>${tr("teacher.v6_review_basis", { n: summary.reviewCount })}</small></div>
    ${all ? html`<div class="rb"><small>${tr("teacher.v6_all_rating")}</small>${dist.map(([n, p]) => html`<div><span>${n}</span><i><em style="width:${p}%"></em></i></div>`)}</div>` : ""}</div>
    ${reviews.map(
      (r) => html`<div class="rr"><span class="srs">${stars(r.stars)}</span>
        ${r.tags.length ? html`<p class="chips" style="margin:8px 0 0">${r.tags.map((x) => html`<span class="chip">${x}</span>`)}</p>` : ""}
        ${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}
        <div class="who"><span class="av0">${(r.author ?? "?")[0]}</span><span><b>${r.author ?? tr("teacher.deleted_member")}</b><small>${dateText(r.createdAt)} · ${r.serviceTitle}</small></span></div></div>`,
    )}`;
}

function hideSection(el, key) {
  el.querySelector(`#fs-${key}`)?.remove();
  el.querySelector(`.sn [data-fsc="${key}"]`)?.remove();
}

/** 왼쪽 메뉴 · 머리 버튼(data-fsc) → 그 칸으로 스크롤, 스크롤 위치에 따라 메뉴 불 켜기, 소개 '더 보기' */
function bindProfileNav(el) {
  const root = el.querySelector(".tpv6");
  if (!root) return;
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fsc]");
    if (b) {
      const sec = root.querySelector(`#fs-${b.dataset.fsc}`);
      if (sec) window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" });
      return;
    }
    const m = e.target.closest("[data-abx]");
    if (m) {
      const x = root.querySelector(".abt").classList.toggle("x");
      m.textContent = x ? tr("teacher.v6_fold") : tr("teacher.v6_more");
    }
  });
  const abt = root.querySelector(".abt");
  if (abt && abt.scrollHeight > abt.clientHeight + 4) root.querySelector("[data-abx]").hidden = false;
  else abt?.classList.add("x");
  const onScroll = () => {
    if (!root.isConnected) return void window.removeEventListener("scroll", onScroll);
    let cur = null;
    for (const s of root.querySelectorAll(".mc > section")) if (s.getBoundingClientRect().top < 140) cur = s.id.slice(3);
    const btns = root.querySelectorAll(".sn button");
    if (!cur && btns[0]) cur = btns[0].dataset.fsc;
    for (const x of btns) x.classList.toggle("on", x.dataset.fsc === cur);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
}
