// 마이페이지(웹 v17) — 메뉴는 마이 홈 → 활동(일정 · 내가 산 악보 · 찜 · 결제 내역 · 내 파일) → 도움(알림 · 설정 · 고객센터).
// 오른쪽 내용([data-pop]) 안에서 누른 화면은 팝업으로 열린다(router.js). 닫히면 pop:closed를 받아 뒤 화면을 다시 받는다.
// 모두 서버(/me/*)에서 받은 값만 그린다.
import { api } from "../api.js";
import { markReprompt } from "../login-flow.js";
import { isTeacher, logout, refreshMe, session, whenReady } from "../session.js";
import { lang, t as tr, td } from "../shared/i18n.js";
import { busy, bytesText, confirmDialog, dateText, html, raw, state, toast, view, won, wonHtml } from "../shared/ui.js";
import { EXPERT_STATUS, MEDIA_TYPE, ORDER_STATUS, isCritDraft, teacherName } from "../labels.js";
import * as onb from "../onboarding.js";
import { enablePush, pushPermission } from "../push.js";
import { closePop, go } from "../router.js";
import { critState, fileIcon, md, payMethodText, pieceTitle } from "./order-buyer.js";
import { IC, pic, shortLine } from "./v6-parts.js";
import { specLines } from "./teacher-view.js";
import { dday, longDate, nearestGoal, schedulesBody } from "./schedules.js";
import { bindNotePdf } from "../note-pdf.js";

const MENU = [
  ["", [["home", "/my", tr("my.menu.home")]]],
  [tr("v17b.g_activity"), [
    ["schedules", "/schedules", tr("schedule.title")],
    ["notes", "/my/notes", tr("my.menu.notes")],
    ["favorites", "/my/favorites", tr("my.menu.favorites")],
    ["payments", "/my/payments", tr("my.menu.payments")],
    ["files", "/my/files", tr("my.menu.files")],
  ]],
  [tr("v17b.g_help"), [
    ["notifications", "/my/notifications", tr("w16c.my_menu_noti")],
    ["settings", "/my/settings", tr("my.menu.settings")],
    ["help", "/help", tr("my.menu.help")],
  ]],
];
const TITLE = { ...Object.fromEntries(MENU.flatMap(([, items]) => items.map(([k, , n]) => [k, n]))), profile: tr("my.title.profile") };

