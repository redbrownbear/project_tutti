// 악보마켓 — 웹 v16 시안(흰 띠 머리 · 「내가 산 악보 N」 · 큰 검색 칸 · 탭 2개(클래식 / 편곡) · 악보 왼쪽 · 선생님 오른쪽 한 줄 목록),
// 상세는 악보 정보 · 선생님 · 리뷰 탭 + 오른쪽 구매 상자 + 맛보기, 구매 창(환불 없음 확인 → 결제사 창), 내가 산 악보 창.
import { closedButton, tradeOpen } from "../trade.js";
import { api } from "../api.js";
import { teacherName } from "../labels.js";
import { busy, html, raw, view, won } from "../shared/ui.js";
import { t as tr, td } from "../shared/i18n.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { go } from "../router.js";
import { md } from "./order-buyer.js";
import { specLines } from "./teacher-view.js";
import { photoSrc, pic } from "./v6-parts.js";

const SEG = [["annotated", tr("w16c.mk_tab_cl"), tr("w16c.mk_h_cl")], ["arrangement", tr("w16c.mk_tab_ar"), tr("w16c.mk_h_ar")]];
const KIND_FULL = { annotated: tr("market.annotated"), arrangement: tr("market.arrangement") };
const KIND_SHORT = { annotated: tr("w16c.mk_k_annotated"), arrangement: tr("w16c.mk_k_arrangement") };
const SORTS = [["popular", tr("w16c.mk_s_pop")], ["rating", tr("sort.rating")], ["reviews", tr("w16c.mk_s_rev")], ["recent", tr("w16c.mk_s_new")], ["price", tr("sort.price")], ["price_desc", tr("sort.price_desc")]];

const searchIc = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>');
const downIc = raw('<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>');
const num = (n) => Number(n ?? 0).toLocaleString("ko-KR");
const badges = (n, detail) => html`${n.hot ? html`<span class="hot">${detail ? tr("w16c.mk_hot_rank", { n: n.rank }) : `HOT ${n.rank}`}</span>` : ""}${n.isNew ? html`<span class="nw">NEW</span>` : ""}`;
const stars = (n) => html`<span class="mrv"><i>★</i>${n.reviewCount ? html`${n.rating} <small>(${n.reviewCount})</small>` : html`<small>${tr("market.no_reviews")}</small>`}</span>`;
/** 선생님 사진 자리: 사진이 있으면 사진, 없으면 이름 첫 글자(선생님 정보는 뒤따라 채운다) */
const avatar = (e, x) => (x && !e.anonymous && photoSrc(x) ? pic(x, "w5pic av") : html`<span class="av0" aria-hidden="true">${e.anonymous ? "?" : (e.displayName ?? "?")[0]}</span>`);
const sel = (name, opts, cur, label) => html`<label class="w5so"><select name="${name}" aria-label="${label}">${opts.map(([k, n]) => html`<option value="${k}"${cur === k ? raw(" selected") : ""}>${n}</option>`)}</select>${downIc}</label>`;
/** 「윤서진 선생님」을 이름 · 호칭으로 나눠 그린다(호칭이 뒤에 붙는 언어만) */
function nameParts(e) {
  const full = teacherName(e.displayName);
  const base = String(e.displayName ?? "").trim();
  return base && full.startsWith(base) && full.length > base.length ? html`${base} <i>${full.slice(base.length).trim()}</i>` : html`${full}`;
}

