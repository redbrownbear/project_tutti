// 선생님 프로필 — 공개 프로필 · 판매 중인 상품. 소개 영상 · 학력 · 리뷰 · 레슨은 서버 준비 전이라 '준비 중'.
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { busy, html, state, view, won } from "../shared/ui.js";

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
      </aside></div></div>`;
    },
  );
  if (!data) return;
  // 서버에 아직 없는 부분은 같은 '준비 중' 모양으로 보여 준다
  view(el.querySelector("#media"), () => api.expertMedia(params.id), () => null);
  view(el.querySelector("#creds"), () => api.expertFilters(params.id), () => null);
  view(el.querySelector("#reviews"), () => api.expertReviews(params.id), () => null);
  view(el.querySelector("#lesson"), () => api.lessons(params.id), () => null);
  el.querySelector("#fav").addEventListener("click", (e) => busy(e.currentTarget, () => api.toggleFavorite(params.id)));
}
