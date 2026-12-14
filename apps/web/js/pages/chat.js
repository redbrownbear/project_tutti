// 채팅(앱 v14 채팅 탭) — 수강생 · 선생님 1:1 대화. 결제한 레슨 · 코멘트가 있으면 대화방이 열린다.
//  - 레슨 요청 카드: 선생님 tr("chat.confirm") · "시간 변경 제안", 수강생 tr("chat.accept_time") · tr("chat.ask_other")
//  - 선생님 tr("chat.bill_add"): 다음 레슨(방식 · 시간, 1회) · 코멘트(곡 · 길이 4/6/8분). 수강생은 채팅에서 바로 결제한다
//  - 새 메시지는 화면을 연 동안 몇 초마다 받아 온다(실시간 연결은 아직 없음)
import { api } from "../api.js";
import { kstText, pickTimeDialog, KST_NOTE, sheet } from "../lesson-ui.js";
import { startPayment } from "../pay-flow.js";
import { go } from "../router.js";
import { session, whenReady } from "../session.js";
import { t as tr } from "../shared/i18n.js";
import { busy, dateText, html, state, toast, view, won } from "../shared/ui.js";

const CHIP = { awaiting_accept: [tr("chat.awaiting_accept"), "y"], change_proposed: [tr("chat.change_proposed"), "k"], confirmed: [tr("step.confirmed"), "g"], bill_open: [tr("chat.bill"), "r"] };
const POLL_MS = 5000;

