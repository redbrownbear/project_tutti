// 코멘트 노트(필기 악보 판매) — 수강생: 노트 보기 · 맛보기 · 구매. 선생님: 노트 만들기 · 쪽 올리기 · 검수 요청 · 판매 멈춤.
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, state, toast, view, won } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { go } from "../router.js";

export const NOTE_STATUS = {
  draft: ["작성 중", "m"],
  pending: ["검수 중", "y"],
  on_sale: ["판매 중", "g"],
  paused: ["판매 멈춤", "m"],
  rejected: ["반려", "r"],
  suspended: ["판매 중지", "r"],
};
export const noteChip = (s) => html`<span class="st ${NOTE_STATUS[s]?.[1] ?? "m"}">${NOTE_STATUS[s]?.[0] ?? s}</span>`;

/** 쪽 그림. 잠긴 쪽은 흐린 자리만 */
async function drawPages(box, pages) {
  const urls = await Promise.all(pages.map((p) => (p.mediaId ? api.mediaAccess(p.mediaId).then((a) => a.url).catch(() => null) : null)));
  box.innerHTML = String(
    pages.length
      ? html`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px">${pages.map(
          (p, i) => html`<figure style="margin:0"><figcaption class="note">${p.pageNo}쪽${p.preview ? " · 맛보기" : ""}</figcaption>${
            urls[i]
              ? html`<a href="${urls[i]}" target="_blank" rel="noopener"><img src="${urls[i]}" alt="${p.pageNo}쪽" style="width:100%;border:1px solid var(--line)"></a>`
              : html`<div style="aspect-ratio:3/4;border:1px solid var(--line);background:repeating-linear-gradient(45deg,#ece6d8,#ece6d8 8px,#f5f1e7 8px,#f5f1e7 16px);display:grid;place-items:center" class="note">${p.locked ? "구매하면 열려요" : "열 수 없어요"}</div>`
          }<span data-page="${p.pageNo}"></span></figure>`,
        )}</div>`
      : state.empty("아직 쪽이 없어요"),
  );
}

/** 수강생: 노트 상세 */
export async function notePage(el, { params }) {
  const data = await view(
    el,
    () => api.note(params.id),
    ({ note: n }) => html`<div class="wrap"><div class="pgh"><a class="back" href="/teachers/${n.expertId}">${teacherName(n.expertDisplayName)}</a><div class="eyebrow">Comment Note</div>
      <h1>${n.title}</h1><p>${n.composer ? `${n.composer} · ` : ""}${n.category.name} · ${n.pageCount}쪽 · 맛보기 ${n.previewPages.length}쪽</p></div>
      <div class="cols"><div><div class="pn"><h3>소개</h3>${n.description ? html`<p style="white-space:pre-line">${n.description}</p>` : html`<p class="sub">소개가 없어요.</p>`}</div>
        <div class="pn"><h3>필기 악보</h3><div id="pages"></div></div></div>
      <aside class="stick"><div class="pn"><dl class="kv"><dt>가격</dt><dd>${won(n.priceKrw)}</dd></dl><div id="buy" style="margin-top:16px"></div></div></aside></div></div>`,
  );
  if (!data) return;
  const n = data.note;
  await whenReady();
  const pagesEl = el.querySelector("#pages");
  const buyEl = el.querySelector("#buy");
  if (!session.user) {
    pagesEl.innerHTML = String(state.empty("로그인하면 맛보기 쪽을 볼 수 있어요", "", html`<a class="b" href="/login?next=${encodeURIComponent(`/notes/${n.id}`)}">로그인</a>`));
    buyEl.innerHTML = String(html`<a class="b dk w" href="/login?next=${encodeURIComponent(`/notes/${n.id}`)}">로그인하고 구매하기</a>`);
    return;
  }
  const r = await api.notePages(n.id).catch((e) => (toast(e.message), null));
  if (!r) return;
  await drawPages(pagesEl, r.pages);
  const mine = n.expertId === session.me?.id;
  buyEl.innerHTML = String(
    r.purchased
      ? html`<p class="note">구매한 노트예요. 모든 쪽을 볼 수 있어요.</p>`
      : mine
        ? html`<a class="b w" href="/pro/notes/${n.id}">내 노트 관리</a>`
        : html`<button type="button" class="b dk w" id="buyBtn">${won(n.priceKrw)} 사기</button><p class="note" style="margin-top:8px">결제하면 바로 모든 쪽이 열려요. 복제 · 공유 · 재판매는 할 수 없어요.</p>`,
  );
  buyEl.querySelector("#buyBtn")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const ok = await confirmDialog({ title: `${won(n.priceKrw)} 사기`, body: "디지털 악보라 결제하면 바로 볼 수 있어서 구매 뒤 환불이 어려워요.", ok: "결제하기" });
      if (!ok) return;
      const { order } = await api.purchaseNote(n.id);
      await startPayment(order.id);
    }),
  );
}

