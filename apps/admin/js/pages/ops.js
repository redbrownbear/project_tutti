// 운영 메뉴(어드민 v8) — 경력 서류 · 소개 영상 확인 · 통계 · 파일.
import { api } from "../api.js";
import { PROVIDER } from "../labels.js";
import { busy, bytesText, confirmDialog, dateText, html, msText, state, toast, view } from "../shared/ui.js";
import { krw, link, mask, onFilter, onTabs, orderNo, select, tabsHtml } from "./kit.js";
import { openOrder } from "./orders.js";

const won = (n) => `${Number(n ?? 0).toLocaleString("ko-KR")}원`;

// ── 경력 서류 · 소개 영상 확인
const DOC_KIND = { education: "학력", employment: "재직 · 출강", award: "입상 · 출연", other: "기타" };
const youtubeId = (url) => /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{6,})/.exec(url ?? "")?.[1];

export const credentialsPage = (el, ctx) => reviewList(el, ctx, "docs");
export const videosPage = (el, ctx) => (ctx.query.tab === "docs" ? location.replace("#/documents") : reviewList(el, ctx, "media"));
const REVIEW_TABS = { docs: [["pending", "확인 대기"], ["verified", "확인함"], ["rejected", "반려"]], media: [["pending", "검수 대기"], ["approved", "공개 중"], ["rejected", "반려"]] };

async function reviewList(el, { query }, tab) {
  const tabs = REVIEW_TABS[tab];
  const status = tabs.some(([k]) => k === query.status) ? query.status : "pending";
  el.innerHTML = String(html`${tabsHtml(tabs, status)}<p class="note">${tab === "docs"
    ? html`<b>확인할 것</b> 이름 · 학교 · 학위 · 발급 번호가 신청서와 같은지. 확인하면 선생님 프로필에 「경력 확인됨」이 붙어요.`
    : html`<b>확인할 것</b> 본인 영상인지 · 분야와 맞는지 · 서비스 밖 연락처나 다른 사이트 홍보가 없는지 · 제자나 미성년자가 나오는지 · 방송 · 음반 영상이 아닌지.`}</p><div id="list"></div>`);
  onTabs(el, (k) => (location.hash = `#${tab === "docs" ? "/documents" : "/videos"}?status=${k}`));
  const listEl = el.querySelector("#list");
  const draw = () =>
    view(listEl, () => (tab === "docs" ? api.expertDocuments(status) : api.introVideos(status)), (r) => {
      const rows = tab === "docs" ? r.documents : r.media;
      if (!rows.length) return state.empty("해당하는 항목이 없어요");
      return tab === "docs"
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:15%"><col style="width:11%"><col><col style="width:11%"><col style="width:230px"></colgroup><thead><tr><th>선생님</th><th>종류</th><th>내용</th><th>올린 날</th><th></th></tr></thead><tbody>${rows.map(
            (d) => html`<tr><td><b>${d.expertName ?? "(이름 없음)"}</b></td><td>${DOC_KIND[d.kind] ?? d.kind}</td><td class="wr">${d.title}${d.reviewNote ? html` <small>사유: ${d.reviewNote}</small>` : ""}</td><td>${dateText(d.createdAt)}</td>
              <td class="num"><button type="button" class="btn s" data-file="${d.id}">서류 보기</button>${status === "pending" ? html` <button type="button" class="btn s p" data-ok="${d.id}">확인</button> <button type="button" class="btn s d" data-no="${d.id}">반려</button>` : ""}</td></tr>`,
          )}</tbody></table></div>`
        : html`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr));gap:12px">${rows.map((m) => {
            const id = youtubeId(m.url);
            return html`<div class="card" style="margin:0"><h3 style="display:block">${m.expertName ?? "(이름 없음)"} · ${m.title ?? "제목 없음"}</h3><div>
              ${id ? html`<div style="position:relative;aspect-ratio:16/9;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${m.title ?? "소개 영상"}" loading="lazy" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>` : ""}
              <p style="margin:8px 0;font-size:12px"><a class="lk" href="${m.url}" target="_blank" rel="noopener">${m.url}</a>${m.reviewNote ? ` · ${m.reviewNote}` : ""}</p>
              ${status === "pending" ? html`<div class="bar" style="margin:0"><button type="button" class="btn p" data-ok="${m.id}">공개</button><button type="button" class="btn d" data-no="${m.id}">반려</button></div>` : ""}</div></div>`;
          })}</div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const f = e.target.closest("[data-file]");
    const ok = e.target.closest("[data-ok]");
    const no = e.target.closest("[data-no]");
    if (f) return busy(f, async () => window.open((await api.expertDocumentFile(f.dataset.file)).url, "_blank", "noopener"));
    if (ok)
      return busy(ok, async () => {
        await (tab === "docs" ? api.verifyDocument(ok.dataset.ok) : api.approveVideo(ok.dataset.ok));
        toast(tab === "docs" ? "확인했어요. 선생님 프로필에 '경력 확인됨'이 붙어요" : "공개했어요");
        draw();
      });
    if (no) {
      const v = await confirmDialog({ title: "반려", body: "사유는 선생님에게 알림으로 가요.", fields: [{ key: "reason", label: "사유", type: "textarea", required: true }], ok: "반려", danger: true });
      if (!v) return;
      await busy(no, async () => {
        await (tab === "docs" ? api.rejectDocument(no.dataset.no, v.reason) : api.rejectVideo(no.dataset.no, v.reason));
        toast("반려했어요");
        draw();
      });
    }
  };
}

