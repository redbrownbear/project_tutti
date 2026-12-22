// 마이 — 마이 홈 · 내 정보 · 결제 내역 · 찜 · 내 파일 · 설정 · 고객센터. 모두 서버(/me/*)에서 받은 값만 그린다.
import { api } from "../api.js";
import { markReprompt } from "../login-flow.js";
import { isTeacher, logout, refreshMe, session, whenReady } from "../session.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, bytesText, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { EXPERT_STATUS, MEDIA_TYPE, ORDER_STATUS, isCritDraft, teacherName } from "../labels.js";
import { onboardingDialog, tutorialDialog } from "../onboarding.js";
import { enablePush, pushPermission } from "../push.js";
import { go } from "../router.js";
import { critState, fileIcon, md } from "./order-buyer.js";
import { bindCards, teacherCard } from "./v6-parts.js";
import { bindNotePdf } from "../note-pdf.js";

const MENU = [
  ["home", "/my", tr("my.menu.home")],
  // 악보마켓(내가 산 악보 화면에서도 이 메뉴가 켜진다)
  ["notes", "/market", tr("w16c.my_menu_market")],
  ["profile", "/my/profile", tr("my.menu.profile")],
  ["payments", "/my/payments", tr("my.menu.payments")],
  ["favorites", "/my/favorites", tr("my.menu.favorites")],
  ["notifications", "/my/notifications", tr("w16c.my_menu_noti")],
  ["files", "/my/files", tr("my.menu.files")],
  ["settings", "/my/settings", tr("my.menu.settings")],
  ["help", "/help", tr("my.menu.help")],
];
const TITLE = Object.fromEntries(Object.entries({ home: "My Page", profile: "Profile", payments: "Payments", favorites: "Favorites", notes: "My Scores", notifications: "Notifications", files: "Files", settings: "Settings", help: "Help" }).map(([k, en]) => [k, [k === "notifications" ? tr("w16c.my_menu_noti") : tr(`my.title.${k}`), en]]));

// 화면에서 고르는 보기(서버는 글자로 저장한다). 목록은 정해지면 바꾼다
// 목표 · 수준 값은 서버에 한국어 그대로 저장한다. 화면 글자만 optName()으로 바꾼다(문구 키 my.goal_<순서>, my.level_<순서>)
const GOALS = ["입시", "콩쿠르", "오디션", "전공 실기", "연주회 준비", "취미"];
const LEVELS = ["입문", "취미", "입시생", "전공생", "전문 연주자"];
const optName = (list, prefix, v) => (list.includes(v) ? tr(`my.${prefix}_${list.indexOf(v) + 1}`) : v);
const INQ_CAT = ["order", "payment", "account", "teacher", "etc"].map((k) => [k, tr(`my.inq_cat.${k}`)]);
const INQ_STATUS = { open: [tr("my.inq_open"), "y"], answered: [tr("my.inq_answered"), "g"], closed: [tr("my.inq_closed"), "m"] };

