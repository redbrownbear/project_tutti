// 선생님 프로필 — 공개 프로필 · 숫자(누적 코멘트 · 평점 · 평균 회신) · 서비스 안내 · 커리큘럼 · 수업하는 나이 · 취미 카드
// · 경력(확인된 서류 · 학교) · 소개 영상 · 코멘트 상품 · 1:1 레슨 예약 · 악보 판매 · 리뷰.
// 안내 문구 속 숫자(마감 · 취소 · 입장 시간 등)는 서버 정책값(expert.policies)으로만 그린다 — 값이 없으면 그 줄을 숨긴다.
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { credentialsView, mediaView } from "./credentials.js";
import { NOTE_KIND } from "./notes.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, state, toast, view, won } from "../shared/ui.js";
import { go } from "../router.js";
import { bookingDialog } from "../lesson-ui.js";
import { startPayment } from "../pay-flow.js";
import { ensureAge } from "../login-flow.js";
// 이 파일은 선생님 정보를 t라는 이름으로 쓰고 있어 문구 함수는 tr로 들여온다
import { t as tr, td } from "../shared/i18n.js";

export async function teacherPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }] = await Promise.all([api.expert(params.id), api.expertServices(params.id)]);
      return { expert, services };
    },
    ({ expert: t, services: all }) => {
      const services = all.filter((s) => s.kind !== "lesson");
      const name = t.displayName || tr("home.no_name");
      const st = t.stats ?? {};
      return html`<section class="tph"><span class="gl" aria-hidden="true">${name[0]}</span><div class="wrap">
      <a class="back" href="/">${tr("nav.find_teacher")}</a>
      <div class="tp">${(t.categories ?? []).map((c) => td(c.name)).join(" · ")}</div>
      <h1>${name}${t.verified ? html` <span class="st g" style="font-size:13px;vertical-align:middle">${tr("teacher.verified")}</span>` : ""}</h1><p class="ttl">${[t.careerLine, t.headline].filter(Boolean).join(" · ")}</p>
      ${headChips(t)}<p class="note" style="margin-top:6px">${tr("teacher.verified_only")}${t.anonymous ? ` ${tr("teacher.anonymous_note")}` : ""}</p>
      <div class="kpi" style="margin-top:18px"><div>${tr("teacher.total_comments")}<b>${st.commentCount ?? 0}</b></div><div>${tr("teacher.rating")}<b>${st.reviewCount ? `★ ${st.averageStars}` : "—"}</b></div><div>${tr("teacher.avg_reply")}<b>${replyText(st.replyAvgHours)}</b></div></div></div></section>
      <div class="wrap"><div class="cols af" style="padding-top:34px"><div>
        <div class="pn"><h3>${tr("teacher.service_guide")}</h3><div id="guide"></div>
          <div class="alert" style="margin-top:12px"><b>${tr("teacher.cancel_refund")}</b><p style="margin-top:4px">${tr("teacher.refund_rule", { period: hoursText(typeof t.policies?.lesson_free_cancel_hours === "number" ? t.policies.lesson_free_cancel_hours : 72) })}</p></div></div>
        ${hobbyCard(t)}
        <div class="pn"><h3>${tr("teacher.message")}</h3>${t.bio ? html`<p class="quote" style="white-space:pre-line">${t.bio}</p>` : html`<p class="sub">${tr("teacher.no_bio")}</p>`}</div>
        ${careerPanel(t)}
        ${t.teachingStyle ? html`<div class="pn"><h3>${tr("teacher.teaching_style")}</h3><p style="white-space:pre-line">${t.teachingStyle}</p></div>` : ""}
        ${t.teachAges?.length ? html`<div class="pn"><h3>${tr("teacher.teach_ages")}</h3>${agesView(t.teachAges)}</div>` : ""}
        ${t.curriculum ? curriculumView(t.curriculum) : ""}
        <div class="pn"><h3>${tr("teacher.media")}</h3><div id="media"></div></div>
        <div class="pn"><h3>${tr("teacher.creds")}</h3><div id="creds"></div></div>
        <div class="pn"><h3>${tr("teacher.sheet_sales")} <small class="note">${tr("teacher.sheet_sales_hint")}</small></h3><div id="notes"></div></div>
        <div class="pn"><h3>${tr("teacher.reviews")}</h3><div id="reviews"></div></div>
      </div><aside class="stick">
        ${services.length
          ? services.map(
              (s) => html`<div class="prod"><div class="pt"><span>${s.title}</span><b>${won(s.priceKrw)}</b></div>
              ${s.perMinuteKrw && typeof t.policies?.crit_included_minutes === "number" ? html`<p class="note">${tr("teacher.per_minute", { min: t.policies.crit_included_minutes, price: won(s.perMinuteKrw) })}</p>` : ""}
              <p>${s.description ?? ""}${s.description ? html`<br>` : ""}<small class="note">${td(s.category?.name) ?? ""} · ${tr("teacher.upload_kind", { kind: MEDIA_TYPE[s.mediaType] ?? s.mediaType })}</small></p>
              <a class="b dk w" data-crit href="/request/${s.id}?t=${t.id}">${tr("teacher.get_feedback")}</a>
              ${t.hobby?.priceByService?.[s.id] ? html`<a class="b w" data-crit style="margin-top:6px" href="/request/${s.id}?t=${t.id}&a=hobby">${tr("teacher.hobby_crit", { price: won(t.hobby.priceByService[s.id]) })}</a>` : ""}</div>`,
            )
          : state.empty(tr("teacher.no_products"))}
        <div class="prod"><div class="pt"><span>${tr("teacher.lesson_1on1")}</span></div><div id="lesson"></div></div>
        <button type="button" class="b w" id="fav">${tr("teacher.fav")}</button>
        <p style="text-align:right;margin-top:10px"><button type="button" class="lnk" id="rep" style="background:none;border:0;font-size:13px;color:var(--mute)">${tr("teacher.report")}</button></p>
      </aside></div></div>`;
    },
  );
  if (!data) return;
  // 내 프로필이면 신청 · 찜 · 신고 버튼을 숨긴다(QA L-14). 보이는 모습은 그대로 확인할 수 있다
  await whenReady();
  if (session.expert?.id && session.expert.id === params.id) {
    el.classList.add("own-profile");
    el.querySelector("aside")?.insertAdjacentHTML("afterbegin", String(html`<p class="note" style="margin-bottom:12px">${tr("teacher.own_profile")}</p>`));
  }
  // 서버에 아직 없는 부분은 같은 '준비 중' 모양으로 보여 준다
  view(el.querySelector("#creds"), () => api.expertCredentials(params.id), (c) => {
    el.querySelector("#media").innerHTML = String(mediaView(c.media));
    return credentialsView(c);
  });
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), ({ reviews, summary }) =>
    reviews.length
      ? html`<p style="margin-bottom:14px"><b style="font-size:22px">★ ${summary.averageStars ?? "-"}</b> <span class="sub">${tr("teacher.review_summary", { n: summary.reviewCount, done: summary.completedCount })}</span></p>
        <div class="tl">${reviews.map(
          (r) => html`<div><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)} <small style="display:inline">${r.author ?? tr("teacher.deleted_member")} · ${r.serviceTitle} · ${dateText(r.createdAt)}</small></b>
            ${r.tags.length ? html`<p class="chips" style="margin:6px 0">${r.tags.map((t) => html`<span class="chip">${t}</span>`)}</p>` : ""}
            ${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}</div>`,
        )}</div>`
      : state.empty(tr("teacher.no_reviews"), summary.completedCount ? tr("teacher.done_count", { n: summary.completedCount }) : ""),
  );
  const lessonSvcs = data.services.filter((s) => s.kind === "lesson");
  const lessonEl = el.querySelector("#lesson");
  lessonEl.innerHTML = String(
    lessonSvcs.length
      ? html`${lessonSvcs.map(
          (s) => html`<p><b>${s.title}</b><br><small class="note">${tr("unit.minutes", { n: s.lessonOptions.durationMin })}${s.lessonOptions.offline ? ` · ${tr("method.offline")} ${won(s.lessonOptions.offline.priceKrw)}(${s.lessonOptions.offline.location})` : ""}${s.lessonOptions.online ? ` · ${tr("method.online")} ${won(s.lessonOptions.online.priceKrw)}` : ""}${s.lessonOptions.weekdays?.length ? ` · ${s.lessonOptions.weekdays.map((d) => tr("date.weekdays_sun").split(",")[d]).join(tr("date.weekday_join"))}` : ""}${s.lessonOptions.timeNote ? ` · ${s.lessonOptions.timeNote}` : ""}</small></p>
            <button type="button" class="b w" data-book="${s.id}" style="margin-bottom:10px">${tr("teacher.pick_time")}</button>`,
        )}<p class="note">${tr("teacher.lesson_note")}</p>`
      : html`<p class="sub">${tr("teacher.no_lessons")}</p>`,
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
      : html`<p class="sub">${tr("teacher.no_sheets")}</p>`,
  );
  renderGuide(el.querySelector("#guide"), data.expert, data.services);
  // 접수 멈춤 · 이번 주 마감이면 '코멘트 받기'를 막는다
  api.expertIntake(params.id).then((i) => {
    if (i.accepting) return;
    for (const a of el.querySelectorAll("[data-crit]")) {
      const span = document.createElement("span");
      span.className = "b w";
      span.setAttribute("aria-disabled", "true");
      span.style.opacity = ".5";
      span.textContent = i.paused ? tr("teacher.paused") : tr("teacher.week_full");
      a.replaceWith(span);
    }
  }).catch(() => {});
  // 찜: 로그인했으면 지금 상태를 받아 버튼에 보여 주고, 누르면 바꾼다
  const favBtn = el.querySelector("#fav");
  let fav = false;
  const drawFav = () => (favBtn.textContent = fav ? `♥ ${tr("teacher.faved")}` : tr("teacher.fav"));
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
