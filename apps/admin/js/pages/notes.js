// 악보마켓 · 선생님 악보 판매(어드민 v8) — 상태별 목록, 줄을 누르면 모든 쪽을 보고 승인 · 반려 · 판매 중지한다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { mini, onTabs, tabsHtml } from "./kit.js";
import { closePanel, openPanel } from "./panel.js";

const TABS = [["pending", "검수 대기"], ["on_sale", "판매 중"], ["paused", "쉬는 중"], ["suspended", "판매 중지"], ["rejected", "반려"], ["draft", "작성 중"]];
const CHIP = { pending: "a", on_sale: "g", rejected: "r", suspended: "k", paused: "", draft: "" };
const NAME = Object.fromEntries(TABS);
const KIND = { annotated: "코멘트 노트", arrangement: "편곡", composition: "작곡" };
const BASIS = { own_work: "직접 만든 곡", licensed_or_expired: "허락받았거나 저작권이 끝난 곡" };

/** 악보마켓: 모든 악보. 위에 숫자 네 칸 */
export const notesPage = (el, ctx) => notesList(el, ctx, "/notes");
/** 선생님 악보 판매: 직접 편곡 · 작곡한 악보만 */
export const arrangementsPage = (el, ctx) => notesList(el, ctx, "/arrangements");

