// 선생님 프로필 — 웹 v16 시안: 숫자(후기 · 누적 코멘트 · 찜) · 본문 5칸(선생님 소개 · 학력 · 경력 · 코멘트 상품 · 선생님 악보 · 후기).
// 소개 · 학력 · 경력 칸은 가입 항목 그대로(teacher-view.js — 가입 미리보기와 같은 조각). 1:1 레슨은 출시 범위 밖이라 뺐다.
// 상품 칸 속 숫자(도착 기한 · 보완 요청 기간 · 기본 영상 길이)는 서버 정책값(expert.policies)으로만 그린다 — 값이 없으면 그 말을 뺀다.
import { closedButton, tradeOpen } from "../trade.js";
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, raw, toast, view, won } from "../shared/ui.js";
import { go } from "../router.js";
// 이 파일은 선생님 정보를 t라는 이름으로 쓰고 있어 문구 함수는 tr로 들여온다
import { t as tr } from "../shared/i18n.js";
import { longDate } from "./schedules.js";
import { noteCover, pic } from "./v6-parts.js";
import { aboutHtml, bindIntroVideo, careerHtml, heroChips, heroSub } from "./teacher-view.js";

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
      const p = t.policies ?? {};
      // 상품 칸의 받는 것 4줄(시안 그대로). 보완 요청 기간은 정책값이 있을 때만 붙인다
      const gets = [
        tr("v16.tp_get_note"),
        tr("v16.tp_get_answers"),
        typeof p.comment_fix_request_days === "number" ? tr("v16.tp_get_fix", { n: p.comment_fix_request_days }) : tr("v16.tp_get_fix0"),
        tr("v16.tp_get_scores"),
      ];
      const arrive = typeof p.order_feedback_deadline_hours === "number" ? tr("v17a.tp_arrive", { period: hoursText(p.order_feedback_deadline_hours) }) : "";
      return html`<div class="w5F tpv6"><div class="fpr"><div class="fin">
        <div class="id"><span class="av">${pic(t)}</span><div>
          <h1>${name}${t.englishName ? html`<em class="w15rom">${t.englishName}</em>` : ""}</h1>
          ${t.headline ? html`<p class="tl">${t.headline}</p>` : ""}
          <p class="sm" id="hsm">${heroSub(t, null)}</p>
          ${heroChips(t)}
        </div></div>
        <div class="kp kp3">
          <div><i>★</i><span><small>${tr("teacher.v6_kp_reviews")}</small><b>${st.reviewCount ?? 0}</b></span></div>
          <div><i class="p">♪</i><span><small>${tr("teacher.total_comments")}</small><b>${st.commentCount ?? 0}</b></span></div>
          <div><i class="g">♥</i><span><small>${tr("v15.kp_fav")}</small><b id="favn">${st.favoriteCount ?? 0}</b></span></div>
        </div>
        ${t.anonymous ? html`<p class="vn">${tr("teacher.anonymous_note")} ✓ ${tr("v17e.id_ok")}</p>` : ""}
      </div></div>
      <div class="fin fpb"><aside class="sn">${sections.map(([k, n], i) => html`<button type="button" class="${i === 0 ? "on" : ""}" data-fsc="${k}">${n}</button>`)}</aside><div class="mc">
        <div id="own"></div>
        <section id="fs-ab"><h2>${tr("teacher.v6_about")}</h2><div id="about">${aboutHtml(t, [])}</div></section>
        <section id="fs-ca"><h2>${tr("tv.sec_career")}</h2><div id="career">${careerHtml(t)}</div></section>
        <section id="fs-pp"><div class="ph2"><h2>${tr("v16.tp_products")}</h2></div>
          ${services.length ? html`<h5 class="rdy">${tr("v16.tp_ready")}</h5>` : ""}
          ${services.map(
            (s) => html`<div class="pk"><div class="t"><h3>${tr("v17a.tp_name")}</h3>${arrive ? html`<span>◷ ${arrive}</span>` : ""}</div>
              ${s.description ? html`<p class="ds">${s.description}</p>` : ""}
              <ul>${gets.map((x) => html`<li>${x}</li>`)}</ul>
              <div class="f"><div><b>${s.perMinuteKrw ? tr("tv.price_from", { price: won(s.priceKrw) }) : won(s.priceKrw)}</b><small>${s.perMinuteKrw && typeof p.crit_included_minutes === "number" ? tr("v16.tp_per_min", { min: p.crit_included_minutes, price: won(s.perMinuteKrw) }) : tr("teacher.v6_once")}</small></div><span>
                ${open ? html`<a class="fbt or" data-crit href="/request/${s.id}?t=${t.id}">${tr("v16.tp_apply")}</a>` : closedButton("fbt or")}</span></div></div>`,
          )}
          ${!services.length ? html`<p class="nr">${tr("teacher.no_products")}</p>` : ""}
        </section>
        <section id="fs-nt"><div class="ph2"><h2>${tr("v15.sec_notes")} <em class="w15c" id="ntn"></em></h2><a class="fbt ol sm" href="/market">${tr("v15.market_all")}</a></div><div id="notes"></div></section>
        <section id="fs-rv"><h2>${tr("teacher.v6_reviews")}</h2><div id="reviews"></div>
          <p class="rp"><button type="button" class="lnk" id="rep">${tr("teacher.report")}</button></p></section>
      </div></div></div>`;
    },
  );
  if (!data) return;
  bindProfileNav(el);
  bindIntroVideo(el);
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
  // 선생님 악보(웹 v16): 이 선생님이 악보마켓에 올린 악보만 작은 카드로(표지 그림 · 곡명 · 작곡가 · 쪽수 · 가격) → 누르면 악보 상세
  view(el.querySelector("#notes"), () => api.notes({ expertId: params.id }), ({ notes }) => {
    el.querySelector("#ntn").textContent = notes.length ? String(notes.length) : "";
    return notes.length
      ? html`<p class="w15sub">${tr(notes.every((n) => n.kind === "annotated") ? "v16.tp_notes_sub" : "v16.tp_notes_sub2", { name: data.expert.displayName || tr("home.no_name") })}</p>
        <div class="w15sg">${notes.map((n, i) => html`<a class="w15sc" href="/market/${n.id}"><span class="cv">${noteCover(i)}</span><b>${n.title}</b><small>${[n.composer, tr("market.pages_n", { n: n.pageCount })].filter(Boolean).join(" · ")}</small><em>${won(n.priceKrw)}</em></a>`)}</div>`
      : html`<div class="w15se"><b>${tr("v15.no_notes")}</b><span>${tr("v17a.no_notes_sub")}</span></div>`;
  });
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

