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

export async function teacherPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }] = await Promise.all([api.expert(params.id), api.expertServices(params.id)]);
      return { expert, services };
    },
    ({ expert: t, services: all }) => {
      const services = all.filter((s) => s.kind !== "lesson");
      const name = t.displayName || "이름 없음";
      const st = t.stats ?? {};
      return html`<section class="tph"><span class="gl" aria-hidden="true">${name[0]}</span><div class="wrap">
      <a class="back" href="/">선생님 찾기</a>
      <div class="tp">${(t.categories ?? []).map((c) => c.name).join(" · ")}</div>
      <h1>${name}${t.verified ? html` <span class="st g" style="font-size:13px;vertical-align:middle">학력 · 경력 인증</span>` : ""}</h1><p class="ttl">${[t.careerLine, t.headline].filter(Boolean).join(" · ")}</p>
      ${headChips(t)}<p class="note" style="margin-top:6px">서류로 확인한 정보만 보여 드려요.${t.anonymous ? " 이 선생님은 소속 사정으로 이름 · 사진을 가렸어요." : ""}</p>
      <div class="kpi" style="margin-top:18px"><div>누적 코멘트<b>${st.commentCount ?? 0}</b></div><div>평점<b>${st.reviewCount ? `★ ${st.averageStars}` : "—"}</b></div><div>평균 회신<b>${replyText(st.replyAvgHours)}</b></div></div></div></section>
      <div class="wrap"><div class="cols af" style="padding-top:34px"><div>
        <div class="pn"><h3>서비스 안내</h3><div id="guide"></div>
          <div class="alert" style="margin-top:12px"><b>취소 · 환불</b><p style="margin-top:4px">레슨은 선생님 확정 전에는 언제든, 확정 뒤에는 레슨 ${typeof t.policies?.lesson_free_cancel_hours === "number" ? `${t.policies.lesson_free_cancel_hours / 24}일` : "3일"} 전까지 전액 환불돼요. 코멘트는 선생님이 작성을 시작하기 전까지 전액 환불돼요.</p></div></div>
        ${hobbyCard(t)}
        <div class="pn"><h3>선생님 한마디</h3>${t.bio ? html`<p class="quote" style="white-space:pre-line">${t.bio}</p>` : html`<p class="sub">아직 소개 글이 없어요.</p>`}</div>
        ${careerPanel(t)}
        ${t.teachingStyle ? html`<div class="pn"><h3>가르치는 방식</h3><p style="white-space:pre-line">${t.teachingStyle}</p></div>` : ""}
        ${t.teachAges?.length ? html`<div class="pn"><h3>수업하는 나이</h3>${agesView(t.teachAges)}</div>` : ""}
        ${t.curriculum ? curriculumView(t.curriculum) : ""}
        <div class="pn"><h3>연주 · 수업 영상</h3><div id="media"></div></div>
        <div class="pn"><h3>경력 · 재직 학교</h3><div id="creds"></div></div>
        <div class="pn"><h3>악보 판매 <small class="note">곡 단위로 골라서 사요 · 결제하면 바로 보기</small></h3><div id="notes"></div></div>
        <div class="pn"><h3>리뷰</h3><div id="reviews"></div></div>
      </div><aside class="stick">
        ${services.length
          ? services.map(
              (s) => html`<div class="prod"><div class="pt"><span>${s.title}</span><b>${won(s.priceKrw)}</b></div>
              ${s.perMinuteKrw && typeof t.policies?.crit_included_minutes === "number" ? html`<p class="note">${t.policies.crit_included_minutes}분까지 · 넘으면 1분당 ${won(s.perMinuteKrw)}</p>` : ""}
              <p>${s.description ?? ""}${s.description ? html`<br>` : ""}<small class="note">${s.category?.name ?? ""} · 올리는 자료: ${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</small></p>
              <a class="b dk w" data-crit href="/request/${s.id}?t=${t.id}">코멘트 받기</a>
              ${t.hobby?.priceByService?.[s.id] ? html`<a class="b w" data-crit style="margin-top:6px" href="/request/${s.id}?t=${t.id}&a=hobby">취미 코멘트 ${won(t.hobby.priceByService[s.id])}</a>` : ""}</div>`,
            )
          : state.empty("지금 판매 중인 상품이 없어요")}
        <div class="prod"><div class="pt"><span>1:1 레슨</span></div><div id="lesson"></div></div>
        <button type="button" class="b w" id="fav">찜하기</button>
        <p style="text-align:right;margin-top:10px"><button type="button" class="lnk" id="rep" style="background:none;border:0;font-size:13px;color:var(--mute)">신고하기</button></p>
      </aside></div></div>`;
    },
  );
  if (!data) return;
  // 내 프로필이면 신청 · 찜 · 신고 버튼을 숨긴다(QA L-14). 보이는 모습은 그대로 확인할 수 있다
  await whenReady();
  if (session.expert?.id && session.expert.id === params.id) {
    el.classList.add("own-profile");
    el.querySelector("aside")?.insertAdjacentHTML("afterbegin", String(html`<p class="note" style="margin-bottom:12px">내 프로필이에요. 수강생에게는 신청 · 찜 · 신고 버튼이 함께 보여요.</p>`));
  }
  // 서버에 아직 없는 부분은 같은 '준비 중' 모양으로 보여 준다
  view(el.querySelector("#creds"), () => api.expertCredentials(params.id), (c) => {
    el.querySelector("#media").innerHTML = String(mediaView(c.media));
    return credentialsView(c);
  });
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), ({ reviews, summary }) =>
    reviews.length
      ? html`<p style="margin-bottom:14px"><b style="font-size:22px">★ ${summary.averageStars ?? "-"}</b> <span class="sub">리뷰 ${summary.reviewCount}개 · 누적 코멘트 ${summary.completedCount}건</span></p>
        <div class="tl">${reviews.map(
          (r) => html`<div><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)} <small style="display:inline">${r.author ?? "탈퇴한 회원"} · ${r.serviceTitle} · ${dateText(r.createdAt)}</small></b>
            ${r.tags.length ? html`<p class="chips" style="margin:6px 0">${r.tags.map((t) => html`<span class="chip">${t}</span>`)}</p>` : ""}
            ${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}</div>`,
        )}</div>`
      : state.empty("아직 리뷰가 없어요", summary.completedCount ? `누적 코멘트 ${summary.completedCount}건` : ""),
  );
  const lessonSvcs = data.services.filter((s) => s.kind === "lesson");
  const lessonEl = el.querySelector("#lesson");
  lessonEl.innerHTML = String(
    lessonSvcs.length
      ? html`${lessonSvcs.map(
          (s) => html`<p><b>${s.title}</b><br><small class="note">${s.lessonOptions.durationMin}분${s.lessonOptions.offline ? ` · 대면 ${won(s.lessonOptions.offline.priceKrw)}(${s.lessonOptions.offline.location})` : ""}${s.lessonOptions.online ? ` · 온라인 ${won(s.lessonOptions.online.priceKrw)}` : ""}${s.lessonOptions.weekdays?.length ? ` · ${s.lessonOptions.weekdays.map((d) => "일월화수목금토"[d]).join("")}` : ""}${s.lessonOptions.timeNote ? ` · ${s.lessonOptions.timeNote}` : ""}</small></p>
            <button type="button" class="b w" data-book="${s.id}" style="margin-bottom:10px">날짜 · 시간 고르기</button>`,
        )}<p class="note">고른 시간은 희망 시간이에요. 먼저 결제하면 선생님께 요청이 가고, 선생님이 확정하거나 채팅으로 다른 시간을 제안해요. 답이 없으면 전액 환불돼요. 모든 시간은 한국 시간(KST) 기준이에요.</p>`
      : html`<p class="sub">지금 여는 레슨이 없어요.</p>`,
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
        toast("결제하면 선생님께 요청이 가요. 선생님의 수락을 기다려 주세요");
        await startPayment(order.id);
        return;
      }
      toast("예약을 요청했어요. 선생님이 확정하면 알려 드려요");
      go(`/orders/${order.id}`);
    });
  });
  view(el.querySelector("#notes"), () => api.notes({ expertId: params.id }), ({ notes }) =>
    notes.length
      ? html`<div class="lst">${notes.map((n) => html`<a href="/notes/${n.id}"><span class="st m">${NOTE_KIND[n.kind] ?? "악보"}</span><div class="gr"><b>${n.title}</b><small>${n.composer ? `${n.composer} · ` : ""}${n.pageCount}쪽 · 맛보기 ${n.previewPages.length}쪽</small></div><b>${won(n.priceKrw)}</b><span class="chev"></span></a>`)}</div>
        <p class="note" style="margin-top:8px">디지털 악보라 결제하면 바로 볼 수 있어서 구매 뒤 환불이 어려워요. 복제 · 공유 · 재판매는 할 수 없어요.</p>`
      : html`<p class="sub">판매 중인 악보가 없어요.</p>`,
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
      span.textContent = i.paused ? "선생님이 접수를 잠시 멈췄어요" : "이번 주 접수 마감";
      a.replaceWith(span);
    }
  }).catch(() => {});
  // 찜: 로그인했으면 지금 상태를 받아 버튼에 보여 주고, 누르면 바꾼다
  const favBtn = el.querySelector("#fav");
  let fav = false;
  const drawFav = () => (favBtn.textContent = fav ? "♥ 찜한 선생님" : "찜하기");
  await whenReady();
  if (session.user) api.favoriteIds().then(({ ids }) => ((fav = ids.includes(params.id)), drawFav())).catch(() => {});
  favBtn.addEventListener("click", (e) => {
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    busy(e.currentTarget, async () => {
      await api.setFavorite(params.id, !fav);
      fav = !fav;
      drawFav();
      toast(fav ? "찜했어요. 마이 → 찜한 선생님에서 볼 수 있어요" : "찜을 해제했어요");
    });
  });
  el.querySelector("#rep").addEventListener("click", async (e) => {
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    const v = await confirmDialog({
      title: "선생님 신고",
      body: "운영팀이 확인하고 처리해요. 신고한 사람은 선생님에게 알려지지 않아요.",
      fields: [
        { key: "reason", label: "이유", type: "select", options: [["허위 경력", "허위 경력"], ["부적절한 소개 · 영상", "부적절한 소개 · 영상"], ["외부 거래 유도", "외부 거래 유도"], ["기타", "기타"]], value: "허위 경력" },
        { key: "detail", label: "자세히(선택)", type: "textarea" },
      ],
      ok: "신고하기",
      danger: true,
    });
    if (!v) return;
    busy(e.currentTarget, async () => {
      await api.report({ targetType: "expert", targetId: params.id, reason: v.reason, ...(v.detail?.trim() ? { detail: v.detail.trim() } : {}) });
      toast("신고를 접수했어요");
    });
  });
}

