// 제출물 보기 · 코멘트 — 원본은 5분짜리 보기 주소로 재생하고, 영상 · 녹음 원본은 정해진 횟수만큼 내려받을 수 있다.
// 선생님은 작성 중(in_review)일 때 시간 · 위치 · 일반 코멘트와 쪽별 필기 이미지 · 평점 · 한줄평을 남긴다.
// 수강생은 코멘트가 도착한 뒤에 필기 이미지 · 평점을 본다(서버가 그 전에는 주지 않는다).
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { busy, confirmDialog, dateText, html, msText, raw, state, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { mountYoutube } from "../youtube.js";

/** 선생님이 코멘트를 쓸 수 있는 때: 작성 중, 또는 보낸 뒤 학생 보완 요청에 답하는 동안 */
const SCORE_KEYS = [["accuracy", "정확성 · 음정"], ["rhythm", "리듬 · 템포"], ["tone", "음색 · 터치"], ["pedal", "페달 · 소리 조절"], ["interpretation", "해석 · 프레이징"]];
const PURPOSE = { univ_exam: "음대 입시", arts_school_exam: "예중 · 예고 입시", competition: "콩쿠르", recital: "연주회 · 오디션", hobby: "취미", other: "기타" };
/** 앱 v14 신청 정보: 곡 · 목적 · 익명 · 점수 요청 */
function requestInfo(s) {
  const piece = [s.piece?.composer, s.piece?.title, s.piece?.movement].filter(Boolean).join(" · ");
  const bits = [piece, s.piece?.purpose ? `목적: ${PURPOSE[s.piece.purpose] ?? s.piece.purpose}` : "", s.anonymous ? "익명 신청" : "", s.wantScores ? "항목별 점수 요청" : ""].filter(Boolean);
  return bits.length ? html`<p class="chips" style="margin-top:6px">${bits.map((b) => html`<span class="chip">${b}</span>`)}</p>` : "";
}
const writable = (o) => o.myRole === "expert" && (o.status === "in_review" || (o.status === "feedback_completed" && o.fixRequestOpen));

export async function viewerPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const { submission: s } = await api.submission(params.id);
      const [{ comments }, { order }] = await Promise.all([api.comments(s.id), api.order(s.orderId)]);
      return { s, comments, order };
    },
    ({ s, order }) => {
      const expert = order.myRole === "expert";
      const canWrite = writable(order);
      return html`<div class="wrap"><div class="pgh" style="padding-bottom:20px"><a class="back" href="/orders/${s.orderId}">주문 상세</a>
        <div class="eyebrow">${expert ? "Write Comments" : "Comments"}</div><h1>${s.seq}번째 제출 · ${MEDIA_TYPE[s.media.fileType] ?? s.media.fileType}</h1>
        ${requestInfo(s)}
        ${s.note ? html`<p style="white-space:pre-line">수강생 질문: “${s.note}”</p>` : ""}
        ${s.youtube ? html`<p class="note">유튜브 링크로 낸 영상이에요. <a href="${s.youtube.url}" target="_blank" rel="noopener">유튜브에서 열기</a></p>` : ""}
        ${!s.youtube && !s.media.expired && (s.media.fileType === "video" || s.media.fileType === "audio") ? html`<p><button type="button" class="b sm" id="dl">원본 내려받기</button> <small class="note">내려받은 파일은 아래에서 열어 재생해요. 내려받기는 횟수가 정해져 있어요. 보관 기간이 지나면 받을 수 없어요.</small></p>` : ""}</div>
        <div class="cols"><div>
          <div class="pn player" id="player">${s.media.expired ? state.empty("보관 기간이 지나 원본을 볼 수 없어요", "코멘트 기록은 그대로 남아 있어요.") : state.loading("원본을 여는 중이에요")}</div>
          ${s.score ? html`<div class="pn"><h3>올린 악보</h3><div id="score">${s.score.expired ? state.empty("보관 기간이 지나 악보를 볼 수 없어요") : state.loading("악보를 여는 중이에요")}</div></div>` : ""}
          <div class="pn"><h3>필기한 악보 · 평점 · 한줄평</h3><div id="pages"></div></div>
        </div><aside class="stick">
          <div class="pn"><h3>코멘트 <small id="cnt"></small></h3><div id="list"></div></div>
          ${canWrite ? html`<div class="pn"><h3>코멘트 남기기</h3>
            <textarea class="inp" id="body" maxlength="5000" placeholder="${s.media.fileType === "image" ? "이미지를 누르면 그 자리에 남겨요" : "재생 중인 시간에 남겨요"}"></textarea>
            <div class="row" style="margin-top:10px">${s.media.fileType === "audio" || s.media.fileType === "video" ? html`<input class="inp" id="at" placeholder="0:00" inputmode="numeric" aria-label="코멘트 시간(분:초)" style="width:76px"><button type="button" class="b sm dk" data-add="time">이 시간에 남기기</button>` : ""}<button type="button" class="b sm" data-add="general">전체 코멘트로 남기기</button></div>
            ${s.media.fileType === "audio" || s.media.fileType === "video" ? html`<p class="note" style="margin-top:8px">시간 칸을 비우면 재생 중인 시간에 남겨요.</p>` : ""}
            ${order.fixRequestOpen ? html`<p class="note" style="margin-top:8px">학생이 보완을 요청했어요. 코멘트를 고친 뒤 주문 화면에서 '고쳐서 다시 보내기'를 눌러 주세요.</p>` : ""}</div>` : ""}
        </aside></div></div>`;
    },
  );
  if (!data) return;
  const { s } = data;
  let comments = data.comments ?? [];
  const canWrite = writable(data.order);
  window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: data.order.myRole }));
  // 수강생은 코멘트가 도착하기 전에는 필기 · 평점을 받지 못한다(서버가 주지 않음) — '없어요' 대신 기다리는 안내
  const waiting = s.order.myRole !== "expert" && !["feedback_completed", "completed"].includes(s.order.status);
  const playerEl = el.querySelector("#player");
  let media = null;
  let pos = null;

  const pagesEl = el.querySelector("#pages");
  let feedback = data.order.feedback;
  // 필기 쪽은 첨부(attachment) + 쪽 번호가 있는 코멘트다
  async function drawPages() {
    const pages = comments.filter((c) => c.attachment && c.pageNo).sort((a, b) => a.pageNo - b.pageNo);
    const urls = await Promise.all(pages.map((c) => api.mediaAccess(c.attachment.mediaId).then((a) => a.url).catch(() => null)));
    const rule = data.order.ratingRule ?? { max: 10, step: 0.5 };
    const RATINGS = Array.from({ length: Math.round(rule.max / rule.step) + 1 }, (_, i) => +(i * rule.step).toFixed(2));
    pagesEl.innerHTML = String(html`
      ${feedback?.rating != null || feedback?.headline
        ? html`<div class="kv" style="margin-bottom:14px">${feedback.rating != null ? html`<div style="font-family:var(--wm);font-size:34px">${feedback.rating}<small class="note" style="font-size:14px"> / ${rule.max}</small></div>` : ""}${feedback.headline ? html`<p class="quote">“${feedback.headline}”</p>` : ""}</div>`
        : canWrite || waiting ? "" : html`<p class="note" style="margin-bottom:10px">평점 · 한줄평은 남기지 않았어요.</p>`}
      ${feedback?.scores && !canWrite ? html`<dl class="kv" style="margin-bottom:14px">${SCORE_KEYS.filter(([k]) => feedback.scores[k] != null).map(([k, n]) => html`<dt>${n}</dt><dd>${feedback.scores[k]} / 100</dd>`)}</dl>` : ""}
      ${canWrite
        ? html`<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:14px"><select class="inp" id="rt" style="width:auto"><option value="">평점 없음</option>${RATINGS.map((r) => html`<option value="${r}" ${feedback?.rating === r ? raw("selected") : ""}>${r}</option>`)}</select>
            <input class="inp" id="hl" maxlength="40" placeholder="한줄평(40자)" value="${feedback?.headline ?? ""}" style="flex:1;min-width:200px"><button type="button" class="b sm dk" id="saveFb">평점 저장</button></div>
          ${s.wantScores || feedback?.scores ? html`<div style="margin-bottom:14px"><p class="note" style="margin-bottom:6px">${s.wantScores ? "학생이 항목별 점수를 요청했어요(100점 만점, 비우면 빼요)." : "항목별 점수(100점 만점)"}</p><div class="crow2">${SCORE_KEYS.map(([k, n]) => html`<label class="lab" style="display:flex;gap:6px;align-items:center"><span style="flex:1">${n}</span><input class="inp" data-score="${k}" type="number" min="0" max="100" step="1" inputmode="numeric" value="${feedback?.scores?.[k] ?? ""}" style="width:80px"></label>`)}</div></div>` : ""}
          <div class="row" style="gap:8px;margin-bottom:14px"><label class="b sm" style="cursor:pointer">필기 이미지 올리기<input type="file" id="pg" accept="image/jpeg,image/png" multiple hidden></label><small class="note">고른 순서대로 다음 쪽 번호가 붙어요</small></div>`
        : ""}
      ${pages.length
        ? html`${pages.map((c, i) => html`<figure style="margin:0 0 14px"><figcaption class="note">${c.pageNo}쪽${canWrite ? html` · <button type="button" class="lnk" data-del="${c.id}">지우기</button>` : ""}</figcaption>${urls[i] ? html`<img src="${urls[i]}" alt="${c.pageNo}쪽 필기" style="width:100%;border:1px solid var(--line)">` : html`<p class="sub">이미지를 열 수 없어요(보관 기간이 지났을 수 있어요).</p>`}</figure>`)}`
        : state.empty(canWrite ? "아직 올린 필기 쪽이 없어요" : waiting ? "코멘트가 도착하면 여기에서 볼 수 있어요" : "필기한 악보가 없어요")}`);
    pagesEl.querySelector("#saveFb")?.addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        const rv = pagesEl.querySelector("#rt").value;
        const scoreEls = [...pagesEl.querySelectorAll("[data-score]")];
        const scores = {};
        for (const x of scoreEls) {
          if (x.value === "") continue;
          const v = Number(x.value);
          if (!Number.isInteger(v) || v < 0 || v > 100) throw new Error("점수는 0~100 사이 정수로 적어 주세요.");
          scores[x.dataset.score] = v;
        }
        ({ feedback } = await api.saveFeedback(s.orderId, {
          rating: rv === "" ? null : Number(rv),
          headline: pagesEl.querySelector("#hl").value.trim() || null,
          ...(scoreEls.length ? { scores: Object.keys(scores).length ? scores : null } : {}),
        }));
        toast("평점 · 한줄평 · 점수를 저장했어요");
        drawPages();
      }),
    );
    pagesEl.querySelector("#pg")?.addEventListener("change", async (e) => {
      const files = [...e.target.files];
      let next = Math.max(0, ...pages.map((c) => c.pageNo)) + 1;
      for (const f of files) {
        try {
          toast(`${next}쪽 올리는 중이에요…`);
          const mediaId = await uploadOne(f, undefined, undefined, "feedback_page");
          const { comment } = await api.addComment(s.id, { targetType: "general", attachmentFileId: mediaId, pageNo: next });
          comments = comments.concat(comment);
          next += 1;
        } catch (err) {
          toast(err?.message ?? "올리지 못했어요");
          break;
        }
      }
      drawComments();
      drawPages();
    });
  }
  drawPages();

  function drawComments() {
    el.querySelector("#cnt").textContent = String(comments.filter((c) => !(c.attachment && c.pageNo)).length);
    const sorted = comments.filter((c) => !(c.attachment && c.pageNo)).sort((a, b) => (a.atMs ?? -1) - (b.atMs ?? -1));
    el.querySelector("#list").innerHTML = String(
      sorted.length
        ? html`<div>${sorted.map(
            (c) => html`<div class="cmt">${c.targetType === "time" ? html`<button type="button" class="at" data-seek="${c.atMs}">${msText(c.atMs)}</button>` : c.targetType === "position" ? html`<span class="at">위치</span>` : html`<span class="at">전체</span>`}
              ${c.body ?? (c.voice ? "음성 코멘트" : "")}
              <br><small class="note">${dateText(c.createdAt, true)}</small>${canWrite ? html` <button type="button" class="lnk" data-del="${c.id}">지우기</button>` : ""}</div>`,
          )}</div>`
        : state.empty(canWrite ? "아직 남긴 코멘트가 없어요" : waiting ? "선생님 코멘트를 기다리고 있어요" : "아직 코멘트가 없어요"),
    );
  }
  drawComments();

  // 악보 원본은 선생님이 내려받아 필기할 수 있다(연주 영상은 재생만).
  if (s.score && !s.score.expired) {
    view(el.querySelector("#score"), () => api.mediaAccess(s.score.id), (a) =>
      s.score.fileType === "image"
        ? html`<img src="${a.url}" alt="올린 악보" style="max-width:100%"><p style="margin-top:8px"><a class="b sm" href="${a.url}" target="_blank" rel="noopener">원본 열기</a></p>`
        : html`<a class="b" href="${a.url}" target="_blank" rel="noopener">악보 PDF 열기</a>`,
    );
  }

  // 원본 내려받기 횟수(2026-12-10 회의: 약 5번, 정책값). 서버가 남은 횟수를 같이 준다(null이면 제한 없음)
  const dlBtn = el.querySelector("#dl");
  let dlLeft = null;
  const showLeft = (d) => {
    if (!dlBtn || !d) return;
    dlLeft = d.remaining ?? null;
    dlBtn.textContent = dlLeft === null ? "원본 내려받기" : dlLeft > 0 ? `원본 내려받기 · ${dlLeft}번 남음` : "원본 내려받기 · 다 썼어요";
    dlBtn.disabled = dlLeft === 0;
  };
  dlBtn?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const a = await api.mediaAccess(s.media.id, true);
      showLeft(a.downloads);
      location.href = a.url; // 저장소가 파일로 내려 준다(재생 대신 저장)
    }).then(() => dlBtn && (dlBtn.disabled = dlLeft === 0)),
  );

  if (s.youtube) {
    mountYoutube(playerEl, s.youtube.id)
      .then((p) => (media = p))
      .catch(() => (playerEl.innerHTML = String(html`<p class="sub">유튜브 재생기를 열지 못했어요.</p><a class="b" href="${s.youtube.url}" target="_blank" rel="noopener">유튜브에서 열기</a>`)));
  } else if (!s.media.expired) {
    // 영상 · 음성은 서버에서 흘려 보내지 않는다(볼 때마다 전송 비용). 선생님 · 수강생 모두 가진 파일(내려받은 원본, 수강생은 올린 원본)을 열어 재생한다(2026-12-11 결정)
    const localPlay = s.media.fileType === "video" || s.media.fileType === "audio";
    view(playerEl, () => api.mediaAccess(s.media.id), (a) => {
      showLeft(a.downloads);
      const t = s.media.fileType;
      if (localPlay)
        return html`<div class="localplay"><p class="sub">${data.order.myRole === "expert" ? "위 '원본 내려받기'로 받은 파일을 열면 여기서 재생돼요. 재생하면서 시간 코멘트를 남길 수 있어요." : "올린 원본 파일(또는 위 '원본 내려받기'로 받은 파일)을 열면 여기서 재생돼요. 코멘트 시간을 누르면 그 자리로 가요."}</p>
          <label class="b dk">${data.order.myRole === "expert" ? "내려받은 파일 열기" : "내 영상 파일 열기"}<input type="file" id="localFile" accept="${t === "video" ? "video/*" : "audio/*"}" hidden></label></div>`;
      if (t === "video") return html`<video controls controlsList="nodownload" preload="metadata" src="${a.url}"></video>`;
      if (t === "audio") return html`<audio controls controlsList="nodownload" preload="metadata" src="${a.url}"></audio>`;
      if (t === "image") return html`<img src="${a.url}" alt="제출한 이미지" style="cursor:${canWrite ? "crosshair" : "default"}">`;
      return html`<p class="sub">이 형식은 화면에서 바로 볼 수 없어요.</p><a class="b" href="${a.url}" target="_blank" rel="noopener">새 창에서 열기</a>`;
    }).then(() => {
      playerEl.querySelector("#localFile")?.addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        if (media?.src?.startsWith("blob:")) URL.revokeObjectURL(media.src);
        const tag = s.media.fileType === "audio" ? "audio" : "video";
        const m = document.createElement(tag);
        m.controls = true;
        m.preload = "metadata";
        m.src = URL.createObjectURL(f);
        const wrap = playerEl.querySelector(".localplay");
        wrap.replaceChildren(m);
        const again = document.createElement("label");
        again.className = "lnk";
        again.textContent = "다른 파일 열기";
        again.append(e.target);
        wrap.append(again);
        media = m;
      });
      media = playerEl.querySelector("video, audio");
      const img = playerEl.querySelector("img");
      if (img && canWrite) {
        img.addEventListener("click", (e) => {
          const r = img.getBoundingClientRect();
          pos = { positionX: +((e.clientX - r.left) / r.width).toFixed(4), positionY: +((e.clientY - r.top) / r.height).toFixed(4) };
          addComment("position");
        });
      }
    });
  }

  async function addComment(type, btn) {
    const body = el.querySelector("#body").value.trim();
    if (!body) {
      toast("코멘트 내용을 적어 주세요.");
      return;
    }
    const input = { targetType: type, body };
    if (type === "time") {
      // 시간 칸(분:초)을 적었으면 그 시간, 아니면 재생 중인 시간. 재생기가 없으면 시간을 꼭 적어야 한다
      const typed = el.querySelector("#at")?.value.trim();
      const m = typed ? /^(?:(\d+):)?(\d{1,2}):(\d{2})$|^(\d+)$/.exec(typed) : null;
      if (typed && !m) return void toast("시간은 1:10 처럼 분:초로 적어 주세요.");
      if (m) input.atMs = (m[4] != null ? Number(m[4]) : (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]))) * 1000;
      else if (media) input.atMs = Math.round(media.currentTime * 1000);
      else return void toast("재생기를 열 수 없어 시간을 적어 주세요 (예: 1:10).");
    }
    if (type === "position") Object.assign(input, pos);
    await busy(btn, async () => {
      const { comment } = await api.addComment(s.id, input);
      comments = comments.concat(comment);
      el.querySelector("#body").value = "";
      if (el.querySelector("#at")) el.querySelector("#at").value = "";
      drawComments();
    });
  }

  el.addEventListener("click", async (e) => {
    const seek = e.target.closest("[data-seek]");
    if (seek && media) {
      media.currentTime = Number(seek.dataset.seek) / 1000;
      media.play().catch(() => {});
    }
    const add = e.target.closest("[data-add]");
    if (add) addComment(add.dataset.add, add);
    const del = e.target.closest("[data-del]");
    if (del && (await confirmDialog({ title: "코멘트 지우기", ok: "지우기", danger: true }))) {
      await busy(del, async () => {
        await api.deleteComment(del.dataset.del);
        comments = comments.filter((c) => c.id !== del.dataset.del);
        drawComments();
        drawPages();
      });
    }
  });
}