// 선생님 공개 정보(사진 · 경력 · 코멘트 후기 평점): 목록 응답에는 이름 · 대표 경력만 있어, 화면에 보이는 선생님만 한 번씩 읽어 채운다
const EXPERTS = new Map();
const expertInfo = (id) => {
  if (!EXPERTS.has(id)) EXPERTS.set(id, api.expert(id).then((r) => r.expert).catch(() => null));
  return EXPERTS.get(id);
};
/** 선생님 둘째 줄(확인된 경력) · 셋째 줄(★ 코멘트 후기) */
function whoExtra(x) {
  const lines = specLines(x).slice(0, 2);
  const s = x.stats ?? {};
  return html`${lines.length ? html`<small>${lines.join(" · ")}</small>` : ""}${s.reviewCount ? html`<small class="rt"><i>★</i>${Number(s.averageStars ?? 0).toFixed(1)} (${num(s.reviewCount)}) · ${tr("w16c.mk_crit_reviews")}</small>` : ""}`;
}
/** 목록 줄의 선생님 칸을 뒤따라 채운다(최대 24명) */
function fillTeachers(root) {
  const ids = [...new Set([...root.querySelectorAll("[data-ex]")].map((x) => x.dataset.ex))].slice(0, 24);
  for (const id of ids)
    expertInfo(id).then((x) => {
      if (!x) return;
      for (const box of root.querySelectorAll(`[data-ex="${id}"]`)) {
        if (box.dataset.done) continue;
        box.dataset.done = "1";
        if (photoSrc(x)) box.querySelector(".av0")?.insertAdjacentHTML("afterend", String(pic(x, "w5pic av"))), box.querySelector(".av0")?.remove();
        box.querySelector(".wi")?.insertAdjacentHTML("beforeend", String(whoExtra(x)));
      }
    });
}

/** 시안 .mkr 한 줄: 악기 · 쪽수 · 배지, 곡명, 작곡가, 한 줄 소개 | 선생님(사진 · 이름 · 대표 경력 · 경력 한 줄 · 코멘트 후기) | 가격 · 평점 · 구매 수 */
function row(n) {
  return html`<a class="mkr" href="/market/${n.id}">
    <span class="sc"><span class="kd">${td(n.category?.name) ?? ""} · ${tr("market.pages_n", { n: n.pageCount })}${badges(n)}</span><b>${n.title}</b><small>${n.composer ?? ""}</small>${n.tagline ? html`<q>${n.tagline}</q>` : ""}</span>
    <span class="who" data-ex="${n.expert.id}">${avatar(n.expert)}<span class="wi w6wi"><b>${nameParts(n.expert)}</b>${n.expert.careerLine ? html`<em class="w6apx">(${n.expert.careerLine})</em>` : ""}</span></span>
    <span class="pr"><em>${won(n.priceKrw)}</em>${stars(n)}<small>${tr("w16c.mk_buyers_n", { n: num(n.purchaseCount) })}</small></span><span class="go" aria-hidden="true">›</span></a>`;
}

/** 시안 .w16mb 창. wire(ov, close)로 버튼을 붙인다. 닫기 · 바깥 · Esc로 닫힌다 */
function modal(inner, wire) {
  const ov = document.createElement("div");
  ov.className = "w16mb";
  ov.innerHTML = String(html`<div class="pn" role="dialog" aria-modal="true"><button type="button" class="x" data-x aria-label="${tr("common.close")}">✕</button>${inner}</div>`);
  const onKey = (e) => e.key === "Escape" && close();
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  // 뒤로 가기 등으로 화면이 바뀌면 창도 닫는다
  window.addEventListener("popstate", close, { once: true });
  wire?.(ov, close);
  document.body.append(ov);
  ov.querySelector("[data-x]").focus();
  return close;
}

/** 내가 산 악보 창: 곡 · 선생님 · 쪽수 + 보기 */
export function openMyScores(notes) {
  modal(
    html`<div class="eb">${tr("nav.market")}</div><h3>${tr("w16c.mk_mine")} <em>${notes.length}</em></h3>
      ${notes.length
        ? html`<div class="ol">${notes.map((n) => html`<div class="or"><div><b>${n.title}</b><small>${[teacherName(n.expertDisplayName), tr("market.pages_n", { n: n.pageCount }), won(n.priceKrw)].join(" · ")}</small></div><a class="b sm" href="/market/${n.id}" data-x>${tr("w16c.mk_view")}</a><a class="b sm dk" href="/notes/${n.id}" data-x>${tr("w16c.mk_owned_btn")}</a></div>`)}</div>`
        : html`<div class="ol"><p class="none">${tr("w16c.mk_own_none")}</p></div>`}
      <p class="nt">${tr("w16c.mk_own_nt")}</p>`,
  );
}

