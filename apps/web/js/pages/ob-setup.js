// 선생님 승인 뒤 화면 — 시안 web v16: 「심사가 승인됐어요」 + 시작 준비 3단계(1 코멘트 상품 가격 · 접수 → 2 정산 계좌 → 3 악보마켓 악보(선택)).
// 필수 2가지(상품 · 계좌)를 마칠 때까지 선생님 메뉴는 잠겨 있다(main.js). 가입과 같은 전체 화면 틀(#ob16su)을 쓴다.
// 상품 · 접수 · 악보는 상품 관리와 같은 API로 만든다(값 검사는 서버가 다시 한다). 정산 계좌 칸은 정산 화면과 같은 것(pro-settle.js).
import { api } from "../api.js";
import { go } from "../router.js";
import { refreshMe, session } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, html, raw, toast } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { formatPriceInput, priceNumber, priceProblem, priceText } from "../price-input.js";
import { br, check } from "./ob-form.js";
import { renderPayoutAccount } from "./pro-settle.js";

// 단계마다 새 상자에 그린다(같은 el에 붙인 이벤트가 다음 단계에 남지 않게)
const fresh = (host) => {
  const d = document.createElement("div");
  host.replaceChildren(d);
  return d;
};

/** 승인 화면. back: 시작 준비 첫 단계에서 「이전」을 눌렀을 때 돌아올 곳을 다시 그린다 */
export function approvedView(el, data, back) {
  document.body.classList.remove("onb");
  const s = data.setup ?? {};
  const accountOpen = s.accountAvailable !== false;
  const items = [
    [1, t("ob.setup1"), t("o16.setup1_sub"), s.hasProduct, true],
    // 정산 계좌 등록 창구가 없는 환경이면 필수가 아니다(열리면 정산 화면에서 등록)
    [2, t("ob.setup2"), accountOpen ? t("o16.setup2_sub") : t("ob.a_soon"), s.hasAccount, accountOpen],
    [3, t("ob.setup3"), t("o16.setup3_sub"), s.hasNote, false],
  ];
  const next = items.find(([, , , done, req]) => req && !done) ?? items[2];
  const name = String(html`<b>${t("o16.pre_name", { name: data.profile.displayName ?? "" })}</b>`);
  el.innerHTML = String(html`<div id="ob16" class="obA dn"><div class="obdone obok"><div class="ok">${check(34)}</div><h3>${t("ob.ok_title")}</h3><p>${raw(t("o16.ok_welcome", { name }))}</p>
    <div class="nx"><b>${t("ob.ok_three")}</b><div class="ck">${items.map(([n, nm, sub, done, req]) => html`<div class="it${done ? " dn" : ""}"><i>${done ? check(14) : n}</i><span><b>${nm} <em class="${req ? "rq" : ""}">${req ? t("join.required") : t("join.optional")}</em></b><small>${sub}</small></span>${done ? html`<u>${t("ob.done")}</u>` : ""}</div>`)}</div>
      <p class="as">${accountOpen ? t("o16.ok_note") : t("o16.ok_note_one")}</p></div>
    <button type="button" class="obnext" data-setup="${next[0]}">${next[0] === 1 ? t("o16.go_product") : next[0] === 2 ? t("o16.go_account") : t("o16.go_market")}</button></div></div>`);
  el.querySelector("[data-setup]").addEventListener("click", (e) => setupView(el, data, Number(e.currentTarget.dataset.setup), back));
}

/** 코멘트는 이렇게 진행돼요(시작 준비 1단계) */
const howHtml = () => html`<div class="w15how"><b>${t("o16.how")}</b><ol>${[1, 2, 3].map((i) => html`<li><i>${i}</i><span><b>${t(`o16.how${i}`)}</b><small>${t(`o16.how${i}_sub`)}</small></span></li>`)}</ol></div>`;

