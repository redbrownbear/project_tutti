// 선생님 프로필 — 공개 프로필 · 경력(확인된 서류 · 학교) · 소개 영상 · 코멘트 상품 · 1:1 레슨 예약 · 코멘트 노트 · 리뷰.
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { credentialsView, mediaView } from "./credentials.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, state, toast, view, won } from "../shared/ui.js";
import { go } from "../router.js";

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
      return html`<section class="tph"><span class="gl" aria-hidden="true">${name[0]}</span><div class="wrap">
      <a class="back" href="/">선생님 찾기</a>
      <div class="tp">${(t.categories ?? []).map((c) => c.name).join(" · ")}</div>
      <h1>${name}${t.verified ? html` <span class="st g" style="font-size:13px;vertical-align:middle">경력 확인됨</span>` : ""}</h1><p class="ttl">${t.headline ?? ""}</p></div></section>
      <div class="wrap"><div class="cols af" style="padding-top:34px"><div>
        <div class="pn"><h3>선생님 한마디</h3>${t.bio ? html`<p class="quote" style="white-space:pre-line">${t.bio}</p>` : html`<p class="sub">아직 소개 글이 없어요.</p>`}</div>
        <div class="pn"><h3>연주 · 수업 영상</h3><div id="media"></div></div>
        <div class="pn"><h3>경력 · 재직 학교</h3><div id="creds"></div></div>
        <div class="pn" id="notesPn" hidden><h3>코멘트 노트</h3><div id="notes"></div></div>
        <div class="pn"><h3>리뷰</h3><div id="reviews"></div></div>
      </div><aside class="stick">
        ${services.length
          ? services.map(
              (s) => html`<div class="prod"><div class="pt"><span>${s.title}</span><b>${won(s.priceKrw)}</b></div>
              <p>${s.description ?? ""}${s.description ? html`<br>` : ""}<small class="note">${s.category?.name ?? ""} · 올리는 자료: ${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</small></p>
              <a class="b dk w" data-crit href="/request/${s.id}?t=${t.id}">코멘트 받기</a></div>`,
            )
          : state.empty("지금 판매 중인 상품이 없어요")}
        <div class="prod"><div class="pt"><span>1:1 레슨</span></div><div id="lesson"></div></div>
        <button type="button" class="b w" id="fav">찜하기</button>
        <p style="text-align:right;margin-top:10px"><button type="button" class="lnk" id="rep" style="background:none;border:0;font-size:13px;color:var(--mute)">신고하기</button></p>
      </aside></div></div>`;
    },
  );
  if (!data) return;
  // 서버에 아직 없는 부분은 같은 '준비 중' 모양으로 보여 준다
  view(el.querySelector("#creds"), () => api.expertCredentials(params.id), (c) => {
    el.querySelector("#media").innerHTML = String(mediaView(c.media));
    return credentialsView(c);
  });
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), ({ reviews, summary }) =>
    reviews.length
      ? html`<p style="margin-bottom:14px"><b style="font-size:22px">★ ${summary.averageStars ?? "-"}</b> <span class="sub">리뷰 ${summary.reviewCount}개 · 받은 코멘트 ${summary.completedCount}건</span></p>
        <div class="tl">${reviews.map(
          (r) => html`<div><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)} <small style="display:inline">${r.author ?? "탈퇴한 회원"} · ${r.serviceTitle} · ${dateText(r.createdAt)}</small></b>
            ${r.tags.length ? html`<p class="chips" style="margin:6px 0">${r.tags.map((t) => html`<span class="chip">${t}</span>`)}</p>` : ""}
            ${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}</div>`,
        )}</div>`
      : state.empty("아직 리뷰가 없어요", summary.completedCount ? `받은 코멘트 ${summary.completedCount}건` : ""),
  );
  const lessonSvcs = data.services.filter((s) => s.kind === "lesson");
  const lessonEl = el.querySelector("#lesson");
  lessonEl.innerHTML = String(
    lessonSvcs.length
      ? html`${lessonSvcs.map(
          (s) => html`<p><b>${s.title}</b><br><small class="note">${s.lessonOptions.durationMin}분${s.lessonOptions.offline ? ` · 대면 ${won(s.lessonOptions.offline.priceKrw)}(${s.lessonOptions.offline.location})` : ""}${s.lessonOptions.online ? ` · 온라인 ${won(s.lessonOptions.online.priceKrw)}` : ""}${s.lessonOptions.weekdays?.length ? ` · ${s.lessonOptions.weekdays.map((d) => "일월화수목금토"[d]).join("")}` : ""}${s.lessonOptions.timeNote ? ` · ${s.lessonOptions.timeNote}` : ""}</small></p>
            <button type="button" class="b w" data-book="${s.id}" style="margin-bottom:10px">예약 요청</button>`,
        )}<p class="note">선생님이 확정하면 결제할 수 있어요.</p>`
      : html`<p class="sub">지금 여는 레슨이 없어요.</p>`,
  );
  lessonEl.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-book]");
    if (!b) return;
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    const s = lessonSvcs.find((x) => x.id === b.dataset.book);
    const modes = [s.lessonOptions.offline ? ["offline", `대면 ${won(s.lessonOptions.offline.priceKrw)}`] : null, s.lessonOptions.online ? ["online", `온라인 ${won(s.lessonOptions.online.priceKrw)}`] : null].filter(Boolean);
    const v = await confirmDialog({
      title: `${s.title} 예약 요청`,
      body: "원하는 시간을 보내면 선생님이 확정하거나 다른 시간을 알려 줘요.",
      fields: [
        { key: "mode", label: "방식", type: "select", options: modes, value: modes[0][0] },
        { key: "at", label: "희망 날짜 · 시간", type: "datetime-local", required: true },
        { key: "note", label: "선생님께 남길 말(선택)", type: "textarea" },
      ],
      ok: "요청 보내기",
    });
    if (!v) return;
    busy(b, async () => {
      const at = new Date(v.at);
      if (!(at > new Date())) throw new Error("지금 이후 시간을 골라 주세요.");
      const { order } = await api.createLessonOrder(s.id, { mode: v.mode, startsAt: at.toISOString(), ...(v.note?.trim() ? { note: v.note.trim() } : {}) });
      toast("예약을 요청했어요. 선생님이 확정하면 알려 드려요");
      go(`/orders/${order.id}`);
    });
  });
  // 코멘트 노트(필기 악보 판매)는 코멘트 상품과 다른 것이라, 없을 때 '판매 중인 … 없어요'를 띄우면
  // 코멘트 상품까지 없는 것처럼 읽힌다. 판매 중인 노트가 있을 때만 칸을 보여 준다.
  api.notes({ expertId: params.id }).then(({ notes }) => {
    if (!notes.length) return;
    el.querySelector("#notes").innerHTML = String(
      html`<div class="lst">${notes.map((n) => html`<a href="/notes/${n.id}"><div class="gr"><b>${n.title}</b><small>${n.composer ? `${n.composer} · ` : ""}${n.pageCount}쪽 · 맛보기 ${n.previewPages.length}쪽</small></div><b>${won(n.priceKrw)}</b><span class="chev"></span></a>`)}</div>`,
    );
    el.querySelector("#notesPn").hidden = false;
  }).catch(() => {});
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