export const NOTE_KIND = { annotated: "코멘트 악보", arrangement: "편곡", composition: "작곡" };
const COPYRIGHT_TEXT = {
  annotated: "원곡 저작권자의 허락을 받았거나 저작권이 끝난 곡이에요",
  arrangement: "원곡 저작권자의 허락을 받았거나 저작권이 끝난 곡이에요",
  composition: "제가 직접 만든 곡이에요",
};

/** 선생님: 내 노트 목록(상품 관리 안) */
export function renderMyNotes(box) {
  const draw = () =>
    view(box, () => api.myNotes(), ({ notes }) =>
      html`<p style="text-align:right;margin-bottom:12px"><button type="button" class="b sm dk" data-new>+ 노트 등록</button></p>${
        notes.length
          ? html`<div class="lst">${notes.map(
              (n) => html`<a href="/pro/notes/${n.id}">${noteChip(n.status)}<div class="gr"><b>${n.title}</b><small>${NOTE_KIND[n.kind] ?? "코멘트 악보"} · ${n.category.name} · ${n.pageCount}쪽 · ${won(n.priceKrw)}</small></div><span class="chev"></span></a>`,
            )}</div>`
          : state.empty("등록한 코멘트 노트가 없어요", "필기한 악보를 올려 팔 수 있어요. 운영팀 검수 뒤에 판매돼요.")
      }`,
    );
  draw();
  box.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-new]")) return;
    const cats = session.expert?.categories ?? [];
    if (!cats.length) return toast("프로필에 가르치는 분야가 없어요.");
    const v = await confirmDialog({
      title: "악보 등록",
      body: "임시 저장한 뒤 쪽 이미지를 올리고 검수를 요청해요. 운영팀 확인 뒤에 판매돼요.",
      fields: [
        { key: "kind", label: "종류", type: "select", options: Object.entries(NOTE_KIND), value: "annotated" },
        { key: "categoryId", label: "분야", type: "select", options: cats.map((c) => [c.id, c.name]), value: cats[0].id },
        { key: "title", label: "곡명", required: true },
        { key: "composer", label: "작곡가" },
        { key: "priceKrw", label: "가격(원, 1천 원 단위)", type: "number", required: true },
        { key: "description", label: "소개", type: "textarea" },
      ],
      ok: "임시 저장",
    });
    if (!v) return;
    await busy(null, async () => {
      const body = { kind: v.kind, categoryId: v.categoryId, title: v.title, priceKrw: v.priceKrw };
      if (v.composer) body.composer = v.composer;
      if (v.description) body.description = v.description;
      const { note } = await api.createNote(body);
      go(`/pro/notes/${note.id}`);
    });
  });
}

