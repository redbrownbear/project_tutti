// 악보마켓 · 선생님 악보 판매(어드민 v8) — 상태별 목록, 줄을 누르면 모든 쪽을 보고 승인 · 반려 · 판매 중지한다.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { busy, confirmDialog, html, raw, state, toast, view, won } from "../shared/ui.js";
import { link, maxText, mini, onFilter, onTabs, orderNo, reasonFields, reasonText, select, tabsHtml } from "./kit.js";
import { closePanel, openPanel } from "./panel.js";

const TABS = [["pending", "검수 대기"], ["on_sale", "판매 중"], ["paused", "쉬는 중"], ["suspended", "판매 중지"], ["rejected", "반려"], ["draft", "작성 중"]];
const CHIP = { pending: "a", on_sale: "g", rejected: "r", suspended: "k", paused: "", draft: "" };
const NAME = Object.fromEntries(TABS);
const KIND = { annotated: "코멘트 노트", arrangement: "편곡", composition: "작곡" };
const BASIS = { own_work: "직접 만든 곡", licensed_or_expired: "허락받았거나 저작권이 끝난 곡" };

const REJECT_WHY = ["저작권 확인 필요(보호기간 안의 곡 · 출판사 판 스캔)", "본인 필기가 아님", "맛보기 범위 초과(최대 8마디)", "가격이 정책 범위를 벗어남", "화질 불량 · 쪽 누락", "서비스 밖 연락처 · 홍보"];
const STOP_WHY = ["저작권 신고 확인", "학생 신고", "선생님 요청", "기타"];

