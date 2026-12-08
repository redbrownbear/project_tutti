// 선생님 프로필 — 공개 프로필 · 판매 중인 상품. 소개 영상 · 학력 · 레슨은 서버 준비 전이라 '준비 중'.
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, state, toast, view, won } from "../shared/ui.js";

export async function teacherPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const [{ expert }, { services }] = await Promise.all([api.expert(params.id), api.expertServices(params.id)]);
      return { expert, services };
    },
    ({ expert: t, services }) => {
      const name = t.displayName || "이름 없음";
      return html`<section class="tph"><span class="gl" aria-hidden="true">${name[0]}</span><div class="wrap">
      <a class="back" href="#/">선생님 찾기</a>
      <div class="tp">${(t.categories ?? []).map((c) => c.name).join(" · ")}</div>
      <h1>${name}</h1><p class="ttl">${t.headline ?? ""}</p></div></section>
      <div class="wrap"><div class="cols" style="padding-top:34px"><div>
        <div class="pn"><h3>선생님 한마디</h3>${t.bio ? html`<p class="quote" style="white-space:pre-line">${t.bio}</p>` : html`<p class="sub">아직 소개 글이 없어요.</p>`}</div>
        <div class="pn"><h3>연주 · 수업 영상</h3><div id="media"></div></div>
        <div class="pn"><h3>경력 · 재직 학교</h3><div id="creds"></div></div>
        <div class="pn"><h3>리뷰</h3><div id="reviews"></div></div>
      </div><aside class="stick">
        ${services.length
          ? services.map(
              (s) => html`<div class="prod"><div class="pt"><span>${s.title}</span><b>${won(s.priceKrw)}</b></div>
              <p>${s.description ?? ""}${s.description ? html`<br>` : ""}<small class="note">${s.category?.name ?? ""} · 올리는 자료: ${MEDIA_TYPE[s.mediaType] ?? s.mediaType}</small></p>
              <a class="b dk w" href="#/request/${s.id}?t=${t.id}">코멘트 받기</a></div>`,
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
  view(el.querySelector("#media"), () => api.expertMedia(params.id), () => null);
  view(el.querySelector("#creds"), () => api.expertFilters(params.id), () => null);
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), ({ reviews, summary }) =>
    reviews.length
      ? html`<p style="margin-bottom:14px"><b style="font-size:22px">★ ${summary.averageStars ?? "-"}</b> <span class="sub">리뷰 ${summary.reviewCount}개 · 받은 코멘트 ${summary.completedCount}건</span></p>
        <div class="tl">${reviews.map(
          (r) => html`<div><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)} <small style="display:inline">${r.author} · ${r.serviceTitle} · ${dateText(r.createdAt)}</small></b>
            ${r.tags.length ? html`<p class="chips" style="margin:6px 0">${r.tags.map((t) => html`<span class="chip">${t}</span>`)}</p>` : ""}
            ${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}</div>`,
        )}</div>`
      : state.empty("아직 리뷰가 없어요", summary.completedCount ? `받은 코멘트 ${summary.completedCount}건` : ""),
  );
  view(el.querySelector("#lesson"), () => api.lessons(params.id), () => null);
  // 찜: 로그인했으면 지금 상태를 받아 버튼에 보여 주고, 누르면 바꾼다
  const favBtn = el.querySelector("#fav");
  let fav = false;
  const drawFav = () => (favBtn.textContent = fav ? "♥ 찜한 선생님" : "찜하기");
  await whenReady();
  if (session.user) api.favoriteIds().then(({ ids }) => ((fav = ids.includes(params.id)), drawFav())).catch(() => {});
  favBtn.addEventListener("click", (e) => {
    if (!session.user) return void (location.hash = `#/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
    busy(e.currentTarget, async () => {
      await api.setFavorite(params.id, !fav);
      fav = !fav;
      drawFav();
      toast(fav ? "찜했어요. 마이 → 찜한 선생님에서 볼 수 있어요" : "찜을 해제했어요");
    });
  });
  el.querySelector("#rep").addEventListener("click", async (e) => {
    if (!session.user) return void (location.hash = `#/login?next=${encodeURIComponent(`/teachers/${params.id}`)}`);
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
