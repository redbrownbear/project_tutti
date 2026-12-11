// 선생님 레슨 일정(web v4 #16 #28): 레슨 달력 하나(대면 · 온라인 예약 + 내 레슨), 하루 옮기기 · 취소, 주간 가능 시간 · 쉬는 날 · 레슨 기간.
// 시간은 모두 한국 시간(KST) 기준.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, state, toast, view } from "../shared/ui.js";
import { KST_NOTE, kst, kstIso, kstText, monthCalendar, pickTimeDialog, todayKst } from "../lesson-ui.js";

const WD = "일월화수목금토";
const HOURS = Array.from({ length: 16 }, (_, i) => i + 7); // 7시 ~ 22시 칸
const STATUS = { awaiting_confirmation: "예약 요청", pending_payment: "결제 대기", scheduled: "확정", completed: "완료" };
const p2 = (n) => String(n).padStart(2, "0");
const shiftMonth = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`;
};
const monthEnd = (ym) => new Date(Date.parse(`${shiftMonth(ym, 1)}-01T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export async function proLessonsPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Lessons</div><h1>레슨 일정</h1>
    <p>대면 · 온라인 레슨은 이 달력 하나를 같이 써요. 한 시간에 하나가 잡히면 다른 쪽 예약은 자동으로 막혀요. 밖에서 하는 레슨도 넣어 두면 그 시간은 LessonLink 예약에서 막혀요.</p>
    <p style="margin-top:12px"><a class="b sm" href="/lessons?as=expert">받은 레슨 요청 목록</a></p></div>
    <div class="cols" style="padding-bottom:80px"><div><div class="pn"><h3>레슨 달력</h3><div id="cal"></div>
      <p class="note" style="margin-top:8px"><b style="color:var(--au)">●</b> LessonLink 예약 · <b style="color:var(--mute)">●</b> 내 레슨 · 선생님만 봐요 · ${KST_NOTE}</p>
      <p class="note">확정된 레슨의 시간 변경은 수강생이 받아들여야 바뀌어요. 선생님 사정 취소는 늘 전액 환불돼요.</p></div>
      <div class="pn"><h3 id="dayT">날짜를 눌러 보세요</h3><div id="day"></div></div></div>
    <aside><div class="pn"><h3>레슨 가능 시간</h3><div id="av"></div></div></aside></div></div>`);
  const st = { ym: todayKst().slice(0, 7), date: todayKst(), data: null };
  const calEl = el.querySelector("#cal");
  const dayEl = el.querySelector("#day");

  const drawDay = () => {
    const d = st.date;
    el.querySelector("#dayT").textContent = `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
    const lessons = (st.data?.lessons ?? []).filter((l) => kst(l.startsAt).date === d);
    const blocks = (st.data?.blocks ?? []).filter((b) => kst(b.startsAt).date === d);
    const active = lessons.filter((l) => l.status !== "completed");
    const future = d >= todayKst();
    dayEl.innerHTML = String(html`${lessons.length || blocks.length
      ? html`<div class="lst">${lessons.map((l) => html`<div class="up" style="display:flex;gap:10px;align-items:center"><span class="st ${l.status === "scheduled" ? "k" : "y"}">${STATUS[l.status] ?? l.status}</span>
          <div class="gr" style="flex:1"><b>${kstText(l.startsAt, false)} · ${l.buyerName ?? "수강생"}</b><small>${l.mode === "online" ? "온라인" : "대면"} · ${l.durationMin}분 · ${l.title ?? ""}${l.openChangeRequest ? " · 시간 변경 답 기다림" : ""}</small></div>
          <a class="b sm" href="/orders/${l.orderId}">상세</a>${future && l.status !== "completed" ? html` <button type="button" class="b sm" data-one="${l.orderId}">이 학생만 시간 변경</button>` : ""}</div>`)}
        ${blocks.map((b) => html`<div class="up" style="display:flex;gap:10px;align-items:center"><span class="st m">내 레슨</span><div class="gr" style="flex:1"><b>${kstText(b.startsAt, false)} ~ ${kstText(b.endsAt, false)}</b><small>${b.label ?? "선생님만 봐요"}</small></div><button type="button" class="b sm" data-unblock="${b.id}">지우기</button></div>`)}</div>`
      : state.empty("이날은 잡힌 레슨이 없어요")}
      ${future ? html`<p style="margin-top:14px;display:flex;flex-wrap:wrap;gap:8px">
        ${active.length ? html`<button type="button" class="b sm" data-move>이 날 레슨 모두 옮기기</button><button type="button" class="b sm rd" data-cancelday>이 날 레슨 모두 취소</button>` : ""}
        <button type="button" class="b sm dk" data-block>＋ 내 레슨 넣기</button></p>` : ""}`);
  };
  const drawCal = () =>
    view(calEl, () => api.lessonCalendar(`${st.ym}-01`, monthEnd(st.ym)), (data) => {
      st.data = data;
      const marks = {};
      const mark = (iso, c) => {
        const d = kst(iso).date;
        marks[d] ??= [];
        if (!marks[d].includes(c)) marks[d].push(c);
      };
      for (const l of data.lessons) mark(l.startsAt, "k");
      for (const b of data.blocks) mark(b.startsAt, "m");
      setTimeout(drawDay);
      return monthCalendar(st.ym, { marks, selected: st.date });
    });
  calEl.addEventListener("click", (e) => {
    const mon = e.target.closest("[data-mon]");
    if (mon) {
      st.ym = shiftMonth(st.ym, Number(mon.dataset.mon));
      st.date = `${st.ym}-01`;
      return void drawCal();
    }
    const d = e.target.closest("[data-date]");
    if (d) {
      st.date = d.dataset.date;
      calEl.querySelectorAll(".cal-d").forEach((x) => x.classList.toggle("on", x.dataset.date === st.date));
      drawDay();
    }
  });
  dayEl.addEventListener("click", async (e) => {
    const t = e.target;
    const one = t.closest("[data-one]");
    if (one) {
      const v = await pickTimeDialog({ title: "이 학생만 시간 변경", body: "수강생이 받아들이면 시간이 바뀌어요. 거절하면 원래 시간 그대로예요.", ok: "제안 보내기" });
      if (!v) return;
      return busy(one, async () => {
        await api.lessonChangeRequest(one.dataset.one, { startsAt: v.startsAt, ...(v.message ? { message: v.message } : {}) });
        toast("수강생에게 새 시간을 제안했어요");
        drawCal();
      });
    }
    const unb = t.closest("[data-unblock]");
    if (unb && !(await confirmDialog({ title: "내 레슨을 지울까요?", body: "그 시간이 다시 예약 가능한 시간으로 열려요.", ok: "지우기", danger: true }))) return;
    if (unb) return busy(unb, async () => (await api.deleteBusyBlock(unb.dataset.unblock), toast("내 레슨을 지웠어요"), drawCal()));
    const active = (st.data?.lessons ?? []).filter((l) => kst(l.startsAt).date === st.date && l.status !== "completed");
    if (t.closest("[data-move]")) {
      const v = await confirmDialog({
        title: "이 날 레슨 모두 옮기기",
        body: `학생 ${active.length}명에게 같은 시간으로 옮기자고 제안해요. 새 날짜에 겹치는 레슨이 있으면 보내지 않아요.<br>답 기한 안에 답이 없으면 그 학생은 취소 · 전액 환불돼요.`,
        fields: [
          { key: "to", label: "옮길 날짜", type: "date", required: true },
          { key: "msg", label: "학생들에게 전할 말(선택)", type: "textarea" },
        ],
        ok: "제안 보내기",
      });
      if (!v) return;
      return busy(null, async () => {
        const r = await api.moveLessonDay(st.date, v.to, v.msg || undefined);
        toast(`학생 ${r.proposed}명에게 새 시간을 제안했어요`);
        drawCal();
      });
    }
    if (t.closest("[data-cancelday]")) {
      const v = await confirmDialog({
        title: "이 날 레슨 모두 취소",
        body: `학생 ${active.length}명 모두 전액 환불돼요. 학생들에게 알림이 가요.`,
        fields: [{ key: "reason", label: "학생들에게 전할 이유", type: "textarea", required: true }],
        ok: "모두 취소",
        danger: true,
      });
      if (!v) return;
      return busy(null, async () => {
        const r = await api.cancelLessonDay(st.date, v.reason.trim());
        toast(`레슨 ${r.cancelled}개를 취소했어요`);
        drawCal();
      });
    }
    if (t.closest("[data-block]")) {
      const v = await confirmDialog({
        title: "내 레슨 넣기",
        body: `${esc(st.date)} · 한국 시간. 이 시간은 LessonLink 예약에서 막혀요. 선생님만 봐요.`,
        fields: [
          { key: "from", label: "시작", type: "time", required: true, value: "10:00" },
          { key: "to", label: "끝", type: "time", required: true, value: "11:00" },
          { key: "label", label: "메모(선택)", placeholder: "예: 학원 레슨" },
        ],
        ok: "넣기",
      });
      if (!v) return;
      return busy(null, async () => {
        await api.addBusyBlock({ startsAt: kstIso(st.date, v.from), endsAt: kstIso(st.date, v.to), ...(v.label ? { label: v.label } : {}) });
        toast("내 레슨을 넣었어요");
        drawCal();
      });
    }
  });
  drawCal();
  renderAvailability(el.querySelector("#av"));
}