export async function marketPage(el, ctx) {
  const q = ctx.query;
  const f = { q: q.q ?? "", kind: SEG.some(([k]) => k === q.kind) ? q.kind : "annotated", categoryId: q.cat ?? "", sort: SORTS.some(([k]) => k === q.sort) ? q.sort : "popular" };
  const cats = ((await api.categories().catch(() => ({ categories: [] }))).categories ?? []).filter((c) => c.parentId);
  el.innerHTML = String(html`<div class="w5 w5F"><div class="w5fh mkh"><div class="fin"><button type="button" class="mkownb" id="mine" hidden>${tr("w16c.mk_mine")} <i></i></button><h1>${tr("nav.market")}</h1><p class="mks">${tr("w16c.mk_intro")}</p>
      <form id="mq" class="mksr" role="search">${searchIc}<input type="search" name="q" value="${f.q}" placeholder="${tr("market.search")}" autocomplete="off" aria-label="${tr("market.search")}"></form>
      <div class="mktab" role="tablist">${SEG.map(([k, n]) => html`<button type="button" role="tab" data-seg="${k}" class="${f.kind === k ? "act" : ""}" aria-selected="${f.kind === k}">${n}<i data-segn="${k}" hidden></i></button>`)}</div></div></div>
    <div class="fin"><form id="mf" class="mklh"><h2 id="cnt"></h2><span id="tools"></span></form>
    <div id="ml"></div><p class="mkn">${tr("market.personal_use")}</p></div><div class="fsp"></div></div>`);
  const listEl = el.querySelector("#ml");
  const form = el.querySelector("#mf");
  const toolsEl = el.querySelector("#tools");
  // 악기 고르기에는 악보가 실제로 있는 악기만 넣는다(탭 두 개의 전체 목록에서 모은다)
  let used = null;
  const drawTools = () => {
    const opts = cats.filter((c) => !used || used.has(c.id) || c.id === f.categoryId);
    toolsEl.innerHTML = String(html`${sel("categoryId", [["", tr("w16c.mk_all_inst")], ...opts.map((c) => [c.id, td(c.name)])], f.categoryId, tr("home.instrument"))}${sel("sort", SORTS, f.sort, tr("find.sort"))}`);
  };
  const setPill = (kind, n) => {
    const pill = el.querySelector(`[data-segn="${kind}"]`);
    if (!pill) return;
    pill.textContent = n;
    pill.hidden = false;
  };
  const filter = () => ({ ...(f.q ? { q: f.q } : {}), ...(f.categoryId ? { categoryId: f.categoryId } : {}) });
  const draw = () => {
    // 다른 탭의 개수도 같이 보여 준다
    for (const [k] of SEG) if (k !== f.kind) api.market({ ...filter(), kind: k, sort: "popular" }).then(({ notes }) => setPill(k, notes.length)).catch(() => {});
    return view(listEl, () => api.market({ ...filter(), kind: f.kind, sort: f.sort }), ({ notes }) => {
      el.querySelector("#cnt").innerHTML = String(f.q ? html`${tr("mk.results", { n: notes.length })}` : html`${SEG.find(([k]) => k === f.kind)[2]} <em>${notes.length}</em>${tr("w16c.mk_unit")}`);
      setPill(f.kind, notes.length);
      return notes.length
        ? html`<div class="mkl"><div class="mklt"><span>${tr("market.score")}</span><span>${tr("common.teacher")}</span><span>${tr("market.price")}</span></div>${notes.map(row)}</div>`
        : html`<div class="w5e"><b>${tr("market.no_match")}</b><span>${tr("market.no_match_sub")}</span></div>`;
    }).then(() => fillTeachers(listEl));
  };
  const sync = () => history.replaceState(null, "", `/market?kind=${f.kind}${f.q ? `&q=${encodeURIComponent(f.q)}` : ""}${f.categoryId ? `&cat=${f.categoryId}` : ""}${f.sort !== "popular" ? `&sort=${f.sort}` : ""}`);
  let t;
  const qf = el.querySelector("#mq");
  qf.addEventListener("submit", (e) => e.preventDefault());
  qf.addEventListener("input", (e) => {
    clearTimeout(t);
    t = setTimeout(() => ((f.q = e.target.value.trim()), sync(), draw()), 350);
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", (e) => {
    f[e.target.name] = e.target.value;
    sync();
    draw();
  });
  // 내가 산 악보 N
  whenReady().then(() => session.user && api.purchasedNotes().then(({ notes }) => {
    const b = el.querySelector("#mine");
    b.querySelector("i").textContent = notes.length;
    b.hidden = false;
    b.addEventListener("click", () => openMyScores(notes));
    if (q.mine === "1") openMyScores(notes);
  })).catch(() => {});
  Promise.all(SEG.map(([k]) => api.market({ kind: k, sort: "popular" }).then((r) => r.notes).catch(() => []))).then((lists) => {
    const ids = new Set(lists.flat().map((n) => n.category?.id).filter(Boolean));
    if (ids.size) {
      used = ids;
      drawTools();
    }
  });
  el.querySelector(".mktab").addEventListener("click", (e) => {
    const s = e.target.closest("[data-seg]");
    if (!s) return;
    f.kind = s.dataset.seg;
    for (const b of el.querySelectorAll("[data-seg]")) {
      b.classList.toggle("act", b === s);
      b.setAttribute("aria-selected", String(b === s));
    }
    sync();
    draw();
  });
  drawTools();
  draw();
}