export async function chatListPage(el, ctx) {
  await whenReady();
  // 주문 화면의 "채팅 열기"(?with=상대) → 대화방을 열고 바로 들어간다
  if (ctx.query.with) {
    try {
      const { threadId } = await api.openChat(ctx.query.with);
      return void go(`/chat/${threadId}`, { replace: true });
    } catch (err) {
      toast(err?.message ?? tr("chat.open_failed"));
    }
  }
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("nav.chat")}</h1><p>${tr("chat.intro")}</p></div><div id="th"></div></div>`);
  await view(el.querySelector("#th"), () => api.chatThreads(), ({ threads }) =>
    threads.length
      ? html`<div class="lst">${threads.map((t) => {
          const chip = CHIP[t.chip];
          const last = t.lastMessage ? (t.lastMessage.kind === "text" ? t.lastMessage.body : t.lastMessage.kind === "bill" ? tr("chat.last_bill") : t.lastMessage.kind === "order" ? tr("chat.new_order") : (t.lastMessage.body ?? "")) : "";
          return html`<a href="/chat/${t.id}"><span class="st ${chip ? chip[1] : "m"}">${chip ? chip[0] : t.role === "expert" ? tr("common.student") : tr("common.teacher")}</span>
            <div class="gr"><b>${t.other.displayName ?? tr("home.no_name")}${t.unread ? html` <i class="tag">${t.unread}</i>` : ""}</b><small>${last}</small></div>
            <small class="note">${dateText(t.lastMessageAt, true)}</small><span class="chev"></span></a>`;
        })}</div>`
      : state.empty(tr("chat.empty"), tr("chat.empty_sub"), html`<a class="b" href="/">${tr("nav.find_teacher")}</a>`),
  );
}

export async function chatPage(el, { params }) {
  await whenReady();
  const me = session.me?.id;
  let thread = null;
  let messages = [];
  let timer = null;
  el.innerHTML = String(html`<div class="wrap chatw"><div class="pgh"><a class="back" href="/chat">${tr("nav.chat")}</a><h1 id="ttl">${tr("chat.conversation")}</h1><p id="sub" class="note"></p></div>
    <div id="msgs" class="chat-msgs"></div>
    <form id="send" class="chat-send"><button type="button" class="b" id="plus" hidden title="${tr("chat.bill")}">${tr("chat.bill_add")}</button><input class="inp" name="body" maxlength="2000" placeholder="${tr("chat.ph")}" autocomplete="off"><button class="b dk">${tr("lesson.send")}</button></form></div>`);
  const msgsEl = el.querySelector("#msgs");

  const load = async () => {
    const r = await api.chatMessages(params.id);
    thread = r.thread;
    messages = r.messages;
  };
  const ok = await view(msgsEl, load, () => draw());
  if (!ok && !thread) return;
  el.querySelector("#ttl").textContent = thread?.other?.displayName ?? tr("chat.conversation");
  el.querySelector("#sub").textContent = thread?.role === "expert" ? tr("chat.with_student") : tr("chat.with_teacher");
  if (thread?.role === "expert") el.querySelector("#plus").hidden = false;
  api.readChat(params.id).catch(() => {});
  scrollDown();

  function scrollDown() {
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  function draw() {
    if (!messages.length) return state.empty(tr("chat.first_msg"));
    return html`${messages.map((m) => bubble(m))}`;
  }
  function bubble(m) {
    const mine = m.senderId && m.senderId === me;
    if (m.kind === "system") return html`<p class="chat-sys">${m.body} <small>${kstText(m.createdAt)}</small></p>`;
    if (m.kind === "order" && m.order) return html`<div class="chat-card">${orderCard(m.order)}</div>`;
    if (m.kind === "bill" && m.bill) return html`<div class="chat-card ${mine ? "me" : ""}">${billCard(m.bill)}</div>`;
    return html`<div class="chat-b ${mine ? "me" : ""}"><p>${m.body}</p><small>${kstText(m.createdAt)}</small></div>`;
  }
  function orderCard(o) {
    const l = o.lesson;
    const role = thread.role;
    if (!l) {
      return html`<b>${tr("chat.crit_order")}</b><p>${o.title ?? ""} · ${won(o.amountKrw)}</p><a class="b sm" href="/orders/${o.id}">${tr("chat.view_order")}</a>`;
    }
    const pending = o.status === "scheduled" && !l.confirmedAt;
    const ch = l.openChange;
    const head = o.status === "scheduled" ? (pending ? (ch ? tr("chat.change_proposed") : tr("chat.awaiting_accept")) : tr("step.confirmed")) : o.status === "refunded" || o.status === "cancelled" ? tr("chat.cancelled_refunded") : o.status === "completed" ? tr("status.lesson_done") : tr("status.pending_payment.buyer");
    let acts = "";
    if (pending && role === "expert" && !ch) {
      acts = html`<button type="button" class="b sm dk" data-confirm="${o.id}">${tr("chat.confirm")}</button><button type="button" class="b sm" data-propose="${o.id}">${tr("chat.change_proposed_btn")}</button>`;
    } else if (pending && role === "buyer" && ch?.requestedBy === "expert") {
      acts = html`<button type="button" class="b sm dk" data-accept="${o.id}">${tr("chat.accept_time")}</button><button type="button" class="b sm" data-ask="${o.id}">${tr("chat.ask_other")}</button>`;
    } else if (pending && role === "expert" && ch?.requestedBy === "buyer") {
      acts = html`<button type="button" class="b sm dk" data-accept="${o.id}">${tr("chat.accept")}</button>`;
    }
    return html`<b>${tr("chat.lesson_mode", { mode: l.mode === "offline" ? tr("method.offline") : tr("method.online") })} · <span class="st ${pending ? "y" : "g"}">${head}</span></b>
      <p>${o.title ?? ""} · ${won(o.amountKrw)}</p>
      <p>${ch?.proposedStartsAt ? html`<s>${kstText(l.startsAt)}</s> → <b>${kstText(ch.proposedStartsAt)}</b>` : kstText(l.startsAt)} · ${tr("unit.minutes", { n: l.durationMin })}</p>
      ${pending && l.respondBy ? html`<p class="note">${tr("chat.respond_by", { at: kstText(l.respondBy) })}</p>` : ""}
      ${ch?.message ? html`<p class="quote">${ch.message}</p>` : ""}
      <p class="row" style="gap:6px;margin-top:8px">${acts}<a class="b sm" href="/orders/${o.id}">${tr("chat.details")}</a></p>`;
  }
  function billCard(b) {
    const role = thread.role;
    const what =
      b.kind === "lesson"
        ? html`${tr("chat.next_lesson")} · ${b.mode === "offline" ? tr("method.offline") : tr("method.online")} · ${kstText(b.startsAt)}`
        : html`${tr("chat.comment")} · ${b.piece ? `${b.piece} · ` : ""}${tr("unit.minutes", { n: b.minutes })}`;
    let acts = "";
    if (b.status === "open" && role === "buyer") acts = html`<button type="button" class="b sm dk" data-pay="${b.id}">${tr("chat.pay_amount", { amount: won(b.amountKrw) })}</button>`;
    if (b.status === "open" && role === "expert") acts = html`<button type="button" class="b sm" data-cancel-bill="${b.id}">${tr("chat.cancel_bill")}</button>`;
    if (b.status === "paid" && b.orderId) acts = html`<a class="b sm" href="/orders/${b.orderId}">${b.kind === "crit" && role === "buyer" ? tr("chat.upload_media") : tr("chat.view_order2")}</a>`;
    return html`<b>${tr("chat.bill")} <span class="st ${b.status === "paid" ? "g" : b.status === "cancelled" ? "m" : "r"}">${b.status === "paid" ? tr("status.paid.buyer") : b.status === "cancelled" ? tr("chat.cancelled") : tr("status.pending_payment.buyer")}</span></b>
      <p>${b.serviceTitle}</p><p>${what}</p><p><b>${won(b.amountKrw)}</b></p>
      ${b.kind === "lesson" && b.status === "open" ? html`<p class="note">${tr("chat.bill_note")}</p>` : ""}
      <p class="row" style="gap:6px;margin-top:8px">${acts}</p>`;
  }

  const refresh = async () => {
    const before = messages.length;
    await load();
    msgsEl.innerHTML = String(draw());
    if (messages.length !== before) {
      scrollDown();
      api.readChat(params.id).catch(() => {});
    }
  };
  timer = setInterval(() => {
    if (!document.body.contains(msgsEl)) return void clearInterval(timer);
    if (!document.hidden) refresh().catch(() => {});
  }, POLL_MS);

  el.querySelector("#send").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = e.currentTarget.elements.body;
    const body = input.value.trim();
    if (!body) return;
    busy(e.currentTarget.querySelector("button.dk"), async () => {
      await api.sendChat(params.id, body);
      input.value = "";
      await refresh();
    });
  });
  el.querySelector("#plus").addEventListener("click", () => billDialog());

  msgsEl.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.confirm) {
      return busy(b, async () => {
        await api.confirmLesson(d.confirm);
        toast(tr("chat.confirmed_toast"));
        await refresh();
      });
    }
    if (d.propose || d.ask) {
      const id = d.propose ?? d.ask;
      const o = messages.find((m) => m.order?.id === id)?.order;
      const v = await pickTimeDialog({
        title: d.propose ? tr("chat.propose_other") : tr("chat.ask_other"),
        body: d.propose ? tr("chat.propose_body") : tr("chat.ask_body"),
        expertId: thread.role === "expert" ? me : thread.other.id,
        optional: !!d.ask,
        ok: tr("lesson.send"),
      });
      if (!v) return;
      return busy(b, async () => {
        await api.lessonChangeRequest(id, { ...(v.startsAt ? { startsAt: v.startsAt } : {}), ...(v.message ? { message: v.message } : {}) });
        await refresh();
      });
    }
    if (d.accept) {
      return busy(b, async () => {
        await api.respondLessonChange(d.accept, { accept: true });
        toast(tr("chat.time_confirmed"));
        await refresh();
      });
    }
    if (d.pay) {
      return busy(b, async () => {
        const { order } = await api.orderFromBill(d.pay);
        await startPayment(order.id);
      });
    }
    if (d.cancelBill) {
      return busy(b, async () => {
        await api.cancelBill(d.cancelBill);
        await refresh();
      });
    }
  });

  async function billDialog() {
    const { services } = await api.myServices();
    const lessons = services.filter((s) => s.kind === "lesson" && s.status === "active");
    const crits = services.filter((s) => s.kind === "crit" && s.status === "active");
    const sh = sheet(
      tr("chat.send_bill"),
      html`<div class="gseg" role="tablist"><button type="button" data-k="lesson" class="on">${tr("chat.next_lesson")}</button><button type="button" data-k="crit">${tr("chat.comment")}</button></div>
      <div data-lesson>
        ${lessons.length ? html`<label class="lab">${tr("chat.lesson_product")}<select class="inp" name="ls">${lessons.map((s) => html`<option value="${s.id}">${s.title}</option>`)}</select></label>
        <label class="lab">${tr("chat.mode")}<select class="inp" name="mode"></select></label>
        <label class="lab">${tr("chat.time")}<input class="inp" type="datetime-local" step="3600" name="at"></label><p class="note">${KST_NOTE} ${tr("chat.bundle_soon")}</p>` : html`<p class="sub">${tr("chat.no_lessons")}</p>`}
      </div>
      <div data-crit hidden>
        ${crits.length ? html`<label class="lab">${tr("chat.crit_product")}<select class="inp" name="cs">${crits.map((s) => html`<option value="${s.id}">${s.title} · ${won(s.priceKrw)}</option>`)}</select></label>
        <label class="lab">${tr("submit.piece_k")}<input class="inp" name="piece" maxlength="100" placeholder="${tr("chat.piece_ph")}"></label>
        <label class="lab">${tr("chat.length")}<select class="inp" name="min">${[4, 6, 8].map((m) => html`<option value="${m}">${tr("unit.minutes", { n: m })}</option>`)}</select></label>
        <p class="note">${tr("chat.extra_note")}</p>` : html`<p class="sub">${tr("chat.no_crits")}</p>`}
      </div>
      <p class="err" data-err></p><div class="acts"><button type="button" class="b" data-x>${tr("common.close")}</button><button type="button" class="b dk" data-ok>${tr("chat.send_bill")}</button></div>`,
    );
    let kind = "lesson";
    const $ = (q) => sh.el.querySelector(q);
    const drawModes = () => {
      const s = lessons.find((x) => x.id === $("[name=ls]")?.value);
      const sel = $("[name=mode]");
      if (!s || !sel) return;
      sel.innerHTML = String(html`${s.lessonOptions.online ? html`<option value="online">${tr("method.online")} · ${won(s.lessonOptions.online.priceKrw)}</option>` : ""}${s.lessonOptions.offline ? html`<option value="offline">${tr("method.offline")} · ${won(s.lessonOptions.offline.priceKrw)}</option>` : ""}`);
    };
    drawModes();
    $("[name=ls]")?.addEventListener("change", drawModes);
    sh.el.addEventListener("click", async (e) => {
      const k = e.target.closest("[data-k]");
      if (k) {
        kind = k.dataset.k;
        for (const b of sh.el.querySelectorAll("[data-k]")) b.classList.toggle("on", b === k);
        $("[data-lesson]").hidden = kind !== "lesson";
        $("[data-crit]").hidden = kind !== "crit";
        return;
      }
      if (!e.target.closest("[data-ok]")) return;
      const err = $("[data-err]");
      let body;
      if (kind === "lesson") {
        const at = $("[name=at]")?.value;
        if (!lessons.length || !at) return void (err.textContent = tr("chat.pick_lesson"));
        body = { kind, serviceId: $("[name=ls]").value, mode: $("[name=mode]").value, startsAt: new Date(`${at.slice(0, 16)}:00+09:00`).toISOString() };
      } else {
        if (!crits.length) return void (err.textContent = tr("chat.no_crit"));
        body = { kind, serviceId: $("[name=cs]").value, minutes: Number($("[name=min]").value), ...($("[name=piece]").value.trim() ? { piece: $("[name=piece]").value.trim() } : {}) };
      }
      busy(e.target.closest("[data-ok]"), async () => {
        try {
          await api.sendBill(params.id, body);
          sh.close(true);
          await refresh();
        } catch (er) {
          err.textContent = er?.message ?? tr("chat.send_failed");
        }
      });
    });
  }
}