// 배우는 것: 가입 질문(onboarding.js)과 같은 목적 · 단계 값을 같은 칸(goals · levels)에 저장한다 → 선생님 찾기의 내 맞춤 필터가 그대로 읽는다
const studentLevels = (type) => onb.STUDENT_LEVELS[type] ?? [];
const learning = (st) => {
  const goal = (st.goals ?? []).find((g) => onb.TYPES.some(([k]) => k === g)) ?? "";
  return { goal, level: goal ? onb.levelValue(goal, st.levels?.[goal] ?? "") : "" };
};
const goalName = (g) => onb.TYPES.find(([k]) => k === g)?.[1] ?? "";
/** 01012345678 → 010-1234-5678 */
const phoneText = (p) => (/^01\d{8,9}$/.test(p ?? "") ? p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3") : p ?? "");
/** 생년월일 칸: 숫자 8자리를 적으면 점을 찍어 보여 준다. bdText 2008. 05. 14 · bdIso 2008-05-14(없는 날짜 · 앞날은 "") · bdHint [안내, 클래스] */
const digits = (v) => String(v ?? "").replace(/\D/g, "").slice(0, 8);
const bdText = (v) => digits(v).replace(/^(\d{4})(\d{1,2})(\d*)$/, (_, y, m, d) => [y, m, d].filter(Boolean).join(". "));
const bdIso = (v) => {
  const iso = digits(v).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const day = new Date(`${iso}T00:00:00Z`);
  return iso.length === 10 && iso >= "1900" && !Number.isNaN(+day) && day.toISOString().startsWith(iso) && +day <= Date.now() ? iso : "";
};
const bdHint = (v) => (digits(v).length < 8 ? [tr("v17b.bd_help"), ""] : bdIso(v) ? ["", ""] : [tr("v17b.bd_bad"), " bad"]);
/** 알림 시각: 방금 · 5분 전 · 2시간 전, 하루가 지났으면 12월 4일 */
const ago = (iso) => {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (!(min < 1440)) return md(iso);
  const rel = new Intl.RelativeTimeFormat(lang);
  return min < 1 ? tr("v17b.just_now") : min < 60 ? rel.format(-min, "minute") : rel.format(-Math.floor(min / 60), "hour");
};
/** 로그아웃 확인 창(왼쪽 메뉴 · 설정) */
const askLogout = async (btn) => (await confirmDialog({ title: tr("v17b.out_t"), body: tr("v17b.out_b"), ok: tr("my.logout"), cancel: tr("common.cancel") })) && busy(btn, logout);
const INQ_STATUS = { open: [tr("my.inq_open"), "y"], answered: [tr("my.inq_answered"), "g"], closed: [tr("my.inq_closed"), "m"] };

export function myPage(key) {
  return async (el, ctx = {}) => {
    await whenReady();
    const logged = !!session.user;
    const name = session.me?.displayName || session.me?.email || "";
    const main = html`<div class="my17b"${ctx.pop ? "" : raw(" data-pop")}>${key === "help" && !logged ? html`<div class="pgh"><h1>${tr("v17b.help_out_h")}</h1></div>` : html`<h1>${TITLE[key]}</h1>`}<div class="my17x"></div></div>`;
    const on0 = key === "profile" ? "home" : key; // 내 정보는 마이 홈 안의 화면
    el.innerHTML = String(html`<div class="wrap my17${ctx.pop ? " pop" : key === "help" && !logged ? " out" : ""}">${logged && !ctx.pop
      ? html`<div class="cols l"><aside class="side stick"><div class="me"><i>${(name || "?").slice(0, 1)}</i><div><b>${name ? tr("my.hello_name", { name }) : tr("my.my_account")}</b><small id="meSub">${tr("w16c.my_role")}</small></div></div>
          <nav aria-label="${tr("hd.mypage")}">${MENU.map(([g, items]) => html`${g ? html`<h6>${g}</h6>` : ""}${items.map(([k, href, n]) => html`<a href="${href}" class="${k === on0 ? "on" : ""}"${k === on0 ? raw(' aria-current="page"') : ""}>${n}${k === "notifications" ? html`<em id="notiCnt" hidden></em>` : ""}</a>`)}`)}</nav>
          <button type="button" class="my17lo" id="sideOut">${tr("my.logout")}</button></aside>${main}</div>`
      : main}</div>`);
    // 좁은 화면에서는 메뉴가 가로로 스크롤되니, 고른 메뉴가 보이게 옮겨 둔다
    const nav = el.querySelector(".side nav");
    const on = nav?.querySelector("a.on");
    if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - 60;
    el.querySelector("#sideOut")?.addEventListener("click", (e) => askLogout(e.currentTarget));
    // 이름 아래 한 줄(악기 · 목적)과 새 알림 수는 뒤따라 채운다
    const side = () => {
      if (!nav) return;
      Promise.all([api.myProfile(), api.categories()]).then(([{ profile: p }, { categories }]) => {
        const cats = p.student.categoryIds.map((id) => td(categories.find((c) => c.id === id)?.name)).filter(Boolean).slice(0, 2);
        el.querySelector("#meSub").textContent = [...cats, goalName(learning(p.student).goal)].filter(Boolean).join(" · ") || tr("w16c.my_role");
        const nm = p.displayName || p.email || "";
        if (nm) {
          el.querySelector(".side .me i").textContent = nm[0];
          el.querySelector(".side .me b").textContent = tr("my.hello_name", { name: nm });
        }
      }).catch(() => {});
      api.notifications({ limit: 1 }).then((r) => {
        const em = el.querySelector("#notiCnt");
        em.textContent = r.unread > 99 ? "99+" : String(r.unread || "");
        em.hidden = !r.unread;
      }).catch(() => {});
    };
    side();
    const body = (box) => BODY[key](box, { ...ctx, isPop: !!ctx.pop, redraw: refresh });
    let lastHref = "";
    el.addEventListener("click", (e) => (lastHref = e.target.closest?.(".my17x a[href]")?.getAttribute("href") ?? ""), true);
    // 새로 그릴 때는 다 그린 뒤에 한 번에 바꿔 끼워 보던 자리가 움직이지 않게 한다
    async function refresh() {
      const cur = el.querySelector(".my17x");
      const next = document.createElement("div");
      next.className = "my17x";
      await body(next);
      // 누르고 있던 링크를 새로 그린 화면에서도 이어 잡는다(키보드 사용자)
      const href = lastHref;
      cur.replaceWith(next);
      if (href) [...next.querySelectorAll("a[href]")].find((a) => a.getAttribute("href") === href)?.focus({ preventScroll: true });
      side();
    }
    el.addEventListener("pop:closed", () => refresh().catch(() => {}));
    await body(el.querySelector(".my17x"));
  };
}

/** 커서로 이어 받는 목록. load(cursor) → { [key]: [], nextCursor } */
async function paged(el, load, key, render, empty) {
  let items = [];
  let cursor;
  const draw = () =>
    items.length
      ? html`${render(items)}${cursor ? html`<p style="text-align:center;margin-top:14px"><button type="button" class="b sm" data-more>${tr("common.more")}</button></p>` : ""}`
      : empty;
  const more = async () => {
    const r = await load(cursor);
    items = items.concat(r[key]);
    cursor = r.nextCursor ?? undefined;
    return r;
  };
  await view(el, more, draw);
  el.onclick = async (e) => {
    const b = e.target.closest("[data-more]");
    if (b) await busy(b, async () => (await more(), (el.innerHTML = String(draw()))));
  };
  return () => items;
}

/** 친구 초대 · 추천 보상: 내 초대코드(복사) · 추천한 선생님 수 · 보상 합계. 보상 받는 방법(계좌 등록)은 아직 정하지 않았다 */
function inviteSection(el) {
  const when = (ev) => {
    if (ev.active) return ev.endsAt ? tr("my.event_running", { from: dateText(ev.startsAt), to: dateText(ev.endsAt) }) : tr("my.event_running_open", { from: dateText(ev.startsAt) });
    if (ev.endsAt && Date.parse(ev.endsAt) <= Date.now()) return tr("my.event_ended");
    if (ev.startsAt) return tr("my.event_starts", { from: dateText(ev.startsAt) });
    return tr("my.event_soon");
  };
  view(el, () => api.myReferral(), ({ referral: r }) => {
    const t = r.totals;
    return html`<p class="note">${tr("my.code_desc", { pct: r.event.rewardPct ?? "-" })}</p>
      <p class="note" style="margin-top:6px">${when(r.event)} ${tr("my.event_same")} </p>
      <label class="lab">${tr("my.invite_code")}</label>
      <div style="display:flex;gap:8px"><input class="inp" id="invCode" readonly value="${r.code}"><button type="button" class="b" id="invCopy">${tr("my.copy")}</button></div>
      <dl class="kv" style="margin-top:12px"><dt>${tr("my.referred")}</dt><dd>${tr("my.n_people", { n: r.referredTeachers })}${r.referredTeachers ? ` (${tr("my.approved_n", { n: r.approvedTeachers })})` : ""}</dd>
        <dt>${tr("my.reward_pending")}</dt><dd>${won(t.pendingKrw + t.payableKrw)}</dd><dt>${tr("my.reward_paid")}</dt><dd>${won(t.paidKrw)}</dd></dl>
      <p class="note" style="margin-top:6px">${tr("my.reward_cancel_note")}</p>`;
  });
  el.onclick = async (e) => {
    if (!e.target.closest("#invCopy")) return;
    const input = el.querySelector("#invCode");
    try {
      await navigator.clipboard.writeText(input.value);
      toast(tr("my.code_copied"));
    } catch {
      input.select();
      toast(tr("my.code_manual"));
    }
  };
}

const BODY = {
  async home(el, { redraw } = {}) {
    el.addEventListener("click", async (e) => {
      if (e.target.closest("[data-cust]") && (await onb.onboardingDialog((await api.myProfile()).profile, { only: "cust" }))) redraw?.();
    });
    await view(
      el,
      async () => {
        const [{ profile }, { categories }, orders, owned, favs, follows] = await Promise.all([
          api.myProfile(),
          api.categories(),
          api.orders({ role: "buyer", limit: 50 }),
          api.purchasedNotes().catch(() => ({ notes: [] })),
          api.favoriteIds().catch(() => ({ ids: [] })),
          api.mySchedules().catch(() => ({ schedules: [] })),
        ]);
        const crit = orders.orders.filter((o) => (o.service?.kind ?? "crit") === "crit" && !isCritDraft(o));
        // 「지금 확인해 주세요」 = 내 코멘트 카드에 누를 일(코멘트 보기 · 다시 올리기)이 있는 주문
        const todo = crit.filter((o) => critState(o).btn);
        // 취소 · 환불 건은 목록 응답에 까닭(자동 환불 등)이 없어 상세에서 채운다 — 상태 이름이 내 코멘트와 같게
        const recent = await Promise.all(crit.filter((o) => !critState(o).btn).slice(0, 3).map(async (o) =>
          ["refunded", "refund_requested", "cancelled"].includes(o.status) ? { ...o, ...(await api.order(o.id).then((r) => r.order, () => null)) } : o));
        // 곡 이름 · 결과 화면 주소는 제출에 있다 — 보이는 것만 받는다
        const subs = new Map(await Promise.all([...todo.slice(0, 3), ...recent].map(async (o) => [o.id, ["paid", "waiting_submission"].includes(o.status) ? null : await api.submissions(o.id).then((r) => r.submissions?.at(-1), () => null)])));
        const goal = nearestGoal(follows);
        return { p: profile, categories, count: `${crit.length}${orders.nextCursor ? "+" : ""}`, todo, recent, subs, owned: owned.notes.length, favs: (favs.ids ?? []).length, goal };
      },
      ({ p, categories, count, todo, recent, subs, owned, favs, goal }) => {
        const c = p.customer ?? {};
        const guard = c.joinedBy === "guardian";
        const open = c.open !== false; // 처리방침 시행 전에는 고객정보 줄을 보이지 않는다
        const { goal: g, level } = learning(p.student);
        const inst = p.student.categoryIds.map((id) => td(categories.find((x) => x.id === id)?.name)).filter(Boolean).join(" · ");
        const info = [
          [tr("my.name"), p.displayName ? `${p.displayName}${p.englishName ? ` (${p.englishName})` : ""}` : ""],
          [tr("v17b.inst"), inst],
          [tr(onb.asksLevel(g) ? "v17b.goal_level" : "v17b.goal"), [goalName(g), level && onb.asksLevel(g) ? onb.levelName(g, level) : ""].filter(Boolean).join(" · ")],
          ...(!open ? [] : [[tr("v17b.joined_by"), guard ? tr("v17b.by_guardian", { name: c.guardianName ?? "" }).trim() : c.joinedBy ? tr("v17b.by_self") : ""],
          [tr(guard ? "v17b.birth_home_g" : "v17b.birth"), bdText(c.birthDate)],
          [tr(guard ? "v17b.phone_g" : "v17b.phone"), phoneText(c.phone)]]),
          [tr(guard ? "v17b.email_g" : "v17b.email"), c.email ?? p.email ?? ""],
        ];
        const row = (o, act) => {
          const v = critState(o);
          const sub = subs.get(o.id);
          const href = sub && o.deliveredAt && ["feedback_completed", "completed"].includes(o.status) ? `/submissions/${sub.id}` : `/orders/${o.id}`;
          return html`<a class="my17r" href="${href}"><span class="t"><b>${pieceTitle(o, sub)}</b><small>${teacherName(o.service?.expertDisplayName)} · ${tr("my.requested_on", { date: md(o.createdAt) })}</small></span>${act
            ? html`<span class="go">${v.btn[1]}</span>`
            : html`<span class="s${v.done ? "" : " ing"}">${v.chip[1]}</span><i></i>`}</a>`;
        };
        const ex = session.expert;
        const tb = isTeacher()
          ? [tr("my.approved_title"), tr("v17b.t_ok_sub"), tr("hd.to_teacher"), "/pro"]
          : ex?.status === "pending"
            ? [tr("v17b.t_wait"), tr("v17b.t_wait_sub"), tr("v17b.t_wait_go"), "/join"]
          : ex
            ? [tr("my.apply_status", { s: EXPERT_STATUS[ex.status]?.[0] ?? ex.status }), ex.reviewNote ?? tr("my.reviewing"), tr("my.view_apply"), "/join"]
            : [tr("my.teach_q"), tr("v17b.t_sub"), tr("header.become_teacher"), "/join"];
        return html`<section class="my17c"><h2>${tr("my.title.profile")}<a href="/my/profile">${tr("my.edit")}</a></h2><dl class="my17i">${info.map(([k, v]) => html`<div><dt>${k}</dt><dd class="${v ? "" : "nil"}">${v || tr("v17b.nil")}</dd></div>`)}</dl>${c.complete || !open ? "" : html`<div class="my17l"><span>${tr("v17b.need_cust")}</span><button type="button" data-cust>${tr("v17c.cust_fill")}</button></div>`}</section>
          <div class="my17n"><a href="/orders"><small>${tr("w16c.my_stat_orders")}</small><b>${count}</b></a><a href="/my/notes"><small>${tr("my.menu.notes")}</small><b>${owned}</b></a><a href="/my/favorites"><small>${tr("w16c.my_stat_favs")}</small><b>${favs}</b></a></div>
          ${todo.length ? html`<section class="my17c"><h2>${tr("v17b.todo")} <em>${todo.length}</em></h2>${todo.slice(0, 3).map((o) => row(o, true))}${todo.length > 3 ? html`<a class="more" href="/orders">${tr("v17b.more_n", { n: todo.length - 3 })}</a>` : ""}</section>` : ""}
          <section class="my17c"><h2>${tr("my.recent")}<a href="/orders">${tr("my.view_all")}</a></h2>${recent.length ? recent.map((o) => row(o)) : html`<p class="no">${tr(todo.length ? "v17b.no_other" : "v17b.no_orders")}</p>`}</section>
          ${goal ? html`<section class="my17c"><h2>${tr("schedule.title")}<a href="/schedules">${tr("my.view_all")}</a></h2><a class="my17r" href="/schedules"><span class="t"><b>${goal.title}</b><small>${tr("v17b.my_goal")} · ${longDate(goal.startsOn)}</small></span><span class="s hot">${dday(goal.startsOn) ? `D-${dday(goal.startsOn)}` : "D-DAY"}</span><i></i></a></section>` : ""}
          <section class="my17t"><div><b>${tb[0]}</b><small>${tb[1]}</small></div><a href="${tb[3]}">${tb[2]}</a></section>`;
      },
    );
  },

  schedules: (el, ctx) => schedulesBody(el, ctx),

  async profile(el, { isPop } = {}) {
    const data = await view(el, () => Promise.all([api.myProfile(), api.categories()]), () => null);
    if (!data) return;
    const [{ profile: p }, { categories }] = data;
    const music = categories.find((c) => !c.parentId && c.slug === "music");
    const cats = categories.filter((c) => c.parentId && (!music || c.parentId === music.id));
    const c0 = p.customer ?? {};
    const open = c0.open !== false; // 처리방침 시행 전에는 고객정보 · 영어 이름 · 닉네임 · 배우고 싶은 음악 칸을 보이지 않는다
    const learn = learning(p.student);
    const f = {
      name: p.displayName ?? "", en: p.englishName ?? "", nick: p.nickname ?? "",
      genre: p.student.genre ?? "", cat: null, goal: learn.goal, level: learn.level, etc: "", style: p.student.musicStyle ?? null,
      by: c0.joinedBy || "self", birth: bdText(c0.birthDate), gname: c0.guardianName ?? "", phone: phoneText(c0.phone), email: c0.email ?? p.email ?? "", agree: false,
    };
    // 예전에 직접 적은 단계(지금 목록에 없는 값)는 바꾸기 전까지 고르기 칸에 남겨 둔다
    f.etc = studentLevels(f.goal).length && !studentLevels(f.goal).includes(f.level) ? f.level : "";
    const email0 = f.email;
    const curCat = () => cats.find((c) => c.id === (f.cat ?? p.student.categoryIds[0]));
    const catText = () => (f.cat ? td(curCat()?.name) : p.student.categoryIds.map((id) => td(categories.find((c) => c.id === id)?.name)).filter(Boolean).join(" · "));
    const genre = () => curCat()?.genre ?? f.genre;
    const styled = () => open && genre() === "popular" && ["hobby", "hadv"].includes(f.goal) && !!onb.musicStyleHtml;
    const age = () => onb.ageOf(bdIso(f.birth));
    const req = html` <i class="my17q">${tr("v17b.req")}</i>`;
    const input = (k, label, { ph = "", type = "text", mode = "", max = 50, mark = "", auto = "" } = {}) =>
      html`<div><label class="lab" for="pf-${k}">${label}${mark}</label><input class="inp" id="pf-${k}" data-f="${k}" type="${type}" maxlength="${max}" placeholder="${ph}" value="${f[k]}"${mode ? raw(` inputmode="${mode}"`) : ""}${auto ? raw(` autocomplete="${auto}"`) : ""}></div>`;
    const opt = html` <small>${tr("v17b.opt")}</small>`;
    const select = (k, label, list, cur) => html`<div><label class="lab" for="pf-${k}">${label}</label><select class="inp" id="pf-${k}" data-s="${k}"><option value="">${tr("v17b.unset")}</option>${list.map(([v, n]) => html`<option value="${v}"${v === cur ? raw(" selected") : ""}>${n}</option>`)}</select></div>`;
    const draw = () => {
      const lv = f.goal ? studentLevels(f.goal) : [];
      const g = f.by === "guardian";
      const [hint, bad] = bdHint(f.birth);
      el.innerHTML = String(html`<section class="my17c f"><h2>${tr("my.name")}</h2><p class="d">${tr("v17b.name_sub")}</p><div class="g2">${input("name", tr("my.name"))}${open ? html`${input("en", tr("v17b.en_name"), { ph: tr("v17b.en_ph"), mark: opt })}${input("nick", tr("v17b.nick"), { ph: tr("v17b.nick_ph"), mark: opt, max: 30 })}` : ""}</div></section>
        <section class="my17c f"><h2>${tr("v17b.learn")}</h2><div class="g2"><div><span class="lab">${tr("v17b.inst")}</span><button type="button" class="inp my17pk" data-pick><span>${catText() || tr("v17b.pick")}</span><i aria-hidden="true">⌄</i></button></div>
          ${select("goal", tr("v17b.goal"), onb.TYPES.map(([k, n]) => [k, n]), f.goal)}${lv.length ? select("level", tr("v17b.level"), [...lv, ...(f.etc ? [f.etc] : [])].map((x) => [x, onb.levelName(f.goal, x)]), f.level) : ""}</div>
          ${styled() ? html`<h3>${tr("v17b.style_h")}</h3>${onb.musicStyleHtml(f.style, curCat()?.slug)}` : ""}</section>
        ${!open ? "" : html`<section class="my17c f"><h2>${tr("v17b.cust")}</h2><label class="my17ck top"><input type="checkbox" id="pf-by" data-by${g ? raw(" checked") : ""}><span>${tr("v17b.guard_ck")}</span></label>
          <div class="g2"><div><label class="lab" for="pf-birth">${tr(g ? "v17b.birth_student" : "v17b.birth")}${req}</label><input class="inp" id="pf-birth" data-bd type="text" inputmode="numeric" autocomplete="bday" maxlength="12" placeholder="${tr("v17b.bd_ph")}" value="${f.birth}"><small class="my17bd${bad}" aria-live="polite">${hint}</small></div>${g ? input("gname", tr("v17b.gname"), { mark: req }) : ""}${input("phone", tr(g ? "v17b.phone_g" : "v17b.phone"), { ph: "010-0000-0000", type: "tel", mode: "tel", mark: req, max: 20, auto: "tel" })}${input("email", tr(g ? "v17b.email_g" : "v17b.email"), { ph: "name@example.com", type: "email", mark: req, max: 254, auto: "email" })}</div>
          ${g && !c0.guardianConsentAt ? html`<label class="my17ck"><input type="checkbox" data-agree${f.agree ? raw(" checked") : ""}><span>${tr("v17b.guard_agree")}</span></label>` : ""}</section>`}
        <p class="err my17e" role="alert" hidden></p><div class="my17s"><button type="button" class="b dk" data-save>${tr("my.save")}</button></div>`);
    };
    draw();
    // 고객정보를 아직 한 번도 안 적은 옛 회원은 그 칸을 비워 둔 채로도 이름 · 배우는 것을 저장할 수 있다
    const untouched = () => !open || (!c0.complete && f.by === (c0.joinedBy || "self") && !f.birth.trim() && !f.phone.trim() && f.email.trim() === email0);
    const check = () => {
      if (!f.name.trim()) return ["name", tr("v17b.e_name")];
      if (untouched()) return null;
      if (age() === null || age() > 120) return ["birth", tr(f.birth.trim() ? "v17b.e_birth8" : "v17b.e_birth")];
      if ((age() < 14) !== (f.by === "guardian")) return ["by", tr(age() < 14 ? "v17b.e_minor" : "v17b.e_adult")];
      if (f.by === "guardian" && !f.gname.trim()) return ["gname", tr("v17b.e_gname")];
      if (!/^(01\d{8,9}|\+\d{8,15})$/.test(f.phone.replace(/[^0-9+]/g, ""))) return ["phone", tr("v17b.e_phone")];
      if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return ["email", tr("my.check_email")];
      if (f.by === "guardian" && !c0.guardianConsentAt && !f.agree) return ["", tr("v17b.e_agree")];
      return null;
    };
    el.addEventListener("input", (e) => {
      const k = e.target.dataset?.f;
      if (e.target.dataset?.bd !== undefined) {
        // 적던 자리를 지키며 점을 찍는다
        const t = e.target;
        const at = t.selectionStart;
        const n = t.value.slice(0, at).replace(/\D/g, "").length;
        const end = at === t.value.length;
        f.birth = t.value = bdText(t.value);
        if (!end) {
          let i = 0;
          for (let c = 0; i < t.value.length && c < n; i++) if (/\d/.test(t.value[i])) c++;
          t.setSelectionRange(i, i);
        }
        const [hint, bad] = bdHint(t.value);
        Object.assign(t.nextElementSibling, { className: `my17bd${bad}`, textContent: hint });
      } else if (k) f[k] = e.target.value;
      else if (e.target.dataset?.msx !== undefined) f.style = { music: [], wants: [], ...f.style, other: e.target.value.slice(0, 30) };
    });
    el.addEventListener("change", (e) => {
      const t = e.target;
      const s = t.dataset?.s;
      if (s === "goal") Object.assign(f, { goal: t.value, level: "", etc: "" });
      else if (s === "level") f.level = t.value;
      else if (t.dataset?.agree !== undefined) return void (f.agree = t.checked);
      else if (t.dataset?.by !== undefined) f.by = t.checked ? "guardian" : "self";
      else return;
      const id = t.id;
      draw();
      if (id) el.querySelector(`#${id}`)?.focus();
    });
    el.addEventListener("click", async (e) => {
      if (e.target.closest("[data-pick]")) {
        const id = await pickInstrument(cats, curCat(), categories.filter((c) => !c.parentId));
        if (!id) return;
        f.cat = id;
        f.genre = curCat()?.genre ?? f.genre;
        if (f.style && onb.fitMusicStyle) f.style = onb.fitMusicStyle(f.style, curCat()?.slug);
        return draw();
      }
      const m = e.target.closest("[data-msy]");
      if (m && onb.toggleMusicStyle) {
        f.style = onb.toggleMusicStyle(f.style, m.dataset.msy);
        return draw();
      }
      const b = e.target.closest("[data-save]");
      if (!b) return;
      const bad = check();
      const err = el.querySelector(".my17e");
      err.hidden = !bad;
      err.textContent = bad?.[1] ?? "";
      if (bad) return void el.querySelector(`#pf-${bad[0]}`)?.focus();
      busy(b, async () => {
        const skip = untouched();
        await api.updateMe({
          displayName: f.name.trim(), englishName: f.en.trim() || null, nickname: f.nick.trim() || null,
          ...(f.cat ? { categoryIds: [f.cat], ...(curCat()?.genre ? { genre: curCat().genre } : {}) } : {}),
          goals: f.goal ? [f.goal] : [], levels: f.goal && f.level.trim() ? { [f.goal]: f.level.trim() } : null,
          ...(onb.musicStyleHtml ? { musicStyle: styled() ? f.style : null } : {}),
          ...(skip ? {} : { customer: { joinedBy: f.by, birthDate: bdIso(f.birth), guardianName: f.by === "guardian" ? f.gname.trim() : null, phone: f.phone.trim(), email: f.email.trim(), ...(f.agree ? { guardianConsent: true } : {}) } }),
        });
        await refreshMe();
        toast(tr(skip && open ? "v17b.saved_nocust" : "my.saved"));
        if (isPop) closePop();
        else go("/my/profile", { replace: true });
      });
    });
  },

  // 결제 내역: 악보 코멘트 + 악보마켓. 상태 이름은 내 코멘트와 같은 이름, 금액은 실제로 낸 금액
  async payments(el) {
    el.innerHTML = '<div class="pl"></div>';
    const state3 = (p) => {
      if (p.status === "canceled") return [tr("v17b.pay_refund_all"), " rf"];
      if (p.status === "partial_canceled") return [tr("v17b.pay_refund_part", { amount: won(p.canceledKrw) }), ""];
      if (p.orderStatus === "refund_requested") return [ORDER_STATUS.refund_requested[0], ""];
      return [tr("v17b.pay_done"), ""];
    };
    await paged(
      el.querySelector(".pl"),
      (cursor) => api.payments({ cursor }),
      "payments",
      (items) => html`<section class="my17c p">${items.map((p) => {
        const receipt = p.receiptUrl ? html`<a class="lnk my17rc" href="${p.receiptUrl}" target="_blank" rel="noopener noreferrer">${tr("v17c.pd_receipt")}</a>` : "";
        const [st, cls] = state3(p);
        const note = p.kind === "note";
        const d = md(p.approvedAt ?? p.createdAt);
        return html`<a class="my17r" href="${note ? "/my/notes" : `/orders/${p.orderId}`}"><span class="dt">${d}</span><span class="t"><b>${p.pieceTitle || p.orderTitle || tr("w16c.kind")}</b><small><u>${d} · </u>${[teacherName(p.expertDisplayName), tr(note ? "my.market" : "w16c.kind"), payMethodText(p)].filter(Boolean).join(" · ")}</small></span><span class="am${cls}"><b>${wonHtml(p.amountKrw)}</b><small>${st}</small></span><i></i></a>${receipt}`;
      })}</section><p class="my17p">${tr("v17b.pay_note")}</p>`,
      html`<section class="my17c"><p class="no">${tr("my.no_payments")}.</p></section>`,
    );
  },

  async favorites(el) {
    const draw = () =>
      view(el, () => api.favorites(), ({ experts }) =>
        experts.length
          ? html`<section class="my17fv">${experts.map((x) => html`<div class="fr"><a href="/teachers/${x.id}">${pic(x, "fp")}<b>${x.displayName || tr("home.no_name")}</b><em>${(x.categories ?? []).slice(0, 2).map((c) => td(c.name)).join(" · ")}</em><p>${specLines(x).slice(0, 2).join(" · ") || shortLine(x)}</p>${x.stats?.reviewCount ? html`<span class="rt1"><i>★</i>${Number(x.stats.averageStars ?? 0).toFixed(1)}</span>` : ""}</a><button type="button" data-unfav="${x.id}" aria-label="${tr("my.unfav")}">${IC.heart}</button></div>`)}</section>`
          : html`${state.empty(tr("my.no_favs"), tr("v17b.fav_none_sub"), html`<a class="b" href="/find">${tr("orders.221")}</a>`)}`,
      );
    await draw();
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-unfav]");
      if (b) busy(b, async () => (await api.setFavorite(b.dataset.unfav, false), toast(tr("my.unfaved")), draw()));
    });
  },

  async notifications(el, { redraw } = {}) {
    el.innerHTML = String(html`<div class="pn"><div class="notih"><span id="nNew"></span><button type="button" class="lnk m" id="all">${tr("w16c.noti_read_all")}</button></div><div id="nl"></div><p class="note" style="margin-top:14px">${tr("w16c.noti_note")}</p></div>`);
    const listEl = el.querySelector("#nl");
    const KIND = { order: tr("w16c.noti_k_order"), pay: tr("w16c.noti_k_pay"), notice: tr("w16c.noti_k_notice") };
    // 무슨 일인지 이름표만 보고 알 수 있게, 종류가 정해진 알림은 그 이름으로(시안 v17)
    const EVENT = { comment_arrived: tr("w17n.arrived"), materials_requested: tr("w17n.materials"), order_new: tr("w17n.order_new"), order_resubmitted: tr("w17n.resubmitted"), fix_requested: tr("w17n.fix"), fix_answered: tr("w17n.fix_done"), note_sold: tr("w16c.noti_k_note") };
    const head = (unread) => (el.querySelector("#nNew").textContent = unread ? tr("w16c.noti_new", { n: unread }) : tr("w16c.noti_none_new"));
    await paged(
      listEl,
      async (cursor) => {
        const r = await api.notifications({ cursor });
        if (!cursor) head(r.unread ?? 0);
        return r;
      },
      "notifications",
      (items) => html`<div class="lst">${items.map((n) => html`<a ${n.link ? html`href="${n.link.replace(/^#/, "")}"` : ""} data-noti="${n.readAt ? "" : n.id}"><span class="st ${n.readAt ? "m" : "kf"}">${EVENT[n.event] ?? (n.link === "#/schedules" ? tr("schedule.title") : KIND[n.kind]) ?? tr("w16c.noti_k_etc")}</span><div class="gr"><b>${n.title}</b><small>${[n.body, ago(n.createdAt)].filter(Boolean).join(" · ")}</small></div>${n.link ? html`<span class="chev"></span>` : ""}</a>`)}</div>`,
      html`<p class="no">${tr("w16c.noti_empty")}.</p>`,
    );
    el.querySelector("#all").addEventListener("click", (e) => busy(e.currentTarget, async () => (await api.readNotifications(), redraw?.())));
    // 알림을 누르면 읽음으로 바꾸고 그 화면으로 간다(실패해도 이동은 한다)
    listEl.addEventListener("click", (e) => {
      const a = e.target.closest("[data-noti]");
      if (a?.dataset.noti) api.readNotifications([a.dataset.noti]).catch(() => {});
    });
  },

  // 내가 산 악보(주문 목록에서는 빠져 있어 여기서 모아 본다)
  async notes(el) {
    const draw = () =>
      view(el, () => api.purchasedNotes(), ({ notes }) =>
        notes.length
          ? html`<section class="my17c p">${notes.map((n) => html`<div class="my17r st0"><span class="t"><b>${n.title}</b><small>${[teacherName(n.expertDisplayName), tr("market.pages_n", { n: n.pageCount }), n.purchase?.paidAt ? tr("mk.bought_date", { date: md(n.purchase.paidAt) }) : "", n.purchase ? won(n.purchase.amountKrw) : ""].filter(Boolean).join(" · ")}</small></span><a class="vw" href="/market/${n.id}">${tr("v17b.score_info")}</a><button type="button" class="go" data-pdf="${n.id}">${tr(n.purchase?.downloadedAt ? "v17b.dl_again" : "mk.dl")}</button></div>`)}</section><p class="my17p">${tr("v17b.own_note")}</p>`
          : html`<section class="my17c"><p class="no">${tr("w16c.mk_own_none")}.</p></section>`,
      );
    bindNotePdf(el, draw);
    await draw();
  },

  async files(el) {
    el.innerHTML = String(html`<div class="pn"><p class="note" style="margin-bottom:10px">${tr("w16c.files_note")}</p><div id="fl"></div><p class="note" style="margin-top:14px">${tr("w16c.files_foot")}</p></div>`);
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.myFiles(), ({ files }) =>
        files.length
          ? html`<div class="lst myfiles">${files.map((f) => html`<div>${fileIcon(f.fileType !== "video" && f.fileType !== "audio")}<div class="gr"><b>${f.fileName || (f.order ? f.order.title || tr("w16c.kind") : tr("my.file_no_order"))}</b><small>${[MEDIA_TYPE[f.fileType] ?? f.fileType, bytesText(f.fileSize), tr("my.uploaded_on", { date: dateText(f.uploadedAt) }), f.expiresAt ? tr("my.expires_on", { date: dateText(f.expiresAt) }) : "", f.deletable ? "" : tr("w16c.files_in_use_sub")].filter(Boolean).join(" · ")}</small></div>
              ${f.deletable ? html`<button type="button" class="b sm rd" data-del="${f.id}">${tr("my.delete")}</button>` : html`<span class="st y">${tr("w16c.files_in_use")}</span>`}</div>`)}</div>`
          : html`<p class="no">${tr("my.no_files")}.</p>`,
      );
    await draw();
    listEl.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-del]");
      if (!b || !(await confirmDialog({ title: tr("v17b.fdel_t"), body: tr("v17b.fdel_b"), ok: tr("v17b.fdel_ok"), cancel: tr("v17b.fdel_no") }))) return;
      busy(b, async () => {
        const r = await api.deleteMyFile(b.dataset.del);
        toast(r.status === "deleted" ? tr("my.deleted") : tr("my.delete_queued"));
        draw();
      });
    });
  },

  async settings(el) {
    // 알림 설정(웹 v16에서 다시 넣음 — 2026-12-08에 잠시 뺐던 것). 값은 서버 /me/notification-settings
    const ROWS = [
      ["browser", tr("w16c.set_browser"), tr("w16c.set_browser_sub")],
      ["alimtalk", tr("w16c.set_alimtalk"), tr("w16c.set_alimtalk_sub")],
      ["marketing", tr("w16c.set_marketing"), tr("w16c.set_marketing_sub")],
      ["night", tr("w16c.set_night"), tr("w16c.set_night_sub")],
    ];
    const PROVIDER = { "kakao": "카카오톡", "naver": "네이버", "google.com": "Google", "apple.com": "Apple" };
    const prov = session.me?.signInProvider;
    const mail = session.me?.email ? session.me.email.replace(/^(.{2})[^@]*/, "$1***") : "";
    // 간편로그인 이름은 아는 것만 적는다(테스트 계정 같은 이메일 로그인은 이메일만)
    const account = [PROVIDER[prov] ? tr("w16c.set_login_with", { provider: PROVIDER[prov] }) : "", mail].filter(Boolean).join(" · ");
    el.innerHTML = String(html`<div class="pn"><h3>${tr("w16c.set_noti")}</h3><div id="noti"></div></div>
      <div class="pn"><h3>${tr("my.terms_info")}</h3><div class="lst"><a href="/terms"><div class="gr"><b class="n">${tr("my.terms")}</b></div><span class="chev"></span></a><a href="/privacy"><div class="gr"><b class="n">${tr("my.privacy")}</b></div><span class="chev"></span></a><a href="/refund"><div class="gr"><b class="n">${tr("my.refund_policy")}</b></div><span class="chev"></span></a><a href="/copyright"><div class="gr"><b class="n">${tr("my.copyright")}</b></div><span class="chev"></span></a></div></div>
      <div class="pn"><h3>${tr("my.account")}</h3><div class="lst">${account ? html`<div><div class="gr"><b>${tr("w16c.set_login_account")}</b><small>${account}</small></div></div>` : ""}<button type="button" id="out"><div class="gr"><b class="n">${tr("my.logout")}</b></div><span class="chev"></span></button><button type="button" id="leave"><div class="gr"><b class="n" style="color:var(--red)">${tr("my.leave")}</b></div><span class="chev"></span></button></div></div>
      <div class="pn"><h3>${tr("my.invite_title")}</h3><div id="invite"></div></div>`);
    inviteSection(el.querySelector("#invite"));
    const notiEl = el.querySelector("#noti");
    await view(notiEl, () => api.notificationSettings(), ({ settings: v }) =>
      html`<div class="lst"><div><div class="gr"><b>${tr("w16c.set_core")}</b><small>${tr("w16c.set_core_sub")}</small></div><span class="st m">${tr("w16c.set_always")}</span></div>${ROWS.map(([k, n, d]) => html`<label style="cursor:pointer"><div class="gr"><b>${n}</b><small>${d}</small></div><input type="checkbox" class="tgl" data-k="${k}" ${v[k] ? raw("checked") : ""}></label>`)}</div>`,
    );
    notiEl.addEventListener("change", async (e) => {
      const c = e.target.closest("[data-k]");
      if (!c) return;
      c.disabled = true;
      try {
        await api.updateNotificationSettings({ [c.dataset.k]: c.checked });
        toast(tr("w16c.set_changed"));
        // 이 브라우저에서 아직 알림을 허용하지 않았으면 켤 때 한 번 묻는다
        if (c.dataset.k === "browser" && c.checked && pushPermission() === "default") await enablePush({ ask: true }).catch(() => {});
      } catch (err) {
        c.checked = !c.checked;
        toast(err?.message ?? tr("common.failed"));
      } finally {
        c.disabled = false;
      }
    });
    el.querySelector("#out").addEventListener("click", (e) => askLogout(e.currentTarget));
    el.querySelector("#leave").addEventListener("click", async (e) => {
      const v = await confirmDialog({
        title: tr("v17b.leave_t"),
        body: `${tr("v17b.leave_b")}${session.expert ? `<br>${tr("v17b.leave_b_t")}` : ""}`,
        fields: [{ key: "reason", label: tr("my.leave_reason"), type: "textarea" }],
        ok: tr("v17b.leave_ok"),
        cancel: tr("common.cancel"),
        danger: true,
      });
      if (!v) return;
      busy(e.currentTarget, async () => {
        try {
          await api.withdraw(v.reason?.trim() || undefined);
        } catch (err) {
          const code = err?.code;
          if (code === "user.has_open_orders" || code === "user.has_unpaid_settlements") {
            await confirmDialog({ title: tr("my.cant_leave"), body: code === "user.has_unpaid_settlements" ? tr("my.unpaid") : tr("my.in_flight"), ok: tr("common.ok"), cancel: tr("common.close") });
            return;
          }
          throw err;
        }
        markReprompt();
        toast(tr("my.left"));
        await logout();
      });
    });
  },

  async help(el) {
    const logged = !!session.user;
    el.innerHTML = String(html`<div class="pn"><h3>${tr("my.faq")}</h3><div id="faq" class="my17q1"></div></div>
      <div class="pn"><h3>${tr("my.inquiry")}</h3><div id="inq" class="my17q1"></div><p style="margin-top:16px">${logged ? html`<button type="button" class="b" id="ask">${tr("w16c.help_ask")}</button>` : html`<a class="b" href="/login?next=/help">${tr("w16c.help_ask")}</a>`}</p><p class="note" style="margin-top:10px">${tr("w16c.help_ask_note")}</p></div>
      <div class="pn"><h3>${tr("my.report")}</h3><div class="lst"><button type="button" data-rep="teacher"><div class="gr"><b class="n">${tr("w16c.help_rep_teacher")}</b><small>${tr("w16c.help_rep_teacher_sub")}</small></div><span class="chev"></span></button><button type="button" data-rep="content"><div class="gr"><b class="n">${tr("w16c.help_rep_content")}</b><small>${tr("w16c.help_rep_content_sub")}</small></div><span class="chev"></span></button></div></div>`);
    // 신고는 선생님 프로필에서 받는다(누구를 신고하는지 알아야 해서) → 그 방법을 알려 주고 선생님 찾기로
    el.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-rep]");
      if (b && (await confirmDialog({ title: tr(`w16c.help_rep_${b.dataset.rep}`), body: tr("my.report_note"), ok: tr("nav.find_teacher") }))) go("/find");
    });
    view(el.querySelector("#faq"), () => api.faqs(), ({ faqs }) =>
      faqs.length
        ? html`${faqs.map((f) => html`<details class="faqd"><summary>${f.question}</summary><p>${f.answer}</p></details>`)}`
        : state.empty(tr("my.no_faq"), tr("my.no_faq_sub")),
    );
    const inqEl = el.querySelector("#inq");
    const drawInq = () =>
      logged
        ? view(inqEl, () => api.inquiries(), ({ inquiries }) =>
            inquiries.length
              ? html`${inquiries.map((q) => {
                  const [n, c] = INQ_STATUS[q.status] ?? [q.status, "m"];
                  return html`<details class="faqd inq"><summary><span class="gr"><b>${q.title}</b><small class="note">${md(q.createdAt)}</small></span><span class="st ${c}">${n}</span></summary>
                    <p style="margin-top:8px;white-space:pre-line">${q.body}</p>${q.answer ? html`<div class="alert gd" style="margin-top:10px"><b>${tr("my.answer")}</b> <small class="note">${dateText(q.answeredAt, true)}</small><p style="margin-top:6px;white-space:pre-line">${q.answer}</p></div>` : ""}</details>`;
                })}`
              : html`<p class="no">${tr("my.no_inq")}.</p>`,
          )
        : (inqEl.innerHTML = String(html`<p class="no">${tr("my.login_to_ask")}.</p>`));
    drawInq();
    el.querySelector("#ask")?.addEventListener("click", (e) => askInquiry(e.currentTarget, drawInq));
  },
};