const AGES = [["kid", "유치원 · 미취학"], ["ele", "초등학생"], ["teen", "중 · 고등학생"], ["adult", "성인"]];

function replyText(h) {
  if (h == null) return "—";
  return h < 24 ? `${Math.max(1, Math.round(h))}시간` : `${Math.round(h / 24)}일`;
}
/** 시간(정책값) → "3일" / "36시간" */
function hoursText(h) {
  return h >= 24 && h % 24 === 0 ? `${h / 24}일` : `${h}시간`;
}

function agesView(ages) {
  return html`<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;text-align:center">${AGES.map(
    ([k, label]) => html`<div style="border:1px solid var(--line2);padding:10px 4px;${ages.includes(k) ? "" : "color:var(--mute)"}">${ages.includes(k) ? "✓ " : ""}${label}</div>`,
  )}</div>${ages.includes("kid") ? "" : html`<p class="note" style="margin-top:8px">유치원 · 미취학은 받지 않아요.</p>`}`;
}

function curriculumView(c) {
  return html`<div class="pn"><h3>커리큘럼 · 진행 방식</h3><p><b>${c.title}</b></p>${c.description ? html`<p class="sub" style="margin-top:6px;white-space:pre-line">${c.description}</p>` : ""}
    ${c.steps?.length ? html`<dl class="kv" style="grid-template-columns:auto 1fr;margin-top:12px">${c.steps.map((x) => html`<dt>${x.period}</dt><dd style="text-align:left">${x.content}</dd>`)}</dl>` : ""}</div>`;
}