// 후기는 처음에 이만큼만 보이고 '더 보기'로 나머지를 편다(웹 v16)
const REVIEWS_FIRST = 5;

/** 후기: 평균 · 별점 분포(받아 온 후기가 전부일 때만) · 후기 줄 */
function reviewsView(reviews, summary) {
  if (!reviews.length) return html`<p class="nr">${tr("v17a.no_reviews")}</p>`;
  const all = reviews.length === summary.reviewCount;
  const dist = [5, 4, 3, 2, 1].map((n) => [n, Math.round((reviews.filter((r) => r.stars === n).length / reviews.length) * 100)]);
  const stars = (n, cls = "") => html`<span class="fst ${cls}" role="img" aria-label="${n} / 5">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= n ? "on" : ""}">★</i>`)}</span>`;
  return html`<div class="rs${all ? "" : " one"}"><div class="ra"><b>${summary.averageStars == null ? "-" : Number(summary.averageStars).toFixed(1)} <small>/ 5</small></b>${stars(Math.round(summary.averageStars ?? 0), "lg")}<small>${tr("teacher.v6_review_basis", { n: summary.reviewCount })}</small></div>
    ${all ? html`<div class="rb"><small>${tr("teacher.v6_all_rating")}</small>${dist.map(([n, p]) => html`<div><span>${n}</span><i><em style="width:${p}%"></em></i></div>`)}</div>` : ""}</div>
    ${reviews.map(
      (r, i) => html`<div class="rr"${i >= REVIEWS_FIRST ? raw(" hidden") : ""}>${stars(r.stars)}
        ${r.tags.length ? html`<p class="chips" style="margin:8px 0 0">${r.tags.map((x) => html`<span class="chip">${x}</span>`)}</p>` : ""}
        ${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}
        <div class="who"><span class="av0">${(r.author ?? "?")[0]}</span><span><b>${r.author ?? tr("teacher.deleted_member")}</b><small>${longDate(dateText(r.createdAt).replaceAll(".", "-"))} · ${r.serviceTitle}</small></span></div></div>`,
    )}
    ${reviews.length > REVIEWS_FIRST ? html`<button type="button" class="more" data-rvmore>${tr("common.more")}</button>` : ""}`;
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
    const more = e.target.closest("[data-rvmore]");
    if (more) {
      for (const x of root.querySelectorAll("#reviews .rr[hidden]")) x.hidden = false;
      more.remove();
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
