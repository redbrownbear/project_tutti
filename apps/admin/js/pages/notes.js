// 코멘트 노트 검수 — 상태별 목록, 줄을 누르면 모든 쪽을 보고 승인 · 반려 · 판매 중지한다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { panelEl } from "./panel.js";

const TABS = [
  ["pending", "검수 대기"],
  ["on_sale", "판매 중"],
  ["paused", "판매 쉬는 중"],
  ["rejected", "반려"],
  ["suspended", "판매 중지"],
  ["draft", "작성 중"],
];
const CHIP = { pending: "a", on_sale: "g", rejected: "r", suspended: "k", paused: "", draft: "" };
const NAME = Object.fromEntries(TABS);
const KIND = { annotated: "코멘트 악보", arrangement: "편곡", composition: "작곡" };
const BASIS = { own_work: "직접 만든 곡", licensed_or_expired: "허락받았거나 저작권이 끝난 곡" };

export async function notesPage(el, { query }) {
  const tab = NAME[query.status] ? query.status : "pending";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/notes?status=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.notes(tab), ({ notes }) => {
      rows = notes;
      return notes.length
        ? html`<div class="bar"><span class="cnt">${notes.length}개</span></div><div class="tw"><table class="t"><colgroup><col><col style="width:16%"><col style="width:12%"><col style="width:10%"><col style="width:9%"><col style="width:12%"></colgroup>
            <thead><tr><th>종류 · 제목 · 작곡가</th><th>선생님</th><th>분야</th><th>가격</th><th>쪽</th><th>등록일</th></tr></thead>
            <tbody>${notes.map((n) => html`<tr data-id="${n.id}"><td><span class="chip">${KIND[n.kind] ?? "코멘트 악보"}</span> <b>${n.title}</b>${n.composer ? ` · ${n.composer}` : ""}</td><td>${n.expertDisplayName ?? "-"}</td><td>${n.category?.name ?? ""}</td><td>${won(n.priceKrw)}</td><td>${n.pageCount}</td><td>${dateText(n.createdAt)}</td></tr>`)}</tbody></table></div>`
        : state.empty(`${NAME[tab]} 노트가 없어요`);
    });
  await draw();
  listEl.onclick = (e) => {
    const tr = e.target.closest("tr[data-id]");
    const n = tr && rows.find((r) => r.id === tr.dataset.id);
    if (n) openPanel(n, draw);
  };
}