/** 악기 고르기 창(내 정보). 장르마다 묶음으로 보여 주고, 고르면 분야 id · 닫으면 null */
function pickInstrument(cats, cur, tops) {
  return new Promise((resolve) => {
    const GENRES = [["classical", tr("genre.classical")], ["popular", tr("genre.popular")], ["gugak", tr("genre.gugak")]];
    let g = cur?.genre ?? "classical";
    const ov = document.createElement("div");
    ov.className = "dialog-ov";
    const groups = () => onb.instGroups?.(cats, g) ?? [["", cats.filter((c) => !c.genre || c.genre === g)]];
    const draw = () =>
      (ov.innerHTML = String(html`<div class="dialog my17pick" role="dialog" aria-modal="true" aria-label="${tr("v17b.inst_field")}"><button type="button" class="xbtn" data-x aria-label="${tr("common.close")}"></button><h3>${tr("v17b.inst_field")}</h3>
        <div class="big">${tops.map((c) => (c.slug === "music" ? html`<button type="button" class="on" aria-pressed="true">${td(c.name)}</button>` : html`<button type="button" disabled>${td(c.name)}<small>${tr("home.coming_soon")}</small></button>`))}</div>
        <div class="seg">${GENRES.map(([k, n]) => html`<button type="button" data-g="${k}" class="${k === g ? "on" : ""}" aria-pressed="${String(k === g)}">${n}</button>`)}</div>
        <div class="igr">${groups().map(([n, items]) => html`<div class="gp"><span>${n}</span><div class="chips">${items.map((c) => html`<button type="button" class="chip${c.id === cur?.id ? " on" : ""}" data-c="${c.id}">${td(c.name)}</button>`)}</div></div>`)}</div></div>`));
    const close = (v) => {
      document.removeEventListener("keydown", onKey);
      ov.remove();
      resolve(v);
    };
    const onKey = (e) => e.key === "Escape" && close(null);
    document.addEventListener("keydown", onKey);
    ov.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (e.target === ov || (b && b.dataset.x !== undefined)) return close(null);
      if (b?.dataset.c) return close(b.dataset.c);
      if (b?.dataset.g) (g = b.dataset.g), draw();
    });
    draw();
    document.body.append(ov);
  });
}

/** 1:1 문의 쓰기: 글 하나만 받고, 목록에 보일 제목은 첫 줄에서 만든다. orderId를 주면 그 주문에 대한 문의 */
export async function askInquiry(btn, after, { orderId, category = "etc", title = "" } = {}) {
  const v = await confirmDialog({
    title: tr("v17b.ask_t"),
    body: tr("w16c.help_ask_note"),
    fields: [{ key: "body", label: "", type: "textarea", placeholder: tr("v17b.ask_ph") }],
    ok: tr("lesson.send"),
    validate: (x) => (x.body ? "" : tr("v17b.ask_ph")),
  });
  if (!v) return;
  await busy(btn, async () => {
    await api.createInquiry({ category, title: (title || v.body.split("\n")[0]).slice(0, 60), body: v.body, ...(orderId ? { orderId } : {}) });
    toast(tr("v17b.ask_done"));
    after?.();
  });
}
