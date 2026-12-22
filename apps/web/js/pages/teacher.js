// 선생님 프로필 — 웹 v15(2026-12-20 ④): 숫자(후기 · 누적 코멘트 · 찜) · 본문 5칸(선생님 소개 · 학력 · 경력 · 코멘트 · 선생님 악보 · 후기).
// 소개 · 학력 · 경력 칸은 가입 항목 그대로(teacher-view.js — 가입 미리보기와 같은 조각). 1:1 레슨은 출시 범위 밖이라 뺐다.
// 안내 문구 속 숫자(마감 · 취소 · 입장 시간 등)는 서버 정책값(expert.policies)으로만 그린다 — 값이 없으면 그 줄을 숨긴다.
import { closedButton, tradeOpen } from "../trade.js";
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { NOTE_KIND } from "./notes.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, toast, view, won } from "../shared/ui.js";
import { go } from "../router.js";
// 이 파일은 선생님 정보를 t라는 이름으로 쓰고 있어 문구 함수는 tr로 들여온다
import { t as tr, td } from "../shared/i18n.js";
import { pic } from "./v6-parts.js";
import { aboutHtml, careerHtml, heroChips, heroSub } from "./teacher-view.js";

export async function teacherPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }, open] = await Promise.all([api.expert(params.id), api.expertServices(params.id), tradeOpen()]);
      return { expert, services, open };
    },
    ({ expert: t, services: all, open }) => {
      // 웹 v15: 첫 출시는 악보 코멘트만 — 1:1 레슨 상품은 보이지 않는다
      const services = all.filter((s) => s.kind === "crit");
      const name = t.displayName || tr("home.no_name");
      const st = t.stats ?? {};
      // 본문 6칸(웹 v15 ④): 선생님 소개 · 학력 · 경력 · 코멘트 · 선생님 악보 · 후기 (왼쪽 메뉴도 같음)
      const sections = [
        ["ab", tr("teacher.v6_about")],
        ["ca", tr("tv.sec_career")],
        ["pp", tr("v15.sec_comment")],
        ["nt", tr("v15.sec_notes")],
        ["rv", tr("teacher.v6_reviews")],
      ];
      return html`<div class="w5F tpv6"><div class="fpr"><div class="cv"></div><div class="shade"></div><div class="fin">
        <div class="id"><span class="av">${pic(t)}</span><div>
          <h1>${name}${t.englishName ? html` <small class="en">${t.englishName}</small>` : ""}${t.verified ? html` <span class="vf" title="${tr("teacher.verified")}">✓</span>` : ""}</h1>
          ${t.headline ? html`<p class="tl">${t.headline}</p>` : ""}
          <p class="sm" id="hsm">${heroSub(t, null)}</p>
          ${heroChips(t)}
        </div></div>
        <div class="kp kp3">
          <div><i>★</i><span><small>${tr("teacher.v6_kp_reviews")}</small><b>${st.reviewCount ? `${Number(st.averageStars ?? 0).toFixed(1)} (${st.reviewCount})` : "—"}</b></span></div>
          <div><i class="p">♪</i><span><small>${tr("teacher.total_comments")}</small><b>${st.commentCount ?? 0}</b></span></div>
          <div><i class="o">♥</i><span><small>${tr("v15.kp_fav")}</small><b id="favn">${st.favoriteCount ?? 0}</b></span></div>
        </div>
        <p class="vn">${tr("teacher.verified_only")}${t.anonymous ? ` ${tr("teacher.anonymous_note")}` : ""}</p>
      </div></div>
      <div class="fin fpb"><aside class="sn">${sections.map(([k, n], i) => html`<button type="button" class="${i === 0 ? "on" : ""}" data-fsc="${k}">${n}</button>`)}</aside><div class="mc">
        <div id="own"></div>
        <section id="fs-ab"><h2>${tr("teacher.v6_about")}</h2><div id="about">${aboutHtml(t, [])}</div></section>
        <section id="fs-ca"><h2>${tr("tv.sec_career")}</h2><div id="career">${careerHtml(t)}</div></section>
        <section id="fs-pp"><div class="ph2"><h2>${tr("v15.sec_comment")}</h2></div>
          <div id="guide"></div>
          ${services.map(
            (s) => html`<div class="pk"><div class="t"><h3>${s.title}</h3><span>◷ ${tr("teacher.v6_mode_comment")}</span></div>
              <ul>${s.description ? html`<li>${s.description}</li>` : ""}<li>${[td(s.category?.name), tr("teacher.upload_kind", { kind: MEDIA_TYPE[s.mediaType] ?? s.mediaType })].filter(Boolean).join(" · ")}</li>
              ${s.perMinuteKrw && typeof t.policies?.crit_included_minutes === "number" ? html`<li>${tr("teacher.per_minute", { min: t.policies.crit_included_minutes, price: won(s.perMinuteKrw) })}</li>` : ""}</ul>
              <div class="f"><div><b>${s.perMinuteKrw ? tr("tv.price_from", { price: won(s.priceKrw) }) : won(s.priceKrw)}</b><small>${tr("teacher.v6_once")}</small></div><span>
                ${open ? html`<a class="fbt or" data-crit href="/request/${s.id}?t=${t.id}">${tr("v15.request_comment")}</a>` : closedButton("fbt or")}</span></div></div>`,
          )}
          ${!services.length ? html`<p class="nr">${tr("teacher.no_products")}</p>` : ""}
        </section>
        <section id="fs-nt"><div class="ph2"><h2>${tr("v15.sec_notes")}</h2><a class="lnk" href="/market">${tr("v15.market_all")}</a></div><div id="notes"></div></section>
        <section id="fs-rv"><h2>${tr("teacher.v6_reviews")}</h2><div id="reviews"></div>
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
  // 공개 경력(학교 · 확인 여부 · 나이대 · 소개 영상)을 받아 소개 · 학력 · 경력 칸과 히어로 작은 줄을 채운다
  api.expertCredentials(params.id).then((c) => {
    el.querySelector("#about").innerHTML = String(aboutHtml(data.expert, c.media));
    el.querySelector("#career").innerHTML = String(careerHtml(data.expert, c));
    el.querySelector("#hsm").textContent = heroSub(data.expert, c.ageBand);
  }).catch(() => {});
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), ({ reviews, summary }) => reviewsView(reviews, summary));
  // 선생님 악보: 이 선생님이 악보마켓에 올린 악보만 카드로(표지 · 곡명 · 작곡가 · 쪽수 · 가격) → 누르면 악보 상세
  view(el.querySelector("#notes"), () => api.notes({ expertId: params.id }), ({ notes }) =>
    notes.length
      ? html`<div class="tnc">${notes.map((n) => html`<a class="tn" href="/market/${n.id}"><span class="cv" aria-hidden="true"><b>${n.title}</b><small>${n.composer ?? ""}</small></span>
          <span class="kd">${NOTE_KIND[n.kind] ?? tr("teacher.sheet")} · ${tr("market.pages_n", { n: n.pageCount })}</span><b>${n.title}</b><small>${n.composer ?? ""}</small><em>${won(n.priceKrw)}</em></a>`)}</div>`
      : html`<p class="nr">${tr("v15.no_notes")}</p>`,
  );
  renderGuide(el.querySelector("#guide"), data.expert, data.services.filter((s) => s.kind === "crit"));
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

/** 시간(정책값) → "3일" / "36시간" */
function hoursText(h) {
  return h >= 24 && h % 24 === 0 ? tr("unit.days", { n: h / 24 }) : tr("unit.hours", { n: h });
}

/** 서비스 안내 3종(연주 코멘트 / 온라인 레슨 / 대면 레슨). 상품이 없는 탭은 숨긴다 */
function renderGuide(box, t, services) {
  const p = t.policies ?? {};
  const crit = services.filter((s) => s.kind === "crit");
  const lessons = services.filter((s) => s.kind === "lesson");
  // 탭에 붙는 금액: 상품 가격이 하나면 그 값, 여러 가지면 가장 낮은 값 + '부터'(한 값으로 고정된 것처럼 보이지 않게)
  const online = lessons.filter((s) => s.lessonOptions?.online);
  const offline = lessons.filter((s) => s.lessonOptions?.offline);
  const cancel = typeof p.lesson_free_cancel_hours === "number" ? tr("teacher.cancel_rule", { period: hoursText(p.lesson_free_cancel_hours) }) : null;
  const tabs = [
    crit.length && {
      key: "comment",
      name: tr("teacher.crit_name"),
      line: tr("teacher.crit_line"),
      steps: [tr("teacher.crit_step1"), tr("teacher.crit_step2"), tr("teacher.crit_step3")],
      gets: [tr("tv.get_note"), tr("tv.get_answers"), tr("tv.get_fix"), tr("tv.get_scores")],
      rules: [
        typeof p.order_feedback_deadline_hours === "number" ? [tr("step.arrived"), tr("teacher.rule_arrive", { period: hoursText(p.order_feedback_deadline_hours) })] : null,
        typeof p.crit_included_minutes === "number" && crit.some((s) => s.perMinuteKrw) ? [tr("teacher.rule_length_k"), tr("teacher.rule_length", { min: p.crit_included_minutes })] : null,
        typeof p.order_followup_days === "number" ? [tr("teacher.rule_followup_k"), tr("teacher.rule_followup", { n: p.order_followup_days })] : null,
        typeof p.order_auto_confirm_days === "number" ? [tr("step.confirmed"), tr("teacher.rule_confirm", { n: p.order_auto_confirm_days })] : null,
      ],
    },
    online.length && {
      key: "online",
      name: tr("teacher.online_name"),
      line: tr("teacher.online_line"),
      steps: [tr("teacher.book_step1"), tr("teacher.book_step2"), typeof p.lesson_room_open_before_min === "number" ? tr("teacher.enter_before", { min: p.lesson_room_open_before_min }) : tr("teacher.enter_on_time")],
      gets: [tr("teacher.online_get1"), tr("teacher.online_get2")],
      rules: [[tr("teacher.rule_time_k"), tr("teacher.rule_time_online")], cancel ? [tr("teacher.rule_cancel_k"), cancel] : null],
    },
    offline.length && {
      key: "offline",
      name: tr("teacher.offline_name"),
      line: tr("teacher.offline_line"),
      steps: [tr("teacher.book_step1"), tr("teacher.book_step2"), tr("teacher.offline_step3")],
      gets: [tr("teacher.offline_get1")],
      rules: [
        [tr("teacher.rule_place_k"), [t.offlineRegion ? `${td(t.offlineRegion.sido)}${t.offlineRegion.sigungu ? ` ${t.offlineRegion.sigungu}` : ""}` : "", offline[0].lessonOptions.offline.location].filter(Boolean).join(" · ")],
        [tr("teacher.rule_time_k"), tr("teacher.rule_time_kst")],
        cancel ? [tr("teacher.rule_cancel_k"), cancel] : null,
      ],
    },
  ].filter(Boolean);
  if (!tabs.length) return void (box.innerHTML = String(html`<p class="sub">${tr("teacher.no_services")}</p>`));
  let cur = tabs[0].key;
  const draw = () => {
    const tb = tabs.find((x) => x.key === cur);
    box.innerHTML = String(html`${tabs.length > 1 ? html`<div class="gtabs" role="tablist">${tabs.map((x) => html`<button type="button" data-tab="${x.key}" class="${x.key === cur ? "on" : ""}">${x.name}</button>`)}</div>` : ""}
      <p>${tb.line}</p>
      <h4 style="margin:14px 0 6px">${tr("teacher.how_it_goes")}</h4><ol style="padding-left:18px;color:var(--sub);line-height:1.9">${tb.steps.map((x) => html`<li>${x}</li>`)}</ol>
      <h4 style="margin:14px 0 6px">${tr("teacher.what_you_get")}</h4><ul style="padding-left:18px;color:var(--sub);line-height:1.9">${tb.gets.map((x) => html`<li>${x}</li>`)}</ul>
      ${tb.rules.filter(Boolean).length ? html`<dl class="kv" style="grid-template-columns:auto 1fr;margin-top:12px">${tb.rules.filter(Boolean).map(([k, v]) => html`<dt>${k}</dt><dd style="text-align:left">${v}</dd>`)}</dl>` : ""}`);
  };
  draw();
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) {
      cur = b.dataset.tab;
      draw();
      return;
    }
  });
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

/** 왼쪽 메뉴(data-fsc) → 그 칸으로 스크롤, 스크롤 위치에 따라 메뉴 불 켜기. 소개 글은 처음부터 전부 펼친다(웹 v15) */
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
  });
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
