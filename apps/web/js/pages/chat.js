// 채팅(앱 v14 채팅 탭) — 수강생 · 선생님 1:1 대화. 결제한 레슨 · 코멘트가 있으면 대화방이 열린다.
//  - 레슨 요청 카드: 선생님 "확정하기" · "시간 변경 제안", 수강생 "이 시간으로 확정" · "다른 시간 요청"
//  - 선생님 "+ 결제 요청": 다음 레슨(방식 · 시간, 1회) · 코멘트(곡 · 길이 4/6/8분). 수강생은 채팅에서 바로 결제한다
//  - 새 메시지는 화면을 연 동안 몇 초마다 받아 온다(실시간 연결은 아직 없음)
import { api } from "../api.js";
import { kstText, pickTimeDialog, KST_NOTE, sheet } from "../lesson-ui.js";
import { startPayment } from "../pay-flow.js";
import { go } from "../router.js";
import { session, whenReady } from "../session.js";
import { busy, dateText, html, state, toast, view, won } from "../shared/ui.js";

const CHIP = { awaiting_accept: ["수락 대기", "y"], change_proposed: ["시간 변경 제안", "k"], confirmed: ["확정", "g"], bill_open: ["결제 요청", "r"] };
const POLL_MS = 5000;

export async function chatListPage(el, ctx) {
  await whenReady();
  // 주문 화면의 "채팅 열기"(?with=상대) → 대화방을 열고 바로 들어간다
  if (ctx.query.with) {
    try {
      const { threadId } = await api.openChat(ctx.query.with);
      return void go(`/chat/${threadId}`, { replace: true });
    } catch (err) {
      toast(err?.message ?? "대화방을 열 수 없어요");
    }
  }
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>채팅</h1><p>결제한 레슨 · 코멘트가 있는 선생님(수강생)과 대화할 수 있어요.</p></div><div id="th"></div></div>`);
  await view(el.querySelector("#th"), () => api.chatThreads(), ({ threads }) =>
    threads.length
      ? html`<div class="lst">${threads.map((t) => {
          const chip = CHIP[t.chip];
          const last = t.lastMessage ? (t.lastMessage.kind === "text" ? t.lastMessage.body : t.lastMessage.kind === "bill" ? "결제 요청" : t.lastMessage.kind === "order" ? "새 신청" : (t.lastMessage.body ?? "")) : "";
          return html`<a href="/chat/${t.id}"><span class="st ${chip ? chip[1] : "m"}">${chip ? chip[0] : t.role === "expert" ? "수강생" : "선생님"}</span>
            <div class="gr"><b>${t.other.displayName ?? "이름 없음"}${t.unread ? html` <i class="tag">${t.unread}</i>` : ""}</b><small>${last}</small></div>
            <small class="note">${dateText(t.lastMessageAt, true)}</small><span class="chev"></span></a>`;
        })}</div>`
      : state.empty("아직 대화가 없어요", "레슨이나 코멘트를 결제하면 선생님과의 대화방이 열려요.", html`<a class="b" href="/">선생님 찾기</a>`),
  );
}

export async function chatPage(el, { params }) {
  await whenReady();
  const me = session.me?.id;
  let thread = null;
  let messages = [];
  let timer = null;
  el.innerHTML = String(html`<div class="wrap chatw"><div class="pgh"><a class="back" href="/chat">채팅</a><h1 id="ttl">대화</h1><p id="sub" class="note"></p></div>
    <div id="msgs" class="chat-msgs"></div>
    <form id="send" class="chat-send"><button type="button" class="b" id="plus" hidden title="결제 요청">+ 결제 요청</button><input class="inp" name="body" maxlength="2000" placeholder="메시지 보내기" autocomplete="off"><button class="b dk">보내기</button></form></div>`);
  const msgsEl = el.querySelector("#msgs");

  const load = async () => {
    const r = await api.chatMessages(params.id);
    thread = r.thread;
    messages = r.messages;
  };
  const ok = await view(msgsEl, load, () => draw());
  if (!ok && !thread) return;
  el.querySelector("#ttl").textContent = thread?.other?.displayName ?? "대화";
  el.querySelector("#sub").textContent = thread?.role === "expert" ? "수강생과의 대화" : "선생님과의 대화";
  if (thread?.role === "expert") el.querySelector("#plus").hidden = false;
  api.readChat(params.id).catch(() => {});
  scrollDown();

  function scrollDown() {
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  function draw() {
    if (!messages.length) return state.empty("첫 메시지를 보내 보세요");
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
      return html`<b>코멘트 신청</b><p>${o.title ?? ""} · ${won(o.amountKrw)}</p><a class="b sm" href="/orders/${o.id}">신청 보기</a>`;
    }
    const pending = o.status === "scheduled" && !l.confirmedAt;
    const ch = l.openChange;
    const head = o.status === "scheduled" ? (pending ? (ch ? "시간 변경 제안" : "수락 대기") : "확정") : o.status === "refunded" || o.status === "cancelled" ? "취소 · 환불" : o.status === "completed" ? "레슨 완료" : "결제 대기";
    let acts = "";
    if (pending && role === "expert" && !ch) {
      acts = html`<button type="button" class="b sm dk" data-confirm="${o.id}">확정하기</button><button type="button" class="b sm" data-propose="${o.id}">시간 변경 제안</button>`;
    } else if (pending && role === "buyer" && ch?.requestedBy === "expert") {
      acts = html`<button type="button" class="b sm dk" data-accept="${o.id}">이 시간으로 확정</button><button type="button" class="b sm" data-ask="${o.id}">다른 시간 요청</button>`;
    } else if (pending && role === "expert" && ch?.requestedBy === "buyer") {
      acts = html`<button type="button" class="b sm dk" data-accept="${o.id}">받아들이기</button>`;
    }
    return html`<b>레슨 ${l.mode === "offline" ? "대면" : "온라인"} · <span class="st ${pending ? "y" : "g"}">${head}</span></b>
      <p>${o.title ?? ""} · ${won(o.amountKrw)}</p>
      <p>${ch?.proposedStartsAt ? html`<s>${kstText(l.startsAt)}</s> → <b>${kstText(ch.proposedStartsAt)}</b>` : kstText(l.startsAt)} · ${l.durationMin}분</p>
      ${pending && l.respondBy ? html`<p class="note">${kstText(l.respondBy)}까지 선생님이 답하지 않으면 전액 환불돼요.</p>` : ""}
      ${ch?.message ? html`<p class="quote">${ch.message}</p>` : ""}
      <p class="row" style="gap:6px;margin-top:8px">${acts}<a class="b sm" href="/orders/${o.id}">자세히</a></p>`;
  }
  function billCard(b) {
    const role = thread.role;
    const what =
      b.kind === "lesson"
        ? html`다음 레슨 · ${b.mode === "offline" ? "대면" : "온라인"} · ${kstText(b.startsAt)}`
        : html`코멘트 · ${b.piece ? `${b.piece} · ` : ""}${b.minutes}분`;
    let acts = "";
    if (b.status === "open" && role === "buyer") acts = html`<button type="button" class="b sm dk" data-pay="${b.id}">${won(b.amountKrw)} 결제하기</button>`;
    if (b.status === "open" && role === "expert") acts = html`<button type="button" class="b sm" data-cancel-bill="${b.id}">요청 취소</button>`;
    if (b.status === "paid" && b.orderId) acts = html`<a class="b sm" href="/orders/${b.orderId}">${b.kind === "crit" && role === "buyer" ? "영상 · 악보 올리기" : "주문 보기"}</a>`;
    return html`<b>결제 요청 <span class="st ${b.status === "paid" ? "g" : b.status === "cancelled" ? "m" : "r"}">${b.status === "paid" ? "결제 완료" : b.status === "cancelled" ? "취소됨" : "결제 대기"}</span></b>
      <p>${b.serviceTitle}</p><p>${what}</p><p><b>${won(b.amountKrw)}</b></p>
      ${b.kind === "lesson" && b.status === "open" ? html`<p class="note">선생님이 정한 시간이라 결제하면 바로 확정돼요.</p>` : ""}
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
        toast("레슨을 확정했어요");
        await refresh();
      });
    }
    if (d.propose || d.ask) {
      const id = d.propose ?? d.ask;
      const o = messages.find((m) => m.order?.id === id)?.order;
      const v = await pickTimeDialog({
        title: d.propose ? "다른 시간 제안" : "다른 시간 요청",
        body: d.propose ? "가능 시간 중에서 골라 주세요. 수강생이 받으면 그 시간으로 확정돼요." : "원하는 시간을 고르면 선생님께 부탁이 가요.",
        expertId: thread.role === "expert" ? me : thread.other.id,
        optional: !!d.ask,
        ok: "보내기",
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
        toast("시간이 확정됐어요");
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
      "결제 요청 보내기",
      html`<div class="gseg" role="tablist"><button type="button" data-k="lesson" class="on">다음 레슨</button><button type="button" data-k="crit">코멘트</button></div>
      <div data-lesson>
        ${lessons.length ? html`<label class="lab">레슨 상품<select class="inp" name="ls">${lessons.map((s) => html`<option value="${s.id}">${s.title}</option>`)}</select></label>
        <label class="lab">방식<select class="inp" name="mode"></select></label>
        <label class="lab">시간<input class="inp" type="datetime-local" step="3600" name="at"></label><p class="note">${KST_NOTE} 4회 묶음 결제는 준비 중이에요.</p>` : html`<p class="sub">판매 중인 레슨 상품이 없어요.</p>`}
      </div>
      <div data-crit hidden>
        ${crits.length ? html`<label class="lab">코멘트 상품<select class="inp" name="cs">${crits.map((s) => html`<option value="${s.id}">${s.title} · ${won(s.priceKrw)}</option>`)}</select></label>
        <label class="lab">곡<input class="inp" name="piece" maxlength="100" placeholder="예) 쇼팽 발라드 1번"></label>
        <label class="lab">영상 길이<select class="inp" name="min"><option value="4">4분</option><option value="6">6분</option><option value="8">8분</option></select></label>
        <p class="note">기본 길이를 넘는 분은 상품의 1분당 금액이 더해져요. 금액은 서버가 계산해요.</p>` : html`<p class="sub">판매 중인 코멘트 상품이 없어요.</p>`}
      </div>
      <p class="err" data-err></p><div class="acts"><button type="button" class="b" data-x>닫기</button><button type="button" class="b dk" data-ok>결제 요청 보내기</button></div>`,
    );
    let kind = "lesson";
    const $ = (q) => sh.el.querySelector(q);
    const drawModes = () => {
      const s = lessons.find((x) => x.id === $("[name=ls]")?.value);
      const sel = $("[name=mode]");
      if (!s || !sel) return;
      sel.innerHTML = String(html`${s.lessonOptions.online ? html`<option value="online">온라인 · ${won(s.lessonOptions.online.priceKrw)}</option>` : ""}${s.lessonOptions.offline ? html`<option value="offline">대면 · ${won(s.lessonOptions.offline.priceKrw)}</option>` : ""}`);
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
        if (!lessons.length || !at) return void (err.textContent = "레슨 상품과 시간을 골라 주세요.");
        body = { kind, serviceId: $("[name=ls]").value, mode: $("[name=mode]").value, startsAt: new Date(`${at.slice(0, 16)}:00+09:00`).toISOString() };
      } else {
        if (!crits.length) return void (err.textContent = "코멘트 상품이 없어요.");
        body = { kind, serviceId: $("[name=cs]").value, minutes: Number($("[name=min]").value), ...($("[name=piece]").value.trim() ? { piece: $("[name=piece]").value.trim() } : {}) };
      }
      busy(e.target.closest("[data-ok]"), async () => {
        try {
          await api.sendBill(params.id, body);
          sh.close(true);
          await refresh();
        } catch (er) {
          err.textContent = er?.message ?? "보내지 못했어요.";
        }
      });
    });
  }
}