async function notesList(el, { query }, base) {
  const own = base === "/arrangements";
  const tab = NAME[query.status] ? query.status : "pending";
  el.innerHTML = String(html`${own ? "" : html`<div class="kpis" id="kpis"></div>`}<div id="tabs"></div>
    <p class="note">${own
      ? html`선생님이 직접 편곡 · 작곡한 악보예요. 올릴 때 <b>「원곡 저작권자의 허락을 받았거나 저작권이 끝난 곡」</b> 또는 <b>「제가 직접 만든 곡」</b> 확인이 필수이고, 운영팀 확인 뒤 판매돼요. 디지털 악보라 구매 후 환불이 없어요.`
      : html`<b>확인할 것</b> 손글씨에 학생 이름 · 학교 · 연락처가 남지 않았는지 · 바탕 악보의 저작권 · 맛보기에 보이는 범위 · 가격. 구매 후 환불이 없으니 판매 전에 꼼꼼히 봐 주세요.`}</p><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  const tabsEl = el.querySelector("#tabs");
  const drawTabs = (by) => {
    tabsEl.innerHTML = String(tabsHtml(TABS.map(([k, n]) => [k, n, by && !own ? by[k] ?? 0 : null]), tab));
    onTabs(tabsEl, (k) => (location.hash = `#${base}?status=${k}`));
  };
  drawTabs();
  let rows = [];
  const draw = () =>
    view(listEl, () => api.notes(tab), ({ notes, totals }) => {
      if (totals && !own) {
        drawTabs(totals.byStatus);
        el.querySelector("#kpis").innerHTML = String(html`${[["판매 중인 악보", totals.byStatus.on_sale ?? 0, "곡"], ["검수 대기", totals.byStatus.pending ?? 0, "곡"], ["누적 판매", totals.salesCount, "건"], ["누적 판매액", totals.salesKrw, "원"]].map(([n, v, u]) => html`<div class="kpi"><span>${n}</span><b>${Number(v).toLocaleString("ko-KR")}<small>${u}</small></b></div>`)}`);
      }
      rows = own ? notes.filter((n) => ["arrangement", "composition"].includes(n.kind)) : notes;
      if (!rows.length) return state.empty(`${NAME[tab]} 악보가 없어요`);
      return html`<div class="bar"><span class="cnt">${rows.length}곡</span></div><div class="tw"><table class="t"><colgroup><col style="width:17%"><col><col style="width:56px"><col style="width:100px"><col style="width:90px"><col style="width:120px"><col style="width:70px"><col style="width:100px"><col style="width:96px"></colgroup>
        <thead><tr><th>선생님</th><th>곡</th><th class="num">쪽</th><th class="num">가격</th><th>맛보기</th><th>저작권</th><th class="num">판매</th><th>올린 날</th><th>상태</th></tr></thead>
        <tbody>${rows.map((n) => html`<tr data-id="${n.id}"><td><b>${n.expertDisplayName ?? "-"}</b> <small>${n.category?.name ?? ""}</small></td><td class="wr"><b>${n.title}</b>${n.composer ? html` <small>${n.composer}</small>` : ""} <span class="chip">${KIND[n.kind] ?? "코멘트 노트"}</span></td>
          <td class="num">${n.pageCount}</td><td class="num">${won(n.priceKrw)}</td><td>1~${n.previewBars ?? 8}마디</td><td>${n.copyrightConfirmed ? html`<span class="chip g">확인 체크</span>` : html`<span class="chip a">확인 필요</span>`}</td><td class="num">${n.salesCount ?? 0}건</td><td>${dateText(n.createdAt)}</td><td><span class="chip ${CHIP[n.status] ?? ""}">${NAME[n.status] ?? n.status}</span></td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = (e) => {
    const n = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (n) openNote(n, draw);
  };
}

function openNote(n, redraw) {
  const p = openPanel();
  p.innerHTML = String(html`<div class="ph"><div><small>악보마켓 · ${n.expertDisplayName ?? "-"}</small><h2>${n.title}<span class="chip ${CHIP[n.status] ?? ""}">${NAME[n.status] ?? n.status}</span></h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      <div class="sec"><h4>악보 정보</h4><dl class="kv"><dt>종류</dt><dd>${KIND[n.kind] ?? "코멘트 노트"}</dd><dt>선생님</dt><dd>${n.expertDisplayName ?? "-"}</dd><dt>작곡가</dt><dd>${n.composer || "-"}</dd>
        <dt>분야</dt><dd>${n.category?.name ?? "-"}</dd><dt>쪽 수</dt><dd>${n.pageCount}쪽</dd><dt>가격</dt><dd>${won(n.priceKrw)} <small>선생님이 정함</small></dd><dt>판매</dt><dd>${n.salesCount ?? 0}건${n.salesKrw ? ` · ${won(n.salesKrw)}` : ""}</dd>
        <dt>맛보기</dt><dd>첫 쪽 1~${n.previewBars ?? 8}마디 · 나머지는 모자이크</dd>
        <dt>저작권 확인</dt><dd>${n.copyrightConfirmed ? `선생님이 확인함${n.copyrightBasis ? ` · ${BASIS[n.copyrightBasis]}` : ""}` : "확인 안 함"}</dd><dt>등록일</dt><dd>${dateText(n.createdAt, true)}</dd></dl></div>
      ${n.description ? html`<div class="sec"><h4>소개</h4><div class="note">${n.description}</div></div>` : ""}
      ${n.reviewNote ? html`<div class="sec"><h4>검수 메모</h4><div class="note">${n.reviewNote}</div></div>` : ""}
      ${n.status === "on_sale" || n.status === "paused" || n.status === "suspended" ? html`<div class="sec"><h4>최근 구매</h4><div id="buys"></div></div>` : ""}
      <div class="sec"><h4>사기 전에 보이는 맛보기</h4><div class="note" style="margin-bottom:8px">구매 전 회원에게는 이 그림만 나가요. 선명한 부분이 너무 많거나 모자이크 아래로 내용이 읽히면 반려해 주세요.</div><div id="pv"></div></div>
      <div class="sec"><h4>필기 쪽(원본)</h4><div id="pages"></div></div>
    </div>
    <div class="pf">
      ${n.status === "pending" ? html`<button type="button" class="btn p" data-act="approve">승인 · 판매 시작</button><button type="button" class="btn d" data-act="reject">반려</button>` : raw("")}
      ${n.status === "on_sale" || n.status === "paused" ? html`<button type="button" class="btn d" data-act="suspend">판매 중지</button>` : raw("")}
    </div>`);
  const buys = p.querySelector("#buys");
  if (buys)
    view(buys, () => api.notePurchases(n.id), ({ purchases }) =>
      html`${mini(["구매일", "구매자", ["금액", "num"], "구매 안내 동의"], purchases.map((b) => html`<tr><td>${dateText(b.paidAt, true)}</td><td>${b.buyerName ?? "-"}</td><td class="num">${won(b.amountKrw)}${b.status === "refunded" ? " (환불)" : ""}</td><td>${b.agreedAt ? dateText(b.agreedAt, true) : "기록 없음"}</td></tr>`), "아직 산 사람이 없어요")}<p class="ob8n">결제 즉시 수수료를 떼고 정산 확정돼요 · 환불 없음</p>`,
    );
  view(p.querySelector("#pages"), () => api.notePages(n.id), ({ pages, previewUrl }) => {
    p.querySelector("#pv").innerHTML = String(previewUrl ? html`<img src="${previewUrl}" alt="맛보기 이미지" style="width:100%;border:1px solid var(--line)">` : html`<div class="note">맛보기 이미지가 아직 없어요. 승인하면 첫 쪽으로 만들어요.</div>`);
    return pages.length
      ? html`${pages.map((pg) => html`<figure style="margin:0 0 12px"><figcaption class="cnt">${pg.pageNo}쪽${pg.preview ? " · 맛보기" : ""}</figcaption>${pg.url ? html`<img src="${pg.url}" alt="${pg.pageNo}쪽" style="width:100%;border:1px solid var(--line)">` : html`<div class="note">파일을 볼 수 없어요</div>`}</figure>`)}`
      : state.empty("올린 쪽이 없어요");
  });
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
      closePanel();
      redraw();
    });
  });
}