// ── 통계
const kst = (t = Date.now()) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10);
function ranges() {
  const [y, m] = kst().split("-").map(Number);
  const day = (yy, mm, d) => new Date(Date.UTC(yy, mm - 1, d)).toISOString().slice(0, 10);
  return [["month", "이번 달", day(y, m, 1), kst()], ["last", "지난달", day(y, m - 1, 1), day(y, m, 0)], ["three", "최근 3개월", day(y, m - 2, 1), kst()]];
}
export async function statsPage(el, { query }) {
  const R = ranges();
  const from = query.from ?? R[0][2];
  const to = query.to ?? R[0][3];
  const cur = R.find((r) => r[2] === from && r[3] === to)?.[0];
  el.innerHTML = String(html`${tabsHtml(R.map(([k, n]) => [k, n]), cur)}
    <div class="bar"><input class="inp" type="date" id="from" aria-label="시작일" value="${from}" style="width:auto"> ~ <input class="inp" type="date" id="to" aria-label="끝나는 날" value="${to}" style="width:auto"><button type="button" class="btn" id="go">보기</button><span class="sp"></span><button type="button" class="btn" id="csv" disabled>내려받기 (CSV)</button></div><div id="body"></div>`);
  const go = (f, t) => (location.hash = `#/stats?from=${f}&to=${t}`);
  onTabs(el, (k) => {
    const r = R.find((x) => x[0] === k);
    go(r[2], r[3]);
  });
  el.querySelector("#go").addEventListener("click", () => {
    const f = el.querySelector("#from").value;
    const t = el.querySelector("#to").value;
    if (!f || !t) return toast("시작일과 끝나는 날을 골라 주세요.");
    if (f > t) return toast("시작일이 끝나는 날보다 늦어요."); // QA L-19
    go(f, t);
  });
  const pct = (v) => (v == null ? "—" : `${Math.round(v * 1000) / 10}%`);
  const data = await view(el.querySelector("#body"), () => Promise.all([api.statsSummary({ from, to }), api.stats({ from, to })]), ([s, { days }]) => {
    const max = Math.max(1, ...days.map((d) => d.paidKrw));
    const kpi = (n, v, hint) => html`<div class="kpi"><span>${n}</span><b>${v}</b><i>${hint}</i></div>`;
    const bars = (list, name, unit) => {
      const total = list.reduce((a, x) => a + x.count, 0);
      return list.length ? list.map((x) => html`<div class="hb"><span>${name(x)}</span><u><i style="width:${Math.round((x.count / total) * 100)}%"></i></u><em>${x.count}${unit}</em></div>`) : html`<span class="cnt">이 기간에는 없어요</span>`;
    };
    return html`<div class="kpis">${kpi("거래액", krw(s.netSalesKrw), "결제 승인액 − 환불액")}${kpi("수수료 수익", krw(s.feeKrw), "정산 확정된 주문 기준")}${kpi("평균 회신일", s.avgReplyDays == null ? "—" : html`${s.avgReplyDays}<small>일</small>`, "수락 → 도착")}
      ${kpi("기한 초과율", pct(s.expiredRate), `기한 초과 ${s.expired} ÷ 신청 ${s.received}`)}${kpi("재신청률", pct(s.reorderRate), "확정 뒤 60일 안에 다시 신청")}${kpi("신규 가입", html`${days.reduce((a, d) => a + d.signups, 0)}<small>명</small>`, "새 회원")}</div>
      <div class="g2"><div class="card"><h3>분야별 신청</h3><div>${bars(s.byCategory, (x) => x.name, "건")}</div></div><div class="card"><h3>가입 방법별 새 회원</h3><div>${bars(s.byProvider, (x) => PROVIDER[x.provider] ?? x.provider, "명")}</div></div></div>
      <div class="card"><h3>날짜별</h3><div class="tw" style="border:0"><table class="t"><colgroup><col style="width:120px"><col style="width:80px"><col style="width:80px"><col><col style="width:120px"><col style="width:80px"></colgroup><thead><tr><th>날짜</th><th class="num">주문</th><th class="num">확정</th><th>결제</th><th class="num">환불</th><th class="num">가입</th></tr></thead><tbody>${[...days].reverse().map(
        (d) => html`<tr><td>${d.day}</td><td class="num">${d.orders}</td><td class="num">${d.completed}</td><td><span style="display:inline-block;height:8px;background:var(--au);width:${Math.round((d.paidKrw / max) * 140)}px;vertical-align:middle"></span> ${won(d.paidKrw)}</td><td class="num">${won(d.refundedKrw)}</td><td class="num">${d.signups}</td></tr>`,
      )}</tbody></table></div></div>`;
  });
  const csv = el.querySelector("#csv");
  if (!data || !csv) return;
  csv.disabled = false;
  csv.addEventListener("click", () => {
    const text = `\uFEFF${[["날짜", "주문", "확정", "결제(원)", "환불(원)", "가입"], ...data[1].days.map((d) => [d.day, d.orders, d.completed, d.paidKrw, d.refundedKrw, d.signups])].map((r) => r.join(",")).join("\r\n")}`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.download = `통계_${from}_${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

// ── 파일
const FILE = { video: "영상", audio: "녹음 · 음성", score: "악보", comment: "코멘트 노트", market: "악보마켓", other: "그 밖(사진 · 서류)" };
export async function filesPage(el, { query }) {
  const tab = ["expired", "failed"].includes(query.tab) ? query.tab : "all";
  const kind = FILE[query.kind] && query.kind !== "other" ? query.kind : "";
  el.innerHTML = String(html`<div class="kpis" id="use"></div>${tabsHtml([["all", "파일 목록"], ["expired", "보관 기한 지남"], ["failed", "지우지 못한 파일"]], tab)}
    ${tab === "failed" ? "" : html`<form class="bar" id="f">${select("kind", "종류", [["", "종류 전체"], ...Object.entries(FILE).filter(([k]) => k !== "other")], kind)}<span class="cnt">파일 내용은 학생 · 선생님만 볼 수 있어 여기서는 열지 않아요. 보관 기한이 지나면 정리 작업이 지워요.</span></form>`}<div id="list"></div>`);
  const go = (n) => (location.hash = link("/files", { tab: tab === "all" ? "" : tab, kind, ...n }));
  onTabs(el, (k) => (location.hash = link("/files", { tab: k === "all" ? "" : k })));
  const listEl = el.querySelector("#list");
  const useEl = el.querySelector("#use");
  const drawUse = (usage, expired) =>
    (useEl.innerHTML = String(html`<div class="kpi"><span>저장소 사용량</span><b style="font-size:22px">${bytesText(usage.reduce((a, u) => a + u.bytes, 0))}</b><i>파일 ${usage.reduce((a, u) => a + u.count, 0).toLocaleString("ko-KR")}개</i></div>
      ${usage.map((u) => html`<div class="kpi"><span>${FILE[u.kind] ?? u.kind}</span><b style="font-size:22px">${bytesText(u.bytes)}</b><i>${u.count.toLocaleString("ko-KR")}개</i></div>`)}<div class="kpi ${expired ? "warn" : ""}"><span>보관 기한 지남</span><b style="font-size:22px">${expired}<small>개</small></b><i>다음 정리 때 지워요</i></div>`));
  if (tab === "failed") {
    api.media().then((r) => drawUse(r.usage, r.expired), () => {});
    const draw = () =>
      view(listEl, () => api.mediaFailures(), ({ files }) =>
        files.length
          ? html`<div class="bar"><span class="cnt">저장소에서 지우지 못한 파일 ${files.length}개. 「다시 시도」를 누르면 다음 정리 작업 때 다시 지워요.</span></div>
            <div class="tw"><table class="t"><thead><tr><th>파일</th><th>용도</th><th>주인</th><th>만료</th><th>시도</th><th>마지막 오류</th><th></th></tr></thead><tbody>${files.map(
              (f) => html`<tr><td class="wr">${f.storagePath}</td><td>${f.purpose}</td><td>${f.owner ?? ""}</td><td>${dateText(f.expiresAt)}</td><td>${f.attempts}</td><td class="wr">${f.lastError ?? ""}</td><td><button type="button" class="btn s" data-redel="${f.id}">다시 시도</button></td></tr>`,
            )}</tbody></table></div>`
          : state.empty("지우지 못한 파일이 없어요"),
      );
    await draw();
    listEl.onclick = (e) => {
      const b = e.target.closest("[data-redel]");
      if (b) busy(b, async () => (await api.retryMediaDelete(b.dataset.redel), toast("다음 정리 작업 때 다시 지워요"), draw()));
    };
    return;
  }
  onFilter(el.querySelector("#f"), go);
  let files = [];
  let next = 0;
  const more = async () => {
    const r = await api.media({ ...(kind ? { kind } : {}), ...(tab === "expired" ? { expired: "1" } : {}), ...(next ? { offset: next } : {}) });
    files = files.concat(r.files);
    next = r.nextOffset;
    drawUse(r.usage, r.expired);
  };
  const body = () =>
    files.length
      ? html`<div class="tw"><table class="t"><colgroup><col><col style="width:110px"><col style="width:20%"><col style="width:90px"><col style="width:100px"><col style="width:110px"><col style="width:110px"><col style="width:130px"></colgroup><thead><tr><th>종류</th><th>주문번호</th><th>올린 사람</th><th class="num">길이</th><th class="num">크기</th><th>올린 날</th><th>보관 기한</th><th>상태</th></tr></thead><tbody>${files.map(
          (f) => html`<tr${f.orderId ? html` data-id="${f.orderId}"` : ""}><td><span class="chip ${["video", "audio"].includes(f.kind) ? "k" : ""}">${FILE[f.kind] ?? f.kind}</span></td><td class="mono">${f.orderId ? orderNo(f.orderId) : "—"}</td><td>${f.byExpert ? html`선생님 <small>${f.ownerName ?? ""}</small>` : html`학생 <small>${f.ownerName ? mask({ displayName: f.ownerName }) : ""}</small>`}</td><td class="num">${f.durationMs ? msText(f.durationMs) : "—"}</td><td class="num">${bytesText(f.bytes)}</td><td>${dateText(f.createdAt)}</td><td>${f.expiresAt ? dateText(f.expiresAt) : "정하지 않음"}</td><td><span class="chip ${f.past ? "r" : f.status === "uploaded" ? "g" : ""}">${f.past ? "보관 기한 지남" : { uploaded: "보관 중", pending: "올리는 중", delete_failed: "지우지 못함" }[f.status] ?? f.status}</span></td></tr>`,
        )}</tbody></table></div>${next ? html`<div class="bar" style="justify-content:center;margin-top:12px"><button type="button" class="btn" data-more>더 보기</button></div>` : ""}`
      : state.empty(tab === "expired" ? "보관 기한이 지난 파일이 없어요" : "파일이 없어요");
  await view(listEl, more, body);
  listEl.onclick = (e) => {
    const m = e.target.closest("[data-more]");
    if (m) return busy(m, async () => (await more(), (listEl.innerHTML = String(body()))));
    const tr = e.target.closest("tr[data-id]");
    if (tr) openOrder(tr.dataset.id);
  };
}