/** 시작 준비 n단계(1 코멘트 상품 · 2 정산 계좌 · 3 악보마켓) — 가입과 같은 전체 화면 틀 */
export async function setupView(host, data, n, back) {
  document.body.classList.add("onb");
  const el = fresh(host);
  const names = [t("o16.su_n1"), t("o16.su_n2"), t("o16.su_n3")];
  const frame = (body, foot) => html`<div id="ob16su"><div class="top"><div class="r1"><button type="button" class="bk" data-back>‹ ${t("common.prev")}</button></div>
      <div class="r2"><b>${t("o16.su_step", { n, name: names[n - 1] })}</b><span>${t("o16.su_only")}</span></div>
      <div class="seg">${names.map((_, i) => html`<i class="${i + 1 < n ? "dn" : i + 1 === n ? "on" : ""}"></i>`)}</div><div class="nm">${names.map((x, i) => html`<span class="${i + 1 < n ? "dn" : i + 1 === n ? "on" : ""}">${x}</span>`)}</div></div>
    <div class="sc"><div class="in">${body}<div class="ft" data-ft>${foot}</div></div></div></div>`;
  const leave = () => {
    document.body.classList.remove("onb");
    back();
  };
  const after = async () => {
    await refreshMe();
    return setupView(host, { ...data, setup: session.setup }, n + 1, back);
  };
  const finish = () => {
    document.body.classList.remove("onb");
    toast(t("ob.ready"));
    go("/pro");
  };
  const num = priceNumber;
  // 12.27 시안: 「다음」이 잠겨 있으면 버튼 위에 어느 칸을 확인할지, 가격이 규칙에 안 맞으면 칸 아래에 이유와 예시 금액
  const hint = (k) => html`<small class="w15ph" data-h="${k}" hidden></small>`;
  /** 칸 아래 안내와 버튼 위 안내를 고친다. probs: { 칸: 안내 }, names: { 칸: 이름 }, touched: 손댄 칸만 칸 아래에 보인다 */
  const showWhy = (probs, names, touched) => {
    for (const h of el.querySelectorAll("[data-h]")) {
      const msg = touched.has(h.dataset.h) ? (probs[h.dataset.h] ?? "") : "";
      h.textContent = msg;
      h.hidden = !msg;
    }
    const bad = Object.keys(names).filter((k) => probs[k]);
    const why = el.querySelector("[data-why]");
    if (why) {
      why.textContent = bad.length ? t("v17d.why", { list: bad.map((k) => names[k]).join(" · ") }) : "";
      why.hidden = !bad.length;
    }
    const b = el.querySelector("[data-nx]");
    if (b) b.disabled = bad.length > 0;
  };
  if (n === 1) {
    const [exp, mine, intake] = await Promise.all([api.expert(data.profile.id).catch(() => null), api.myServices().catch(() => null), api.acceptQuota().catch(() => null)]);
    const incl = exp?.expert?.policies?.crit_included_minutes;
    const cats = data.profile.categories ?? [];
    // 이미 만든 상품이 있으면(뒤로 돌아왔을 때) 그 값을 고친다
    const cur = (mine?.services ?? []).find((s) => s.kind === "crit" && s.status === "active" && s.mediaType === "video");
    const d = { p1: priceText(cur?.priceKrw ?? 0), p2: priceText(cur?.perMinuteKrw ?? 0), cap: intake?.intake?.weeklyLimit ?? 0 };
    const unit = exp?.expert?.policies?.crit_price_unit_krw ?? 1000;
    const probs = () => ({ p1: priceProblem(num(d.p1), { unit }), p2: priceProblem(num(d.p2), { unit }) });
    const valid = () => !probs().p1 && !probs().p2;
    const withMin = typeof incl === "number";
    const base = withMin ? t("o16.su1_base", { min: incl }) : t("ob.p_base_plain");
    const per = withMin ? t("o16.su1_per", { min: incl }) : t("ob.p_per");
    const touched = new Set(Object.keys(d).filter((k) => k !== "cap" && d[k]));
    el.innerHTML = String(frame(html`<h2>${br(t("o16.su1_q"))}</h2><p class="sub">${t("o16.su1_d")}</p>${howHtml()}
      <div class="card"><h3>${t("ob.p_price")} <em class="rq">${t("join.required")}</em></h3><p class="sm">${br(t("o16.su1_price_sub"))}</p>
        ${cats.length > 1 && !cur ? html`<label class="one" style="margin:14px 0 12px"><span>${t("pro.041")}</span><select class="w15in" id="cat">${cats.map((c) => html`<option value="${c.id}">${td(c.name)}</option>`)}</select></label>` : ""}
        <div class="g2"><label><span>${base}</span><input class="w15in" data-f="p1" value="${d.p1}" placeholder="${t("o16.su1_ph1")}" inputmode="numeric" maxlength="11" autocomplete="off">${hint("p1")}</label>
          <label><span>${per}</span><input class="w15in" data-f="p2" value="${d.p2}" placeholder="${t("o16.su1_ph2")}" inputmode="numeric" maxlength="11" autocomplete="off">${hint("p2")}</label></div></div>
      <div class="card"><h3>${t("o16.su1_week")}</h3><p class="sm">${t("o16.su1_week_sub")}</p><div class="ch">${[...new Set([0, 3, 5, 10, d.cap])].map((x) => html`<button type="button" class="${d.cap === x ? "on" : ""}" data-cap="${x}">${x ? t("ob.p_week_n", { n: x }) : t("ob.p_unlimited")}</button>`)}</div></div>
      <div class="card"><h3>${t("ob.p_items")} <small>${t("o16.su1_same")}</small></h3><ul class="w15ul"><li>${t("o16.kit1")}</li><li>${t("o16.kit2")}</li><li>${t("o16.kit3")}</li></ul></div>`,
      html`<p class="w15why" data-why hidden></p><button type="button" class="pri" data-nx${valid() ? "" : raw(" disabled")}>${t("common.next")}</button>`));
    const nb = () => showWhy(probs(), { p1: base, p2: per }, touched);
    nb();
    el.addEventListener("input", (e) => {
      const k = e.target.dataset.f;
      if (!k) return;
      formatPriceInput(e.target);
      d[k] = e.target.value;
      touched.add(k);
      nb();
    });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.cap != null) {
        d.cap = Number(b.dataset.cap);
        return el.querySelectorAll("[data-cap]").forEach((x) => x.classList.toggle("on", x === b));
      }
      if ("nx" in b.dataset)
        busy(b, async () => {
          if (!valid()) throw new Error(t("ob.p_unit"));
          const priceKrw = num(d.p1);
          const perMinuteKrw = num(d.p2);
          if (cur) {
            if (cur.priceKrw !== priceKrw || cur.perMinuteKrw !== perMinuteKrw) await api.updateService(cur.id, { priceKrw, perMinuteKrw });
          } else {
            const categoryId = el.querySelector("#cat")?.value ?? cats[0]?.id;
            if (!categoryId) throw new Error(t("pro.050"));
            const cat = cats.find((c) => c.id === categoryId);
            await api.createService({ categoryId, title: t("ob.p_title", { field: td(cat?.name) ?? "" }).trim(), mediaType: "video", priceKrw, perMinuteKrw });
          }
          await api.setAcceptQuota({ weeklyLimit: d.cap || null }).catch(() => {});
          await after();
        });
    });
  } else if (n === 2) {
    el.innerHTML = String(frame(html`<h2>${br(t("o16.su2_q"))}</h2><p class="sub">${t("o16.su2_d")}</p>
      <div class="card obpa" id="pa"></div><div class="card soft"><h3>${t("ob.a_who")}</h3><p class="sm">${t("ob.a_tax")}</p></div>`,
      html`<button type="button" class="pri" data-nx>${t("common.next")}</button>`));
    renderPayoutAccount(el.querySelector("#pa"));
    el.querySelector("[data-nx]").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        await refreshMe();
        if (!session.setup?.hasAccount && session.setup?.accountAvailable !== false) throw new Error(t("ob.a_need"));
        await after();
      }),
    );
  } else {
    const cats = data.profile.categories ?? [];
    const m = { none: false, files: [], n: "", c: "", p: "", ok: false, cat: cats[0]?.id ?? "" };
    const NOTE_PRICE = { unit: 1000, min: 5000, max: 50000 };
    const names = { files: t("v17d.f_file"), n: t("o16.su3_title"), c: t("o16.su3_composer"), p: t("o16.su3_price"), ok: t("v17d.f_copyright") };
    const probs = () => ({ files: m.files.length ? "" : "x", n: m.n.trim() ? "" : "x", c: m.c.trim() ? "" : "x", p: priceProblem(num(m.p), NOTE_PRICE), ok: m.ok ? "" : "x" });
    const valid = () => Object.values(probs()).every((x) => !x);
    const touched = new Set();
    const foot = () => (m.none
      ? html`<button type="button" class="pri" data-skip>${t("o16.su3_start")}</button>`
      : html`<p class="w15why" data-why hidden></p><button type="button" class="sec" data-skip>${t("ob.m_skip")}</button><button type="button" class="pri" data-nx${valid() ? "" : raw(" disabled")}>${t("ob.m_go")}</button>`);
    const fileCard = () => html`<h3>${t("o16.su3_file")} <em class="rq">${t("join.required")}</em> <small>${t("o16.su3_file_sub")}</small></h3>
      ${m.files.length
        ? html`<div class="w15pgs">${m.files.slice(0, 6).map((f, i) => html`<div class="pg${i === 0 ? " cv" : ""}"><img src="${f.url}" alt=""><i>${t("o16.su3_page", { n: i + 1 })}</i>${i === 0 ? html`<em>${t("o16.su3_taste")}</em>` : ""}</div>`)}${m.files.length > 6 ? html`<div class="pg more">＋${t("o16.su3_page", { n: m.files.length - 6 })}</div>` : ""}</div>
            <div class="w15fm"><div><b>${t("o16.su3_count", { n: m.files.length })}</b><small>${t("o16.su3_taste_sub")}</small></div><label class="lnk">${t("o16.su3_again")}<input type="file" data-pages accept="image/jpeg,image/png" multiple hidden></label></div>`
        : html`<div class="w15up2"><label class="file"><b>＋ ${t("o16.su3_up")}</b><small>${t("o16.su3_up_sub")}</small><input type="file" data-pages accept="image/jpeg,image/png" multiple hidden></label></div><p class="sm" style="margin:8px 0 0">${t("o16.su3_taste_note")}</p>`}`;
    const draw = () => {
      el.innerHTML = String(frame(html`<h2>${br(t("o16.su3_q"))}</h2><p class="sub">${t("o16.su3_d")}</p>
        <label class="ok w15none"><input type="checkbox" data-none${m.none ? raw(" checked") : ""}><span><b>${t("o16.su3_none")}</b><small>${t("o16.su3_none_sub")}</small></span></label>
        ${m.none ? "" : html`<div class="card" data-filecard>${fileCard()}</div>
          <div class="card"><h3>${t("o16.su3_info")} <em class="rq">${t("join.required")}</em></h3>
            ${cats.length > 1 ? html`<label class="one"><span>${t("pro.041")}</span><select class="w15in" data-f="cat">${cats.map((c) => html`<option value="${c.id}"${m.cat === c.id ? raw(" selected") : ""}>${td(c.name)}</option>`)}</select></label>` : ""}
            <div class="g2" style="margin-top:14px"><label><span>${t("o16.su3_title")}</span><input class="w15in" data-f="n" value="${m.n}" placeholder="${t("o16.su3_ph_title")}" maxlength="100" autocomplete="off"></label><label><span>${t("o16.su3_composer")}</span><input class="w15in" data-f="c" value="${m.c}" placeholder="${t("o16.su3_ph_composer")}" maxlength="60" autocomplete="off"></label></div>
            <label class="one"><span>${t("o16.su3_price")}</span><input class="w15in" data-f="p" value="${m.p}" placeholder="${t("o16.su3_ph_price")}" inputmode="numeric" maxlength="8" autocomplete="off">${hint("p")}</label></div>
          <label class="ok"><input type="checkbox" data-cr${m.ok ? raw(" checked") : ""}><span>${t("o16.su3_copyright")}</span></label>`}`, foot()));
      el.querySelector("[data-back]").addEventListener("click", () => setupView(host, data, 2, back));
      nb();
    };
    const nb = () => (m.none ? null : showWhy(probs(), names, touched));
    draw();
    el.addEventListener("input", (e) => {
      const k = e.target.dataset.f;
      if (!k) return;
      if (k === "p") formatPriceInput(e.target);
      m[k] = e.target.value;
      touched.add(k);
      nb();
    });
    el.addEventListener("change", (e) => {
      const tg = e.target;
      if ("none" in tg.dataset) return ((m.none = tg.checked), draw());
      if ("cr" in tg.dataset) return ((m.ok = tg.checked), nb());
      if ("pages" in tg.dataset) {
        const files = [...(tg.files ?? [])].filter((f) => /^image\/(jpeg|png)$/.test(f.type));
        if (!files.length) return toast(t("o16.su3_only_img"));
        for (const f of m.files) URL.revokeObjectURL(f.url);
        m.files = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
        el.querySelector("[data-filecard]").innerHTML = String(fileCard());
        nb();
      }
    });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if ("skip" in b.dataset) return finish();
      if ("nx" in b.dataset)
        busy(b, async () => {
          if (!valid()) return;
          if (!m.cat) throw new Error(t("pro.050"));
          // 악보를 만들고 → 쪽을 차례로 올리고 → 운영팀 확인 요청(맛보기는 첫 쪽)
          const { note } = await api.createNote({ kind: "annotated", categoryId: m.cat, title: m.n.trim(), composer: m.c.trim(), priceKrw: num(m.p) });
          let page = 1;
          for (const f of m.files) await api.setNotePage(note.id, page++, await uploadOne(f.file, undefined, undefined, "note_page"));
          await api.updateNote(note.id, { previewPages: [1], copyrightConfirmed: true });
          await api.noteStep(note.id, "submit");
          finish();
        });
    });
    return;
  }
  el.querySelector("[data-back]").addEventListener("click", () => (n > 1 ? setupView(host, data, n - 1, back) : leave()));
}