/** 악보마켓: 모든 악보. 위에 숫자 네 칸 */
export async function notesPage(el, { query }) {
  const tab = NAME[query.status] ? query.status : "pending";
  const q = query.q ?? "";
  el.innerHTML = String(html`<div class="g4" id="kpis"></div><div id="tabs"></div>
    <form class="bar" id="f"><input type="hidden" name="status" value="${tab}"><input class="in q" name="q" value="${q}" placeholder="곡명 · 작곡가 · 선생님 검색" aria-label="곡명 · 작곡가 · 선생님 검색"><span class="sp"></span><span class="cnt" id="n"></span></form>
    <p class="note"><b>확인할 것</b> 손글씨에 <b>학생 이름 · 학교 · 실수 내용</b>이 남지 않았는지 먼저 봐요. 그 밖에 선생님 본인의 코멘트 노트인지 · 바탕 악보의 저작권(작곡가 사후 70년이 지났는지, 출판사 판을 그대로 스캔하지 않았는지) · 맛보기 구절과 가격이 정책 범위 안인지 · 서비스 밖 연락처가 적혀 있지 않은지. 구매 후 환불이 없으니 판매 전에 꼼꼼히 봐 주세요.</p><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  const tabsEl = el.querySelector("#tabs");
  const drawTabs = (by) => {
    tabsEl.innerHTML = String(tabsHtml(TABS.map(([k, n]) => [k, n, by ? by[k] ?? 0 : null]), tab));
    onTabs(tabsEl, (k) => (location.hash = link("/notes", { status: k, q })));
  };
  drawTabs();
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/notes", v)));
  let rows = [];
  const draw = () =>
    view(listEl, () => api.notes(tab), ({ notes, totals }) => {
      if (totals) {
        drawTabs(totals.byStatus);
        el.querySelector("#kpis").innerHTML = String(html`${[["판매 중인 악보", totals.byStatus.on_sale ?? 0, "곡"], ["검수 대기", totals.byStatus.pending ?? 0, "곡"], ["누적 판매", totals.salesCount, "건"], ["누적 판매액", totals.salesKrw, "원"]].map(([n, v, u]) => html`<div class="stat m"><span>${n}</span><b>${Number(v).toLocaleString("ko-KR")}<small>${u}</small></b></div>`)}`);
      }
      rows = notes.filter((n) => found(n, q));
      el.querySelector("#n").textContent = `${rows.length}곡`;
      if (!rows.length) return state.empty(`${NAME[tab]} 악보가 없어요`);
      return html`<div class="tw"><table class="t"><colgroup><col style="width:98px"><col style="width:15%"><col><col style="width:56px"><col style="width:100px"><col style="width:96px"><col style="width:112px"><col style="width:70px"><col style="width:112px"><col style="width:100px"></colgroup>
        <thead><tr><th>미리 보기</th><th>선생님</th><th>곡</th><th class="num">쪽</th><th class="num">가격</th><th>맛보기</th><th>저작권</th><th class="num">판매</th><th>올린 날</th><th>상태</th></tr></thead>
        <tbody>${rows.map((n) => html`<tr data-id="${n.id}"><td><span class="th sc">♪</span></td><td><b>${n.expertDisplayName ?? "-"}</b> <small>${n.category?.name ?? ""}</small></td><td class="wr"><b>${n.title}</b>${n.composer ? html`<br><small>${n.composer}</small>` : ""}${n.kind && n.kind !== "annotated" ? html` <span class="chip">${KIND[n.kind]}</span>` : ""}</td>
          <td class="num">${n.pageCount}</td><td class="num">${won(n.priceKrw)}</td><td>1~${n.previewBars ?? 8}마디</td><td>${rights(n)}</td><td class="num">${n.salesCount ?? 0}건</td><td>${dateText(n.createdAt)}</td><td>${chip(n)}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  openOnClick(listEl, () => rows, draw);
}

/** 선생님 악보 판매: 직접 편곡 · 작곡한 악보만. 상태는 탭 대신 고르기 한 칸 */
export async function arrangementsPage(el, { query }) {
  const status = NAME[query.status] ? query.status : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`<form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="곡명 · 작곡가 · 선생님 검색" aria-label="곡명 · 작곡가 · 선생님 검색">${select("status", "상태", [["", "상태 전체"], ...TABS], status)}<span class="sp"></span><span class="cnt" id="n"></span></form>
    <p class="note"><b>확인할 것</b> 올릴 때 고른 <b>「원곡 저작권자의 허락을 받았거나 저작권이 끝난 곡」</b> 또는 <b>「제가 직접 만든 곡」</b>이 맞는지. 확인한 뒤에 판매돼요.</p><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/arrangements", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => Promise.all((status ? [status] : TABS.map(([k]) => k)).map((s) => api.notes(s))), (res) => {
      rows = res.flatMap((r) => r.notes).filter((n) => ["arrangement", "composition"].includes(n.kind) && found(n, q));
      el.querySelector("#n").textContent = `${rows.length}곡`;
      if (!rows.length) return state.empty("선생님이 편곡 · 작곡한 악보가 없어요");
      return html`<div class="tw"><table class="t"><colgroup><col style="width:108px"><col><col style="width:110px"><col style="width:30%"><col style="width:80px"><col style="width:110px"></colgroup>
        <thead><tr><th>번호</th><th>악보</th><th class="num">가격</th><th>저작권 확인</th><th class="num">판매</th><th>상태</th></tr></thead>
        <tbody>${rows.map((n) => html`<tr data-id="${n.id}"><td class="mono">${orderNo(n.id)}</td><td class="wr"><b>${n.title}</b> <span class="chip">${KIND[n.kind]}</span><br><small>${n.expertDisplayName ?? "-"} · ${n.category?.name ?? ""} · ${n.pageCount}쪽</small></td><td class="num">${won(n.priceKrw)}</td>
          <td class="wr">${n.copyrightConfirmed ? BASIS[n.copyrightBasis] ?? "선생님이 확인함" : html`<span class="chip a">확인 필요</span>`}</td><td class="num">${n.salesCount ?? 0}건</td><td>${chip(n)}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  openOnClick(listEl, () => rows, draw);
}

const found = (n, q) => !q || [n.title, n.composer, n.expertDisplayName].some((t) => (t ?? "").toLowerCase().includes(q.toLowerCase()));
const chip = (n) => html`<span class="chip ${CHIP[n.status] ?? ""}">${NAME[n.status] ?? n.status}</span>`;
const rights = (n) => (n.copyrightConfirmed ? html`<span class="chip g">확인 체크</span>` : html`<span class="chip a">확인 필요</span>`);
function openOnClick(listEl, rows, redraw) {
  listEl.onclick = (e) => {
    const n = rows().find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (n) openNote(n, redraw);
  };
}

function openNote(n, redraw) {
  const p = openPanel();
  p.innerHTML = String(html`<div class="ph"><div><small>악보마켓 · ${n.expertDisplayName ?? "-"}</small><h2>${n.title}<span class="chip ${CHIP[n.status] ?? ""}">${NAME[n.status] ?? n.status}</span></h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      <div class="sec"><h4>공개 맛보기 · 1~${n.previewBars ?? 8}마디</h4><div id="pv"></div><p class="note keep" style="margin-top:8px">구매 전 학생에게는 이 그림만 나가고 나머지는 모자이크로 보여요. 모자이크 아래로 내용이 읽히면 반려해 주세요.</p></div>
      ${n.reviewNote ? html`<div class="sec"><h4>${{ rejected: "반려 사유", suspended: "판매 중지 사유" }[n.status] ?? "검수 메모"}</h4><div class="quote">${n.reviewNote}</div></div>` : ""}
      <div class="sec"><h4>악보 정보</h4><dl class="kv"><dt>곡</dt><dd>${n.title}</dd><dt>작곡가</dt><dd>${n.composer || "-"}</dd><dt>종류</dt><dd>${KIND[n.kind] ?? "코멘트 노트"}</dd><dt>저작권</dt><dd>${n.copyrightConfirmed ? `선생님이 확인함${n.copyrightBasis ? ` · ${BASIS[n.copyrightBasis]}` : ""}` : "확인 안 함"}</dd>
        <dt>선생님</dt><dd>${n.expertDisplayName ?? "-"}${n.category?.name ? ` · ${n.category.name}` : ""}</dd><dt>쪽 수</dt><dd>${n.pageCount}쪽</dd><dt>가격</dt><dd>${won(n.priceKrw)} <small>선생님이 정함</small></dd>
        <dt>맛보기 구절</dt><dd>1~${n.previewBars ?? 8}마디</dd><dt>상태</dt><dd>${chip(n)}</dd><dt>올린 날</dt><dd>${dateText(n.createdAt, true)}</dd></dl></div>
      ${n.description ? html`<div class="sec"><h4>소개</h4><div class="quote">${n.description}</div></div>` : ""}
      <div class="sec"><h4>판매</h4>${n.salesCount ? html`<dl class="kv"><dt>누적 판매</dt><dd>${n.salesCount}건</dd>${n.salesKrw ? html`<dt>누적 판매액</dt><dd>${won(n.salesKrw)}</dd>` : ""}<dt>환불</dt><dd>없음 <small>정책: 구매 후 환불 없음</small></dd></dl>` : html`<p class="note keep">아직 판매가 없어요.</p>`}</div>
      ${["on_sale", "paused", "suspended"].includes(n.status) ? html`<div class="sec"><h4>최근 구매 <small>결제되면 바로 정산 확정</small></h4><div id="buys"></div></div>` : ""}
      <div class="sec"><h4>원본 보기 <small>${n.pageCount}쪽</small></h4><div id="pages"></div></div>
    </div>
    <div class="pf">
      ${n.status === "pending" ? html`<button type="button" class="btn p" data-act="approve">승인 · 판매 시작</button><button type="button" class="btn d" data-act="reject">반려</button>` : raw("")}
      ${n.status === "on_sale" || n.status === "paused" ? html`<button type="button" class="btn d" data-act="suspend">판매 중지</button>` : raw("")}
      ${n.status === "suspended" ? html`<button type="button" class="btn p" data-act="resume">판매 다시 시작</button>` : raw("")}
    </div>`);
  const buys = p.querySelector("#buys");
  if (buys)
    view(buys, () => api.notePurchases(n.id), ({ purchases }) =>
      html`${mini(["구매일", "구매자", ["금액", "num"], "구매 안내 동의"], purchases.map((b) => html`<tr><td>${stampText(b.paidAt)}</td><td>${b.buyerName ?? "-"}</td><td class="num">${won(b.amountKrw)}${b.status === "refunded" ? " (환불)" : ""}</td><td>${b.agreedAt ? dateText(b.agreedAt, true) : "기록 없음"}</td></tr>`), "아직 산 사람이 없어요")}`,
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
    if (act === "resume") return busy(b, async () => (await api.resumeNote(n.id), toast("판매를 다시 시작했어요"), closePanel(), redraw()));
    // 직접 편곡 · 작곡한 악보의 반려는 허락서 안내를 먼저 채워 둔다
    const own = ["arrangement", "composition"].includes(n.kind);
    const v =
      act === "approve"
        ? await confirmDialog({ title: `'${n.title}' 승인`, body: "승인하면 바로 판매가 시작돼요.", fields: [{ key: "note", label: "메모(선택)", type: "textarea" }], ok: "승인" })
        : await confirmDialog({
            title: `'${n.title}' ${act === "reject" ? "반려" : "판매 중지"}`,
            body: act === "reject" ? "반려 사유는 선생님에게 그대로 보여요." : "판매를 멈춰요. 이미 산 사람은 계속 볼 수 있어요.",
            fields: act === "reject" ? reasonFields(REJECT_WHY, { label: "사유 선택", note: "글", required: true, placeholder: "선생님에게 보이는 글입니다", value: own ? "원곡 저작권자 허락서를 함께 올려 주세요." : "" }) : reasonFields(STOP_WHY),
            ok: act === "reject" ? "반려" : "판매 중지",
            danger: true,
            validate: maxText(500),
          });
    if (!v) return;
    await busy(b, async () => {
      if (act === "approve") await api.approveNote(n.id, v.note?.trim() || undefined);
      else await api.reviewNote(n.id, act, reasonText(v));
      toast(act === "approve" ? "승인했어요" : act === "reject" ? "반려했어요" : "판매를 중지했어요");
      closePanel();
      redraw();
    });
  });
}