function openPanel(n, redraw) {
  const p = panelEl();
  p.innerHTML = String(html`<div class="ph"><div><small>코멘트 노트 · ${NAME[n.status] ?? n.status}</small><h2>${n.title}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      <div class="sec"><h4>노트</h4><dl class="kv"><dt>종류</dt><dd>${KIND[n.kind] ?? "코멘트 악보"}</dd><dt>선생님</dt><dd>${n.expertDisplayName ?? "-"}</dd><dt>작곡가</dt><dd>${n.composer || "-"}</dd>
        <dt>분야</dt><dd>${n.category?.name ?? "-"}</dd><dt>가격</dt><dd>${won(n.priceKrw)}</dd>
        <dt>맛보기</dt><dd>첫 쪽 1~${n.previewBars ?? 8}마디 · 나머지는 모자이크</dd>
        <dt>저작권 확인</dt><dd>${n.copyrightConfirmed ? `선생님이 확인함${n.copyrightBasis ? ` · ${BASIS[n.copyrightBasis]}` : ""}` : "확인 안 함"}</dd><dt>등록일</dt><dd>${dateText(n.createdAt, true)}</dd></dl></div>
      ${n.description ? html`<div class="sec"><h4>소개</h4><div class="note">${n.description}</div></div>` : ""}
      ${n.reviewNote ? html`<div class="sec"><h4>검수 메모</h4><div class="note">${n.reviewNote}</div></div>` : ""}
      ${n.status === "on_sale" || n.status === "paused" || n.status === "suspended" ? html`<div class="sec"><h4>최근 구매</h4><div id="buys"></div></div>` : ""}
      <div class="sec"><h4>사기 전에 보이는 맛보기</h4><div class="note" style="margin-bottom:8px">구매 전 회원에게는 이 그림만 나가요. 선명한 부분이 너무 많거나 모자이크 아래로 내용이 읽히면 반려해 주세요.</div><div id="pv"></div></div>
      <div class="sec"><h4>필기 쪽(원본)</h4><div id="pages"></div></div>
    </div>
    <div class="pf"><span class="sp"></span>
      ${n.status === "pending" ? html`<button type="button" class="btn d" data-act="reject">반려</button><button type="button" class="btn p" data-act="approve">승인</button>` : raw("")}
      ${n.status === "on_sale" || n.status === "paused" ? html`<button type="button" class="btn d" data-act="suspend">판매 중지</button>` : raw("")}
    </div>`);
  p.classList.add("on");
  const buys = p.querySelector("#buys");
  if (buys)
    view(buys, () => api.notePurchases(n.id), ({ purchases }) =>
      purchases.length
        ? html`<div class="tw"><table class="t"><thead><tr><th>구매일</th><th>구매자</th><th>금액</th><th>구매 안내 동의</th></tr></thead><tbody>${purchases.map((b) => html`<tr><td>${dateText(b.paidAt, true)}</td><td>${b.buyerName ?? "-"}</td><td>${won(b.amountKrw)}${b.status === "refunded" ? " (환불)" : ""}</td><td>${b.agreedAt ? dateText(b.agreedAt, true) : "기록 없음"}</td></tr>`)}</tbody></table></div><div class="note">결제 즉시 수수료(수수료 정책)를 떼고 정산 확정돼요 · 환불 없음</div>`
        : state.empty("아직 산 사람이 없어요"),
    );
  view(p.querySelector("#pages"), () => api.notePages(n.id), ({ pages, previewUrl }) => {
    p.querySelector("#pv").innerHTML = String(previewUrl ? html`<img src="${previewUrl}" alt="맛보기 이미지" style="width:100%;border:1px solid var(--line)">` : html`<div class="note">맛보기 이미지가 아직 없어요. 승인하면 첫 쪽으로 만들어요.</div>`);
    return pages.length
      ? html`${pages.map((pg) => html`<figure style="margin:0 0 12px"><figcaption class="cnt">${pg.pageNo}쪽${pg.preview ? " · 맛보기" : ""}</figcaption>${pg.url ? html`<img src="${pg.url}" alt="${pg.pageNo}쪽" style="width:100%;border:1px solid var(--line)">` : html`<div class="note">파일을 볼 수 없어요</div>`}</figure>`)}`
      : state.empty("올린 쪽이 없어요");
  });
  p.querySelector(".x").addEventListener("click", () => p.classList.remove("on"));
  p.querySelector(".pf").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    const v =
      act === "approve"
        ? await confirmDialog({ title: `'${n.title}' 승인`, body: "승인하면 바로 판매가 시작돼요.", fields: [{ key: "note", label: "메모(선택)", type: "textarea" }], ok: "승인" })
        : await confirmDialog({
            title: `'${n.title}' ${act === "reject" ? "반려" : "판매 중지"}`,
            body: act === "reject" ? "반려 사유는 선생님에게 그대로 보여요." : "판매를 멈춰요. 이미 산 사람은 계속 볼 수 있어요.",
            fields: [{ key: "reason", label: "사유", type: "textarea", required: true }],
            ok: act === "reject" ? "반려" : "판매 중지",
            danger: true,
          });
    if (!v) return;
    await busy(b, async () => {
      if (act === "approve") await api.approveNote(n.id, v.note?.trim() || undefined);
      else await api.reviewNote(n.id, act, v.reason.trim());
      toast(act === "approve" ? "승인했어요" : act === "reject" ? "반려했어요" : "판매를 중지했어요");
      p.classList.remove("on");
      redraw();
    });
  });
}