export async function marketDetailPage(el, { params, query }) {
  let tab = ["info", "teacher", "review"].includes(query.tab) ? query.tab : "info";
  const data = await view(
    el,
    async () => {
      const [d, open] = await Promise.all([api.marketNote(params.id), tradeOpen()]);
      await whenReady();
      // 선생님 사진 · 경력 · 코멘트 후기, 내가 이미 샀는지(없어도 화면은 그린다)
      const [x, mine] = await Promise.all([expertInfo(d.note.expert.id), session.user ? api.purchasedNotes().then((r) => r.notes).catch(() => []) : []]);
      return { ...d, open, x, owned: mine.some((n) => n.id === d.note.id) };
    },
    (d) => render(d),
  );
  if (!data) return;
  const after = () => fillTeachers(el);
  after();
  function render({ note: n, samePiece, teacher, reviews, open, x, owned }) {
    const pv = n.previewPages?.length ?? 0;
    return html`<div class="w5 w5F"><div class="fin mkd w6md"><a class="bk" href="/market">‹ ${tr("nav.market")}</a><div class="w6mg"><div class="w6mc">
      <div class="bgs"><span>${KIND_FULL[n.kind] ?? ""} · ${td(n.category?.name) ?? ""}</span>${badges(n, true)}</div><h1>${n.title}</h1>${n.composer ? html`<p class="cp">${n.composer}</p>` : ""}
      <div class="rl"><span class="mrv"><i>★</i>${n.reviewCount ? n.rating : html`<small>${tr("market.no_reviews")}</small>`}</span><span>${tr("w16c.mk_reviews_n", { n: num(n.reviewCount) })}</span><span>${tr("w16c.mk_buyers_n", { n: num(n.purchaseCount) })}</span></div>
      <button type="button" class="w6by" data-tab="teacher">${avatar(n.expert, x)}<span><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<em>(${n.expert.careerLine})</em>` : ""}</span><i aria-hidden="true">›</i></button>
      <div class="w6tabs" role="tablist">${[["info", tr("market.tab_info")], ["teacher", tr("common.teacher")], ["review", html`${tr("market.review")} <i>${reviews.length}</i>`]].map(([k, l]) => html`<button type="button" role="tab" data-tab="${k}" class="${tab === k ? "on" : ""}" aria-selected="${tab === k}">${l}</button>`)}</div>
      <section class="w6p">${tab === "info" ? info(n, samePiece, teacher) : tab === "teacher" ? teacherTab(n, teacher, x) : reviewTab(n, reviews)}</section>
      </div><aside class="w6buy"><small>${tr("market.one_piece")}</small><b>${won(n.priceKrw)}</b>
        ${owned ? html`<a class="fbt or" href="/notes/${n.id}">${tr("w16c.mk_owned_btn")}</a><p class="mkn mkown1">${tr("w16c.mk_owned_note")}</p>` : open ? html`<button type="button" class="fbt or" data-buy>${tr("market.buy")}</button>` : closedButton("fbt or")}
        <button type="button" class="fbt ol" data-pv>${pv ? tr("w16c.mk_pv_btn", { n: pv }) : tr("market.preview")}</button>
        <dl class="kv"><dt>${tr("market.amount")}</dt><dd>${tr("market.pages_pdf", { n: n.pageCount })}</dd>${pv ? html`<dt>${tr("w16c.mk_kv_pv")}</dt><dd>${tr("w16c.mk_kv_pv_v", { n: pv })}</dd>` : ""}<dt>${tr("market.how_get")}</dt><dd>${tr("market.after_pay")}</dd></dl>
        <p class="mkn">${tr("w16c.mk_note_a")} <b>${tr("w16c.mk_note_b")}</b></p></aside></div></div><div class="fsp"></div></div>`;
  }
  function info(n, samePiece, t) {
    return html`${n.tagline ? html`<blockquote>“${n.tagline}”</blockquote>` : ""}
      ${n.includes.length ? html`<div class="w6inc"><p>${tr("w16c.mk_includes")}</p><ul>${n.includes.map((x) => html`<li>${x}</li>`)}</ul><small>${tr("market.after_pay")}</small></div>` : ""}
      <div class="ms"><div class="mh"><h2>${tr("w16c.mk_same")}</h2><small>${tr("w16c.mk_same_sub", { title: n.title })}</small></div>${samePiece.length
        ? html`<div class="msg">${samePiece.map((s) => html`<a href="/market/${s.id}"><span><b>${s.tagline ? `“${s.tagline}”` : s.title}</b><small>${[teacherName(s.expert.displayName), tr("market.pages_n", { n: s.pageCount }), tr("market.purchases_n", { n: num(s.purchaseCount) })].join(" · ")}</small></span><em>${won(s.priceKrw)}</em></a>`)}</div>`
        : html`<p class="nr">${tr("market.no_same")}</p>`}</div>
      ${t.otherNotes.length ? html`<div class="ms"><div class="mh"><h2>${tr("w16c.mk_others", { name: teacherName(n.expert.displayName) })}</h2></div><div class="mkl">${t.otherNotes.map(row)}</div></div>` : ""}`;
  }
  function teacherTab(n, t, x) {
    const s = x?.stats ?? {};
    const career = x ? [...new Set([n.expert.careerLine, ...specLines(x)].filter(Boolean))] : [n.expert.careerLine].filter(Boolean);
    return html`<div class="w6tc"><div class="hd">${avatar(n.expert, x)}<div><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<span class="ap">${n.expert.careerLine}</span>` : ""}<small>${[td(n.category?.name), tr("market.count", { n: t.noteCount }), tr("w16c.mk_total_buyers", { n: num(t.totalPurchases) }), s.reviewCount ? `${tr("w16c.mk_crit_reviews")} ★${Number(s.averageStars ?? 0).toFixed(1)} (${num(s.reviewCount)})` : ""].filter(Boolean).join(" · ")}</small></div></div>
      ${career.length ? html`<ul class="cr">${career.map((c) => html`<li>${c}</li>`)}</ul>` : ""}
      <a class="fbt or" href="/teachers/${n.expert.id}">${tr("market.view_profile")} ›</a><p class="nt">${tr("w16c.mk_crit_too")}</p></div>`;
  }
  function reviewTab(n, reviews) {
    const avg = reviews.length ? (reviews.reduce((s, r) => s + r.stars, 0) / reviews.length).toFixed(1) : null;
    return html`<div class="ms"><div class="mh"><h2>${tr("market.review")} <em>${reviews.length}</em></h2>${avg ? html`<span class="mrv lg"><i>★</i>${avg}</span>` : ""}</div>
      ${reviews.length ? reviews.map((r) => html`<div class="rr"><span class="fst">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= r.stars ? "on" : ""}">★</i>`)}</span>${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}<div class="who"><span><small>${md(r.createdAt)} · ${tr("w16c.mk_rv_kind")}</small></span></div></div>`) : html`<p class="nr">${tr("teacher.no_reviews")}</p>`}</div>`;
  }
  el.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      history.replaceState(null, "", `/market/${params.id}?tab=${tab}`);
      el.innerHTML = String(render(data));
      after();
      return;
    }
    const pv = e.target.closest("[data-pv]");
    if (pv) {
      // 맛보기 쪽은 로그인한 회원에게만 열린다(쪽 이미지 접근은 서버가 사용자별로 확인)
      await whenReady();
      if (!session.user) return void go(`/login?next=${encodeURIComponent(`/market/${params.id}`)}`);
      return void busy(pv, () => openPreview(data.note));
    }
    const b = e.target.closest("[data-buy]");
    if (!b) return;
    await whenReady();
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/market/${params.id}`)}`);
    openBuy(data.note, params.id);
  });
}