export function myPage(key) {
  return async (el) => {
    await whenReady();
    const logged = !!session.user;
    const name = session.me?.displayName || session.me?.email || "";
    el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${TITLE[key][0]}</h1></div>
      ${logged
        ? html`<div class="cols l"><aside class="side stick"><div class="me v16"><i>${(name || "?").slice(0, 1)}</i><b>${name ? tr("my.hello_name", { name }) : tr("my.my_account")}</b><small id="meSub">${tr("w16c.my_role")}</small></div>
            <nav>${MENU.map((m) => html`<a href="${m[1]}" class="${m[0] === key ? "on" : ""}">${m[2]}${m[0] === "notifications" ? html`<em id="notiCnt" hidden></em>` : ""}</a>`)}</nav></aside><div id="body"></div></div>`
        : html`<div id="body" style="padding-bottom:80px"></div>`}</div>`);
    // 좁은 화면에서는 메뉴가 가로로 스크롤되니, 고른 메뉴가 보이게 옮겨 둔다
    const nav = el.querySelector(".side nav");
    const on = nav?.querySelector("a.on");
    if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    // 이름 아래 한 줄(학생 · 악기 · 목표)과 새 알림 수는 뒤따라 채운다
    if (logged) {
      Promise.all([api.myProfile(), api.categories()]).then(([{ profile: p }, { categories }]) => {
        const cats = p.student.categoryIds.map((id) => td(categories.find((c) => c.id === id)?.name)).filter(Boolean).slice(0, 2);
        const goals = (p.student.goals ?? []).slice(0, 1).map((g) => optName(GOALS, "goal", g));
        const sub = el.querySelector("#meSub");
        if (sub) sub.textContent = [tr("w16c.my_role"), ...cats, ...goals].join(" · ");
      }).catch(() => {});
      api.notifications({ limit: 1 }).then((r) => {
        const em = el.querySelector("#notiCnt");
        if (em && r.unread) {
          em.textContent = r.unread > 99 ? "99+" : String(r.unread);
          em.hidden = false;
        }
      }).catch(() => {});
    }
    await BODY[key](el.querySelector("#body"));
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
  async home(el) {
    el.innerHTML = String(html`<div class="mystat"><a href="/orders"><small>${tr("w16c.my_stat_orders")}</small><b id="stOrders">–</b></a><a href="/my/favorites"><small>${tr("w16c.my_stat_favs")}</small><b id="stFavs">–</b></a></div>
      <div id="tban"></div>
      <div class="mygo"><a href="/market"><div><b>${tr("w16c.my_menu_market")}</b><small>${tr("w16c.my_go_market_sub")}</small></div><span class="chev"></span></a><a href="/schedules"><div><b>${tr("w16c.my_go_sched")}</b><small>${tr("w16c.my_go_sched_sub")}</small></div><span class="chev"></span></a></div>
      <div class="pn" style="margin-top:18px"><h3>${tr("my.recent")}</h3><div id="recent"></div></div>
      <div class="pn" style="margin-top:18px"><h3>${tr("my.invite_title")}</h3><div id="invite"></div></div>
      <p class="myout"><button type="button" class="lnk m" id="out">${tr("my.logout")}</button><a class="lnk m" href="/my/settings">${tr("w16c.my_leave_short")}</a></p>`);
    inviteSection(el.querySelector("#invite"));
    el.querySelector("#out").addEventListener("click", (e) => busy(e.currentTarget, logout));
    const stat = (id, n, unit) => (el.querySelector(id).innerHTML = String(html`${n}<small>${unit}</small>`));
    api.favoriteIds().then((r) => stat("#stFavs", (r.ids ?? []).length, tr("w16c.my_stat_p"))).catch(() => {});
    const RECENT = (o) => {
      const v = critState(o);
      return v.key === "arrived" ? ORDER_STATUS.feedback_completed[0] : v.key === "revision" ? tr("w16c.my_recent_rev") : v.chip[1];
    };
    view(el.querySelector("#recent"), () => api.orders({ role: "buyer", limit: 50 }), ({ orders: all, nextCursor }) => {
      const orders = all.filter((o) => (o.service?.kind ?? "crit") === "crit" && !isCritDraft(o));
      stat("#stOrders", `${orders.length}${nextCursor ? "+" : ""}`, tr("w16c.my_stat_n"));
      return orders.length
        ? html`<div class="lst">${orders.slice(0, 3).map((o) => html`<a href="/orders/${o.id}"><span class="st ${critState(o).key === "arrived" ? "g" : critState(o).chip[0]}">${RECENT(o)}</span><div class="gr"><b data-ot="${o.id}">${o.service?.title ?? tr("chat.comment")}</b><small>${teacherName(o.service?.expertDisplayName)} · ${tr("my.requested_on", { date: md(o.createdAt) })}</small></div><span class="chev"></span></a>`)}</div>`
        : state.empty(tr("my.no_orders"), "", html`<a class="b" href="/">${tr("nav.find_teacher")}</a>`);
    }).then((r) => {
      // 곡 이름은 제출에 있다 — 보이는 세 건만 뒤따라 채운다
      for (const o of (r?.orders ?? []).filter((x) => (x.service?.kind ?? "crit") === "crit" && !isCritDraft(x)).slice(0, 3)) {
        if (["paid", "waiting_submission"].includes(o.status)) continue;
        api.submissions(o.id).then(({ submissions }) => {
          const pc = submissions?.[submissions.length - 1]?.piece;
          const name = [pc?.composer, pc?.title, pc?.movement].filter(Boolean).join(" ");
          const b = el.querySelector(`[data-ot="${o.id}"]`);
          if (name && b) b.textContent = name;
        }).catch(() => {});
      }
    });
    const ex = session.expert;
    el.querySelector("#tban").innerHTML = String(
      isTeacher()
        ? html`<div class="tban"><div><h3>${tr("my.approved_title")}</h3><p>${tr("my.approved_sub")}</p></div><a class="b" href="/pro">${tr("my.to_pro")}</a></div>`
        : ex
          ? html`<div class="tban"><div><h3>${tr("my.apply_status", { s: EXPERT_STATUS[ex.status]?.[0] ?? ex.status })}</h3><p>${ex.reviewNote ?? tr("my.reviewing")}</p></div><a class="b" href="/join">${tr("my.view_apply")}</a></div>`
          : html`<div class="tban"><div><h3>${tr("my.teach_q")}</h3><p>${tr("w16c.my_teach_sub")}</p></div><a class="b" href="/join">${tr("my.join_teacher")}</a></div>`,
    );
  },

  async profile(el) {
    const data = await view(
      el,
      () => Promise.all([api.myProfile(), api.categories()]),
      ([{ profile: p }, { categories }]) => {
        const cats = new Set(p.student.categoryIds);
        const goals = new Set(p.student.goals);
        const genres = categories.filter((c) => !c.parentId);
        return html`<div class="pn"><p class="note">${tr("w16c.prof_note")}</p>
          <label class="lab">${tr("my.name")}</label><input class="inp" id="nm" maxlength="50" value="${p.displayName ?? ""}">
          <label class="lab">${tr("my.email")} <small class="note">${tr("my.email_note")}</small></label><input class="inp" id="em" type="email" maxlength="254" autocomplete="email" placeholder="example@email.com" value="${p.email ?? ""}"></div>
          <div class="pn"><h3>${tr("my.genres")} <small>${tr("my.up_to_10")}</small></h3>${genres.map((g) => {
            const kids = categories.filter((c) => c.parentId === g.id);
            const list = kids.length ? kids : [g];
            return html`<span class="lab">${td(g.name)}</span><div class="chips" data-group="cat">${list.map((c) => html`<button type="button" class="chip${cats.has(c.id) ? " on" : ""}" data-v="${c.id}">${td(c.name)}</button>`)}</div>`;
          })}</div>
          <div class="pn"><h3>${tr("my.goal")}</h3><div class="chips" data-group="goal">${[...new Set([...GOALS, ...goals])].map((g) => html`<button type="button" class="chip${goals.has(g) ? " on" : ""}" data-v="${g}">${optName(GOALS, "goal", g)}</button>`)}</div>
            <h3 style="margin-top:22px">${tr("my.level")}</h3><div class="chips" data-group="level" data-one>${[...new Set([...LEVELS, ...(p.student.level ? [p.student.level] : [])])].map((l) => html`<button type="button" class="chip${l === p.student.level ? " on" : ""}" data-v="${l}">${optName(LEVELS, "level", l)}</button>`)}</div>
            <p style="margin-top:20px;text-align:right"><button type="button" class="b dk" id="save">${tr("my.save")}</button></p></div>`;
      },
    );
    if (!data) return;
    el.addEventListener("click", (e) => {
      const c = e.target.closest(".chips .chip");
      if (!c) return;
      const g = c.closest(".chips");
      if (g.hasAttribute("data-one")) for (const o of g.querySelectorAll(".chip")) if (o !== c) o.classList.remove("on");
      c.classList.toggle("on");
    });
    el.querySelector("#save").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        const on = (grp) => [...el.querySelectorAll(`[data-group="${grp}"] .chip.on`)].map((b) => b.dataset.v);
        const name = el.querySelector("#nm").value.trim();
        const em = el.querySelector("#em");
        const email = em.value.trim();
        if (email && !em.checkValidity()) throw new Error(tr("my.check_email"));
        await api.updateMe({ ...(name ? { displayName: name } : {}), email: email || null, categoryIds: on("cat"), goals: on("goal"), level: on("level")[0] ?? null });
        await refreshMe();
        toast(tr("my.saved"));
      }),
    );
  },

  async payments(el) {
    el.innerHTML = String(html`<div id="pl"></div><p class="note" style="margin-top:12px">${tr("w16c.pay_note")}</p>`);
    const PAY = { done: [tr("w16c.pay_ok"), "g"], canceled: [tr("w16c.pay_refund"), "m"], partial_canceled: [tr("my.partial_refund"), "y"] };
    await paged(
      el.querySelector("#pl"),
      (cursor) => api.payments({ cursor }),
      "payments",
      (items) =>
        html`<div class="tblw"><table class="tbl mypay"><thead><tr><th>${tr("w16c.pay_h_date")}</th><th>${tr("w16c.pay_h_what")}</th><th>${tr("w16c.pay_h_state")}</th><th class="r">${tr("w16c.pay_h_amount")}</th></tr></thead><tbody>${items.map((p) => {
          const [n, c] = PAY[p.status] ?? [p.status, "m"];
          return html`<tr data-href="/orders/${p.orderId}"><td>${md(p.approvedAt ?? p.createdAt)}</td><td><a href="/orders/${p.orderId}"><b>${p.orderTitle || tr("chat.comment")}</b></a><small>${teacherName(p.expertDisplayName)}</small></td>
            <td><span class="st ${c}">${n}</span></td><td class="r"><b>${won(p.amountKrw)}</b>${p.canceledKrw && p.status !== "canceled" ? html`<small>${tr("my.refund_amount", { amount: won(p.canceledKrw) })}</small>` : ""}</td></tr>`;
        })}</tbody></table></div>`,
      state.empty(tr("my.no_payments")),
    );
  },

  async favorites(el) {
    el.innerHTML = '<div id="fl"></div>';
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.favorites(), ({ experts }) =>
        experts.length
          ? html`<div class="myfav">${experts.map((t) => teacherCard(t, { fav: true }))}</div>`
          : html`<div class="pn">${state.empty(tr("my.no_favs"), tr("my.no_favs_sub"), html`<a class="b" href="/">${tr("nav.find_teacher")}</a>`)}</div>`,
      );
    await draw();
    bindCards(listEl, { go, onFav: async (id) => (await api.setFavorite(id, false).catch((err) => toast(err.message)), toast(tr("my.unfaved")), draw()) });
  },

  async notifications(el) {
    el.innerHTML = String(html`<div class="pn"><div class="notih"><span id="nNew"></span><button type="button" class="lnk m" id="all">${tr("w16c.noti_read_all")}</button></div><div id="nl"></div></div><p class="note" style="margin-top:12px">${tr("w16c.noti_note")}</p>`);
    const listEl = el.querySelector("#nl");
    const KIND = { order: tr("w16c.noti_k_order"), crit: tr("w16c.noti_k_order"), bill: tr("w16c.noti_k_pay"), notice: tr("w16c.noti_k_notice"), note: tr("w16c.noti_k_note"), score: tr("w16c.noti_k_note") };
    const head = (unread) => (el.querySelector("#nNew").textContent = unread ? tr("w16c.noti_new", { n: unread }) : tr("w16c.noti_none_new"));
    const draw = () =>
      paged(
        listEl,
        async (cursor) => {
          const r = await api.notifications({ cursor });
          if (!cursor) head(r.unread ?? 0);
          return r;
        },
        "notifications",
        (items) => html`<div class="lst">${items.map((n) => html`<a href="${(n.link ?? "").replace(/^#/, "") || "/my/notifications"}" data-noti="${n.readAt ? "" : n.id}"><span class="st ${n.readAt ? "" : "kf"}">${KIND[n.kind] ?? tr("w16c.noti_k_etc")}</span><div class="gr"><b>${n.title}</b><small>${[n.body, md(n.createdAt)].filter(Boolean).join(" · ")}</small></div><span class="chev"></span></a>`)}</div>`,
        state.empty(tr("w16c.noti_empty")),
      );
    await draw();
    el.querySelector("#all").addEventListener("click", (e) => busy(e.currentTarget, async () => (await api.readNotifications(), el.querySelector("#notiCnt")?.setAttribute("hidden", ""), draw())));
    // 알림을 누르면 읽음으로 바꾸고 그 화면으로 간다(실패해도 이동은 한다)
    listEl.addEventListener("click", (e) => {
      const a = e.target.closest("[data-noti]");
      if (a?.dataset.noti) api.readNotifications([a.dataset.noti]).catch(() => {});
    });
  },

  // 산 코멘트 노트(주문 목록에서는 빠져 있어 여기서 모아 본다)
  async notes(el) {
    el.innerHTML = '<div class="pn"><div id="nl"></div></div>';
    const box = el.querySelector("#nl");
    const draw = () =>
      view(box, () => api.purchasedNotes(), ({ notes }) =>
        notes.length
          ? html`<div class="lst mkown">${notes.map((n) => html`<div><a class="gr" href="/notes/${n.id}"><b>${n.title}</b><small>${[teacherName(n.expertDisplayName), tr("viewer.page_n", { n: n.pageCount }), n.purchase?.paidAt ? tr("mk.bought_date", { date: dateText(n.purchase.paidAt) }) : "", n.purchase ? won(n.purchase.amountKrw) : "", n.purchase ? tr(n.purchase.downloadedAt ? "mk.dl_done" : "mk.dl_not_yet") : ""].filter(Boolean).join(" · ")}</small></a><a class="b sm" href="/notes/${n.id}">${tr("mk.view")}</a><button type="button" class="b sm dk" data-pdf="${n.id}">${tr("mk.dl")}</button></div>`)}</div><p class="note" style="margin-top:12px">${tr("mk.mine_note")}</p>`
          : state.empty(tr("my.no_notes"), tr("my.no_notes_sub"), html`<a class="b" href="/market">${tr("my.market")}</a>`),
      );
    bindNotePdf(box, draw);
    await draw();
  },


  async files(el) {
    el.innerHTML = String(html`<div class="pn"><p class="note" style="margin-bottom:8px">${tr("w16c.files_note")}</p><div id="fl"></div><p class="note" style="margin-top:14px">${tr("w16c.files_foot")}</p></div>`);
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.myFiles(), ({ files }) =>
        files.length
          ? html`<div class="lst myfiles">${files.map((f) => html`<div>${fileIcon(f.fileType !== "video" && f.fileType !== "audio")}<div class="gr"><b>${f.order ? f.order.title || tr("chat.comment") : tr("my.file_no_order")}</b><small>${[MEDIA_TYPE[f.fileType] ?? f.fileType, bytesText(f.fileSize), tr("my.uploaded_on", { date: dateText(f.uploadedAt) }), f.expiresAt ? tr("my.expires_on", { date: dateText(f.expiresAt) }) : "", f.deletable ? "" : tr("w16c.files_in_use_sub")].filter(Boolean).join(" · ")}</small></div>
              ${f.deletable ? html`<button type="button" class="b sm rd" data-del="${f.id}">${tr("my.delete")}</button>` : html`<span class="st r">${tr("w16c.files_in_use")}</span>`}</div>`)}</div>`
          : state.empty(tr("my.no_files")),
      );
    await draw();
    listEl.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-del]");
      if (!b || !(await confirmDialog({ title: tr("my.delete_file"), body: tr("my.delete_file_body"), ok: tr("my.delete"), danger: true }))) return;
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
    const account = [prov ? tr("w16c.set_login_with", { provider: PROVIDER[prov] ?? prov }) : "", mail].filter(Boolean).join(" · ");
    el.innerHTML = String(html`<div class="pn"><h3>${tr("w16c.set_noti")}</h3><div class="lst"><div><div class="gr"><b>${tr("w16c.set_core")}</b><small>${tr("w16c.set_core_sub")}</small></div><span class="st">${tr("w16c.set_always")}</span></div></div><div id="noti"></div></div>
      <div class="pn"><h3>${tr("my.terms_info")}</h3><div class="lst"><a href="/terms"><div class="gr">${tr("my.terms")}</div><span class="chev"></span></a><a href="/privacy"><div class="gr">${tr("my.privacy")}</div><span class="chev"></span></a><a href="/refund"><div class="gr">${tr("my.refund_policy")}</div><span class="chev"></span></a></div></div>
      <div class="pn"><h3>${tr("my.account")}</h3><div class="lst">${account ? html`<div><div class="gr"><b>${tr("w16c.set_login_account")}</b><small>${account}</small></div></div>` : ""}<button type="button" id="out"><div class="gr">${tr("my.logout")}</div><span class="chev"></span></button><button type="button" id="leave"><div class="gr" style="color:var(--red)">${tr("my.leave")}</div><span class="chev"></span></button></div></div>`);
    const notiEl = el.querySelector("#noti");
    view(notiEl, () => api.notificationSettings(), ({ settings: v }) =>
      html`<div class="lst">${ROWS.map(([k, n, d]) => html`<label style="cursor:pointer"><div class="gr"><b>${n}</b><small>${d}</small></div><input type="checkbox" class="tgl" data-k="${k}" ${v[k] ? raw("checked") : ""}></label>`)}</div>`,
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
    el.querySelector("#out").addEventListener("click", (e) => busy(e.currentTarget, logout));
    el.querySelector("#leave").addEventListener("click", async (e) => {
      const v = await confirmDialog({
        title: tr("my.leave"),
        body: tr("my.leave_body"),
        fields: [{ key: "reason", label: tr("my.leave_reason"), type: "textarea" }],
        ok: tr("my.leave_ok"),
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
    el.innerHTML = String(html`<div class="pn"><h3>${tr("my.faq")}</h3><div id="faq"></div></div>
      <div class="pn"><h3>${tr("my.inquiry")}</h3><div id="inq"></div>${logged ? html`<p style="margin-top:14px"><button type="button" class="b" id="ask">${tr("w16c.help_ask")}</button></p><p class="note" style="margin-top:8px">${tr("w16c.help_ask_note")}</p>` : ""}</div>
      <div class="pn"><h3>${tr("my.report")}</h3><div class="lst"><a href="/find"><div class="gr"><b>${tr("w16c.help_rep_teacher")}</b><small>${tr("w16c.help_rep_teacher_sub")}</small></div><span class="chev"></span></a><a href="/find"><div class="gr"><b>${tr("w16c.help_rep_content")}</b><small>${tr("w16c.help_rep_content_sub")}</small></div><span class="chev"></span></a></div><p class="note" style="margin-top:10px">${tr("my.report_note")}</p></div>
      <div class="pn"><h3>${tr("my.guide")}</h3><p class="note">${tr("my.guide_note")}</p><div class="acts"><button type="button" class="b" id="tour">${tr("my.tour")}</button>${logged && !isTeacher() ? html`<button type="button" class="b" id="reonb">${tr("my.reonb")}</button>` : ""}</div></div>`);
    el.querySelector("#tour").onclick = () => tutorialDialog(isTeacher() ? "teacher" : "student");
    const reonb = el.querySelector("#reonb");
    if (reonb) reonb.onclick = async () => {
      const me = (await api.myProfile().catch(() => null))?.profile;
      if (await onboardingDialog(me)) toast(tr("my.reonb_saved"));
    };
    view(el.querySelector("#faq"), () => api.faqs(), ({ faqs }) =>
      faqs.length
        ? html`${faqs.map((f) => html`<details class="faqd"><summary>${f.question}</summary><p style="margin-top:8px;white-space:pre-line;color:var(--sub)">${f.answer}</p></details>`)}`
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
              : state.empty(tr("my.no_inq")),
          )
        : (inqEl.innerHTML = String(state.empty(tr("my.login_to_ask"), "", html`<a class="b" href="/login?next=/help">${tr("header.login")}</a>`)));
    drawInq();
    el.querySelector("#ask")?.addEventListener("click", (e) => askInquiry(e.currentTarget, drawInq));
  },
};

/** 1:1 문의 쓰기. orderId를 주면 그 주문에 대한 문의 */
export async function askInquiry(btn, after, { orderId, category = "etc", title = "" } = {}) {
  const v = await confirmDialog({
    title: tr("my.inquiry"),
    body: tr("my.inq_body"),
    fields: [
      { key: "category", label: tr("my.inq_kind"), type: "select", options: INQ_CAT, value: category },
      { key: "title", label: tr("my.inq_title"), required: true, value: title },
      { key: "body", label: tr("my.inq_content"), type: "textarea", required: true },
    ],
    ok: tr("lesson.send"),
  });
  if (!v) return;
  await busy(btn, async () => {
    await api.createInquiry({ category: v.category, title: v.title.trim(), body: v.body.trim(), ...(orderId ? { orderId } : {}) });
    toast(tr("my.inq_sent"));
    after?.();
  });
}