/** 선생님: 노트 편집 — 쪽 올리기 · 맛보기 쪽 · 저작권 확인 · 검수 요청 · 판매 멈춤/다시 */
export async function proNotePage(el, { params }) {
  const reload = () => proNotePage(el, { params });
  const data = await view(
    el,
    () => api.notePages(params.id),
    ({ note: n }) => {
      const editable = ["draft", "rejected", "paused", "on_sale"].includes(n.status);
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/pro/services">상품 관리</a><div>${noteChip(n.status)}</div><h1>${n.title}</h1>
        <p>${n.composer ? `${n.composer} · ` : ""}${n.category.name} · ${won(n.priceKrw)} · ${dateText(n.createdAt)} 등록</p></div>
        ${n.status === "rejected" && n.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>반려 사유</b><p style="margin-top:6px">${n.reviewNote}</p></div>` : ""}
        <div class="cols"><div><div class="pn"><h3>쪽 이미지 <small>${n.pageCount}쪽</small></h3>
          ${editable ? html`<p style="margin-bottom:12px"><label class="b sm" style="cursor:pointer">쪽 이미지 올리기<input type="file" id="up" accept="image/jpeg,image/png" multiple hidden></label> <small class="note">고른 순서대로 다음 쪽 번호가 붙어요</small></p>` : ""}
          <div id="pages"></div></div></div>
        <aside class="stick"><div class="pn">
          <label class="lab">맛보기 쪽(쉼표로 구분)</label><input class="inp" id="pv" value="${n.previewPages.join(", ")}" ${editable ? "" : "disabled"}>
          <label class="lab">악보마켓 한 줄 소개 <small class="note">60자</small></label><input class="inp" id="tg" maxlength="60" value="${n.tagline ?? ""}" placeholder="예: 페달 · 호흡 표시까지 꼼꼼히 적었어요" ${editable ? "" : "disabled"}>
          <label class="lab">포함 내용(쉼표로 구분, 8개까지)</label><input class="inp" id="inc" value="${(n.includes ?? []).join(", ")}" placeholder="예: 운지, 페달, 호흡, 해석 메모" ${editable ? "" : "disabled"}>
          <label class="lab" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cr" ${n.copyrightConfirmed ? "checked" : ""} ${editable ? "" : "disabled"}> ${COPYRIGHT_TEXT[n.kind] ?? COPYRIGHT_TEXT.annotated}</label>
          ${editable ? html`<button type="button" class="b w" id="save" style="margin-top:12px">저장</button>` : ""}
          <div style="display:grid;gap:8px;margin-top:8px">
            ${n.status === "draft" || n.status === "rejected" ? html`<button type="button" class="b dk w" data-step="submit">검수 요청</button>` : ""}
            ${n.status === "on_sale" ? html`<button type="button" class="b w" data-step="pause">판매 멈춤</button><a class="b w" href="/notes/${n.id}">수강생에게 보이는 화면</a>` : ""}
            ${n.status === "paused" ? html`<button type="button" class="b dk w" data-step="resume">판매 다시 시작</button>` : ""}
            ${n.status === "pending" ? html`<p class="note">운영팀이 검수하고 있어요.</p>` : ""}
          </div></div></aside></div></div>`;
    },
  );
  if (!data) return;
  const n = data.note;
  await drawPages(el.querySelector("#pages"), data.pages);
  if (["draft", "rejected", "paused", "on_sale"].includes(n.status)) {
    for (const s of el.querySelectorAll("[data-page]")) {
      s.innerHTML = String(html` <button type="button" class="lnk" data-del="${s.dataset.page}" style="background:none;border:0;color:var(--mute);font-size:12px">이 쪽 지우기</button>`);
    }
  }
  el.querySelector("#up")?.addEventListener("change", async (e) => {
    const files = [...e.target.files];
    let next = Math.max(0, ...data.pages.map((p) => p.pageNo)) + 1;
    try {
      for (const f of files) {
        const id = await uploadOne(f, undefined, undefined, "note_page");
        await api.setNotePage(n.id, next++, id);
      }
      toast(`${files.length}쪽을 올렸어요`);
    } catch (err) {
      toast(err.message);
    }
    reload();
  });
  const noteForm = () => ({
    previewPages: [...new Set(el.querySelector("#pv").value.split(",").map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0))],
    copyrightConfirmed: el.querySelector("#cr").checked,
  });
  const marketForm = () => ({
    tagline: el.querySelector("#tg").value.trim() || null,
    includes: [...new Set(el.querySelector("#inc").value.split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean))].slice(0, 8),
  });
  el.firstElementChild.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]");
    if (del)
      busy(del, async () => {
        await api.deleteNotePage(n.id, del.dataset.del);
        reload();
      });
    const st = e.target.closest("[data-step]");
    if (st)
      busy(st, async () => {
        // 검수 요청 전에 화면의 미리보기 쪽 · 저작권 확인을 먼저 저장한다(저장을 따로 안 눌렀어도)
        if (st.dataset.step === "submit" && el.querySelector("#cr")) await api.updateNote(n.id, noteForm());
        await api.noteStep(n.id, st.dataset.step);
        toast({ submit: "검수를 요청했어요", pause: "판매를 멈췄어요", resume: "다시 판매해요" }[st.dataset.step]);
        reload();
      });
    if (e.target.closest("#save"))
      busy(e.target.closest("#save"), async () => {
        await api.updateNote(n.id, noteForm());
        await api.setMarketCopy(n.id, marketForm());
        toast("저장했어요");
        reload();
      });
  });
}