/** 구매 창(시안 .w16mb): 받는 것 · 받는 법 · 결제 금액 · 결제 수단 안내 · 환불 없음 확인 → 결제사 창 */
function openBuy(n, id) {
  modal(
    html`<div class="eb">${tr("w16c.mk_pay_eb")}</div><h3>${n.title}</h3><p class="by">${[teacherName(n.expert.displayName), KIND_SHORT[n.kind] ?? "", tr("market.pages_n", { n: n.pageCount })].filter(Boolean).join(" · ")}</p>
      <dl class="kv"><dt>${tr("w16c.mk_get")}</dt><dd>${tr(n.kind === "arrangement" ? "w16c.mk_get_arrangement" : "w16c.mk_get_annotated", { n: n.pageCount })}</dd><dt>${tr("market.how_get")}</dt><dd>${tr("w16c.mk_how_v")}</dd><dt>${tr("w16c.mk_amount")}</dt><dd><b>${won(n.priceKrw)}</b></dd></dl>
      <h4>${tr("w16c.mk_method")}</h4><p class="pmn">${tr("w16c.mk_method_v")}</p>
      <button type="button" class="ag" data-ag aria-pressed="false"><i></i><span>${tr("w16c.mk_agree_a")} <b>${tr("w16c.mk_agree_b")}</b>${tr("w16c.mk_agree_c")}</span></button>
      <button type="button" class="b dk w pay" data-pay disabled>${tr("mk.pay", { amount: won(n.priceKrw) })}</button><p class="nt">${tr("w16c.mk_pay_nt")}</p>`,
    (ov) => {
      const pay = ov.querySelector("[data-pay]");
      ov.querySelector("[data-ag]").addEventListener("click", (e) => {
        const on = e.currentTarget.classList.toggle("on");
        e.currentTarget.setAttribute("aria-pressed", String(on));
        pay.disabled = !on;
      });
      pay.addEventListener("click", () =>
        busy(pay, async () => {
          const { order } = await api.purchaseNote(id);
          await startPayment(order.id);
        }),
      );
    },
  );
}