const HOBBY_ITEM = { years: "취미 레슨 경력", songs: "다뤄 주는 곡", time: "수업 시간", reviewWords: "후기에서 많이 나온 말" };
function hobbyCard(t) {
  if (!t.hobby) return "";
  const c = t.hobbyCard ?? {};
  const value = (k) => (k === "reviewWords" ? t.hobby.reviewWords.join(" · ") : c[k]);
  const items = (c.show ?? []).filter((k) => value(k));
  return html`<div class="pn" style="border-color:var(--aul)"><h3>취미로 배우는 분께${t.hobby.fromPriceKrw ? html` <small class="note">취미 코멘트 ${won(t.hobby.fromPriceKrw)}부터</small>` : ""}</h3>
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
  const cancel = typeof p.lesson_free_cancel_hours === "number" ? `레슨 ${hoursText(p.lesson_free_cancel_hours)} 전까지 무료 취소 · 그 뒤에는 취소 · 환불이 안 돼요` : null;
  const tabs = [
    crit.length && {
      key: "comment",
      name: "연주 코멘트",
      price: minOf(crit.map((s) => s.priceKrw)),
      line: "연주 영상(또는 녹음)과 악보를 보내 두면 선생님이 보고 코멘트를 보내요. 시간을 맞출 필요가 없어요.",
      steps: ["상품을 고르고 연주 영상 · 악보를 올려요", "금액을 확인하고 결제해요", "선생님이 수락하고, 코멘트가 도착하면 알려 드려요"],
      gets: ["영상 시간 · 악보 위치에 남긴 코멘트", "선생님이 필기한 악보", "총평"],
      rules: [
        typeof p.order_feedback_deadline_hours === "number" ? ["도착", `선생님이 수락한 뒤 ${hoursText(p.order_feedback_deadline_hours)} 안 · 늦으면 전액 환불`] : null,
        typeof p.crit_included_minutes === "number" && crit.some((s) => s.perMinuteKrw) ? ["길이", `${p.crit_included_minutes}분까지 기본 가격 · 넘으면 상품마다 정한 1분당 금액이 더해져요`] : null,
        typeof p.order_followup_days === "number" ? ["추가 질문", `코멘트 도착 후 ${p.order_followup_days}일 안에 한 번`] : null,
        typeof p.order_auto_confirm_days === "number" ? ["확정", `도착 후 ${p.order_auto_confirm_days}일이 지나면 자동 확정`] : null,
      ],
      cta: html`<a class="b dk" data-crit href="/request/${crit[0]?.id}?t=${t.id}">코멘트 신청하기</a>`,
    },
    online.length && {
      key: "online",
      name: "온라인 레슨",
      price: minOf(online.map((s) => s.lessonOptions.online.priceKrw)),
      line: "앱 · 웹 안에서 화상으로 만나요. 링크나 다른 앱은 필요 없어요.",
      steps: ["원하는 날짜 · 시간으로 예약을 요청해요", "선생님이 확정하면 결제해요", typeof p.lesson_room_open_before_min === "number" ? `레슨 ${p.lesson_room_open_before_min}분 전부터 입장해요` : "레슨 시간에 입장해요"],
      gets: ["1:1 화상 레슨", "받은 코멘트 · 악보를 보며 진행"],
      rules: [["시간", "한국 시간(KST) 기준 · 끝나면 방이 닫혀요"], cancel ? ["취소", cancel] : null],
      cta: html`<button type="button" class="b dk" data-guide-book="${online[0].id}" data-mode="online">온라인 레슨 예약 요청</button>`,
    },
    offline.length && {
      key: "offline",
      name: "대면 레슨",
      price: minOf(offline.map((s) => s.lessonOptions.offline.priceKrw)),
      line: "선생님과 직접 만나 배워요. 확정하면 정확한 주소를 알려 드려요.",
      steps: ["원하는 날짜 · 시간으로 예약을 요청해요", "선생님이 확정하면 결제해요", "레슨 장소에서 만나요"],
      gets: ["1:1 대면 레슨"],
      rules: [
        ["장소", [t.offlineRegion ? `${t.offlineRegion.sido}${t.offlineRegion.sigungu ? ` ${t.offlineRegion.sigungu}` : ""}` : "", offline[0].lessonOptions.offline.location].filter(Boolean).join(" · ")],
        ["시간", "한국 시간(KST) 기준"],
        cancel ? ["취소", cancel] : null,
      ],
      cta: html`<button type="button" class="b dk" data-guide-book="${offline[0].id}" data-mode="offline">대면 레슨 예약 요청</button>`,
    },
  ].filter(Boolean);
  if (!tabs.length) return void (box.innerHTML = String(html`<p class="sub">지금 여는 서비스가 없어요.</p>`));
  let cur = tabs[0].key;
  const draw = () => {
    const tb = tabs.find((x) => x.key === cur);
    box.innerHTML = String(html`<div class="gtabs" role="tablist">${tabs.map((x) => html`<button type="button" data-tab="${x.key}" class="${x.key === cur ? "on" : ""}">${x.name}${x.price != null ? ` · ${won(x.price)}` : ""}</button>`)}</div>
      <p>${tb.line}</p>
      <h4 style="margin:14px 0 6px">이렇게 진행돼요</h4><ol style="padding-left:18px;color:var(--sub);line-height:1.9">${tb.steps.map((x) => html`<li>${x}</li>`)}</ol>
      <h4 style="margin:14px 0 6px">받는 것</h4><ul style="padding-left:18px;color:var(--sub);line-height:1.9">${tb.gets.map((x) => html`<li>${x}</li>`)}</ul>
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

const TEACH_ROLE = { full: "정교수", assoc: "부교수 · 조교수", adjunct: "겸임교수", lecturer: "시간강사", arts_school: "예중 · 예고 출강" };
const DEGREE = { hs: "고등학교", un: "학사", ms: "석사", dr: "박사" };

/** 프로필 v13 머리 칩: 현직 교수 · 현역 연주자 · 심사위원 경력 */
function headChips(t) {
  const c = t.career ?? {};
  const chips = [];
  if (t.professorType === "professor" || (c.teaching ?? []).some((x) => x.role === "full" || x.role === "assoc")) chips.push("현직 교수");
  if ((c.performing ?? []).length) chips.push("현역 연주자");
  if ((c.judging ?? []).length) chips.push("심사위원 경력");
  for (const sp of t.specialties ?? []) chips.push(`#${sp}`);
  return chips.length ? html`<p class="chips" style="margin-top:10px">${chips.map((x) => html`<span class="chip">${x}</span>`)}</p>` : "";
}

/** 학력(고등학교 → 대학 → 대학원) · 출강 · 수상 · 심사 · 연주 활동 · 매니지먼트 */
function careerPanel(t) {
  const c = t.career;
  if (!c) return "";
  const order = { hs: 0, un: 1, ms: 2, dr: 3 };
  const edu = [...(c.education ?? [])].sort((a, b) => order[a.level] - order[b.level]);
  const rows = [];
  if (edu.length) rows.push(html`<dt>학력</dt><dd>${edu.map((e) => html`<div>${e.school}${e.major ? ` · ${e.major}` : ""} <small class="note">${DEGREE[e.level]}${e.status === "enrolled" ? " 재학" : e.status === "completed" ? " 수료" : ""}</small></div>`)}</dd>`);
  if ((c.teaching ?? []).length) rows.push(html`<dt>출강</dt><dd>${c.teaching.map((x) => html`<div>${x.school} <small class="note">${TEACH_ROLE[x.role] ?? ""}</small></div>`)}</dd>`);
  if ((c.awards ?? []).length) rows.push(html`<dt>수상</dt><dd>${c.awards.map((x) => html`<div>${x.title}${x.intl ? html` <span class="st k">국제</span>` : ""}</div>`)}</dd>`);
  if ((c.judging ?? []).length) rows.push(html`<dt>심사</dt><dd>${c.judging.map((x) => html`<div>${x}</div>`)}</dd>`);
  if ((c.performing ?? []).length) rows.push(html`<dt>연주 활동</dt><dd>${c.performing.map((x) => html`<div>${x}</div>`)}</dd>`);
  if (c.management) rows.push(html`<dt>매니지먼트</dt><dd>${c.management}</dd>`);
  if (!rows.length) return "";
  return html`<div class="pn"><h3>프로필 ${c.degree ? html`<small>최종 학위 ${DEGREE[c.degree]}</small>` : ""}</h3><dl class="kv">${rows}</dl></div>`;
}