/** 주간 가능 시간 편집: 칸을 누르면 꺼짐 → 매주 → 격주 → 꺼짐. 쉬는 날 · 레슨 기간 */
async function renderAvailability(box) {
  let av;
  const draw = () => {
    const key = (w, h) => av.slots.find((s) => s.weekday === w && s.hour === h);
    box.innerHTML = String(html`<p class="note">칸을 누를 때마다 매주 → 격주 → 꺼짐으로 바뀌어요. 한 칸은 60분이에요. ${KST_NOTE}</p>
      <div class="av-g" style="margin-top:10px"><span></span>${[...WD].map((w) => html`<span>${w}</span>`)}
        ${HOURS.map((h) => html`<span>${h}시</span>${[0, 1, 2, 3, 4, 5, 6].map((w) => {
          const s = key(w, h);
          return html`<button type="button" data-w="${w}" data-h="${h}" class="${s ? (s.cycle === "weekly" ? "w" : "b2") : ""}" aria-label="${WD[w]} ${h}시">${s ? (s.cycle === "weekly" ? "매주" : "격주") : ""}</button>`;
        })}`)}</div>
      <label class="lab">레슨 기간(선택)</label><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><input class="inp" style="flex:1 1 140px;min-width:0" type="date" data-from value="${av.lessonFrom ?? ""}"> ~ <input class="inp" style="flex:1 1 140px;min-width:0" type="date" data-until value="${av.lessonUntil ?? ""}"></div>
      <label class="lab">쉬는 날</label><div style="display:flex;gap:8px"><input class="inp" style="flex:1;min-width:0" type="date" data-off><button type="button" class="b sm" data-addoff>더하기</button></div>
      <p class="chips" style="margin-top:8px">${av.offDays.map((d) => html`<button type="button" class="chip" data-deloff="${d}">${d} ✕</button>`)}</p>
      <p class="note">격주 칸은 ${dateText(av.biweeklyAnchor)}이 있는 주부터 2주마다 열려요.</p>
      <button type="button" class="b dk w" data-save style="margin-top:14px">가능 시간 저장</button>`);
  };
  await view(box, () => api.availability(), (r) => {
    av = r.availability;
    draw();
    return null;
  });
  if (!av) return;
  box.addEventListener("click", (e) => {
    const t = e.target;
    const cell = t.closest("[data-w]");
    const keep = () => ({ lessonFrom: box.querySelector("[data-from]").value || null, lessonUntil: box.querySelector("[data-until]").value || null });
    if (cell) {
      Object.assign(av, keep());
      const w = Number(cell.dataset.w);
      const h = Number(cell.dataset.h);
      const s = av.slots.find((x) => x.weekday === w && x.hour === h);
      if (!s) av.slots.push({ weekday: w, hour: h, cycle: "weekly" });
      else if (s.cycle === "weekly") s.cycle = "biweekly";
      else av.slots = av.slots.filter((x) => x !== s);
      return draw();
    }
    if (t.closest("[data-addoff]")) {
      Object.assign(av, keep());
      const d = box.querySelector("[data-off]").value;
      if (d && !av.offDays.includes(d)) av.offDays = [...av.offDays, d].sort();
      return draw();
    }
    const del = t.closest("[data-deloff]");
    if (del) {
      Object.assign(av, keep());
      av.offDays = av.offDays.filter((d) => d !== del.dataset.deloff);
      return draw();
    }
    const save = t.closest("[data-save]");
    if (save) {
      Object.assign(av, keep());
      busy(save, async () => {
        const r = await api.saveAvailability({ slots: av.slots, offDays: av.offDays, lessonFrom: av.lessonFrom, lessonUntil: av.lessonUntil });
        av = r.availability;
        draw();
        toast("가능 시간을 저장했어요. 이미 잡힌 예약은 그대로예요");
      });
    }
  });
}