/** 맛보기(웹 v16): 선생님이 고른 첫 맛보기 쪽을 화면 가운데 크게 열고 워터마크를 얹는다. 닫기 · 바깥 · Esc로 닫힌다 */
async function openPreview(n) {
  const { pages } = await api.notePages(n.id);
  const first = pages.find((p) => p.preview && p.mediaId) ?? pages.find((p) => p.mediaId);
  const url = first ? (await api.mediaAccess(first.mediaId)).url : null;
  const ov = document.createElement("div");
  ov.className = "mk-pvw";
  ov.innerHTML = String(html`<div class="pn" role="dialog" aria-modal="true" aria-label="${tr("market.preview_first")}"><div class="mk-pvh"><b>${first ? `${tr("market.preview")} · ${tr("market.pages_n", { n: first.pageNo })}` : tr("market.preview")}</b><small>${n.title} · ${teacherName(n.expert.displayName)}</small><button type="button" data-x aria-label="${tr("common.close")}">✕</button></div>
    <div class="pg">${url ? html`<img src="${url}" alt="${tr("market.page_preview", { n: first.pageNo })}">` : html`<p class="sub" style="padding:40px;text-align:center">${tr("market.no_preview")}</p>`}<span class="wm" aria-hidden="true">${tr("market.wm")}</span></div>
    <p class="nt">${tr("w16c.mk_pv_nt", { n: n.pageCount })}</p></div>`);
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
}
