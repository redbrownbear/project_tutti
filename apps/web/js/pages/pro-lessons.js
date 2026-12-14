// 선생님 레슨 일정(web v4 #16 #28): 레슨 달력 하나(대면 · 온라인 예약 + 내 레슨), 하루 옮기기 · 취소, 주간 가능 시간 · 쉬는 날 · 레슨 기간.
// 시간은 모두 한국 시간(KST) 기준.
import { api } from "../api.js";
import { t as tr } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, esc, html, state, toast, view } from "../shared/ui.js";
import { KST_NOTE, kst, kstIso, kstText, monthCalendar, monthEnd, pickTimeDialog, shiftMonth, todayKst } from "../lesson-ui.js";

const WD = tr("date.weekdays_sun").split(",");
const HOURS = Array.from({ length: 16 }, (_, i) => i + 7); // 7시 ~ 22시 칸
const STATUS = { awaiting_confirmation: tr("pro_lessons.002"), pending_payment: tr("pro_lessons.003"), scheduled: tr("pro_lessons.004"), completed: tr("pro_lessons.005") };

export async function proLessonsPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Lessons</div><h1>${tr("pro_lessons.006")}</h1>
    <p>${tr("pro_lessons.007")}</p>
    <p style="margin-top:12px"><a class="b sm" href="/lessons?as=expert">${tr("pro_lessons.008")}</a></p></div>
    <div class="cols" style="padding-bottom:80px"><div><div class="pn"><h3>${tr("pro_lessons.009")}</h3><div id="cal"></div>
      <p class="note" style="margin-top:8px"><b style="color:var(--au)">●</b> ${tr("pro_lessons.010")} <b style="color:var(--mute)">●</b> ${tr("pro_lessons.011", { KST_NOTE: KST_NOTE })}</p>
      <p class="note">${tr("pro_lessons.012")}</p></div>
      <div class="pn"><h3 id="dayT">${tr("pro_lessons.013")}</h3><div id="day"></div></div></div>
    <aside><div class="pn"><h3>${tr("pro_lessons.014")}</h3><div id="av"></div></div></aside></div></div>`);
  const st = { ym: todayKst().slice(0, 7), date: todayKst(), data: null };
  const calEl = el.querySelector("#cal");
  const dayEl = el.querySelector("#day");

  const drawDay = () => {
    const d = st.date;
    el.querySelector("#dayT").textContent = `${tr("date.month_day", { m: Number(d.slice(5, 7)), d: Number(d.slice(8)), mon: tr("date.months").split(",")[Number(d.slice(5, 7)) - 1] })}(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
    const lessons = (st.data?.lessons ?? []).filter((l) => kst(l.startsAt).date === d);
    const blocks = (st.data?.blocks ?? []).filter((b) => kst(b.startsAt).date === d);
    const active = lessons.filter((l) => l.status !== "completed");
    const future = d >= todayKst();
    dayEl.innerHTML = String(html`${lessons.length || blocks.length
      ? html`<div class="lst">${lessons.map((l) => html`<div class="up" style="display:flex;gap:10px;align-items:center"><span class="st ${l.status === "scheduled" ? "k" : "y"}">${STATUS[l.status] ?? l.status}</span>
          <div class="gr" style="flex:1"><b>${kstText(l.startsAt, false)} · ${l.buyerName ?? tr("pro_lessons.016")}</b><small>${tr("pro_lessons.021", { mode: l.mode === "online" ? tr("pro_lessons.017") : tr("pro_lessons.018"), durationMin: l.durationMin, title: l.title ?? "", openChangeRequest: l.openChangeRequest ? tr("pro_lessons.019") : "" })}</small></div>
          <a class="b sm" href="/orders/${l.orderId}">${tr("pro_lessons.022")}</a>${future && l.status !== "completed" ? html` <button type="button" class="b sm" data-one="${l.orderId}">${tr("pro_lessons.020")}</button>` : ""}</div>`)}
        ${blocks.map((b) => html`<div class="up" style="display:flex;gap:10px;align-items:center"><span class="st m">${tr("pro_lessons.024")}</span><div class="gr" style="flex:1"><b>${kstText(b.startsAt, false)} ~ ${kstText(b.endsAt, false)}</b><small>${b.label ?? tr("pro_lessons.023")}</small></div><button type="button" class="b sm" data-unblock="${b.id}">${tr("pro_lessons.025")}</button></div>`)}</div>`
      : state.empty(tr("pro_lessons.026"))}
      ${future ? html`<p style="margin-top:14px;display:flex;flex-wrap:wrap;gap:8px">
        ${active.length ? html`<button type="button" class="b sm" data-move>${tr("pro_lessons.027")}</button><button type="button" class="b sm rd" data-cancelday>${tr("pro_lessons.028")}</button>` : ""}
        <button type="button" class="b sm dk" data-block>${tr("pro_lessons.029")}</button></p>` : ""}`);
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
      const v = await pickTimeDialog({ title: tr("pro_lessons.020"), body: tr("pro_lessons.030"), ok: tr("pro_lessons.031") });
      if (!v) return;
      return busy(one, async () => {
        await api.lessonChangeRequest(one.dataset.one, { startsAt: v.startsAt, ...(v.message ? { message: v.message } : {}) });
        toast(tr("pro_lessons.032"));
        drawCal();
      });
    }
    const unb = t.closest("[data-unblock]");
    if (unb && !(await confirmDialog({ title: tr("pro_lessons.033"), body: tr("pro_lessons.034"), ok: tr("pro_lessons.025"), danger: true }))) return;
    if (unb) return busy(unb, async () => (await api.deleteBusyBlock(unb.dataset.unblock), toast(tr("pro_lessons.035")), drawCal()));
    const active = (st.data?.lessons ?? []).filter((l) => kst(l.startsAt).date === st.date && l.status !== "completed");
    if (t.closest("[data-move]")) {
      const v = await confirmDialog({
        title: tr("pro_lessons.027"),
        body: `${tr("pro_lessons.036", { active: active.length })}<br>${tr("pro_lessons.037")}`,
        fields: [
          { key: "to", label: tr("pro_lessons.038"), type: "date", required: true },
          { key: "msg", label: tr("pro_lessons.039"), type: "textarea" },
        ],
        ok: tr("pro_lessons.031"),
      });
      if (!v) return;
      return busy(null, async () => {
        const r = await api.moveLessonDay(st.date, v.to, v.msg || undefined);
        toast(tr("pro_lessons.040", { proposed: r.proposed }));
        drawCal();
      });
    }
    if (t.closest("[data-cancelday]")) {
      const v = await confirmDialog({
        title: tr("pro_lessons.028"),
        body: tr("pro_lessons.041", { active: active.length }),
        fields: [{ key: "reason", label: tr("pro_lessons.042"), type: "textarea", required: true }],
        ok: tr("pro_lessons.043"),
        danger: true,
      });
      if (!v) return;
      return busy(null, async () => {
        const r = await api.cancelLessonDay(st.date, v.reason.trim());
        toast(tr("pro_lessons.044", { cancelled: r.cancelled }));
        drawCal();
      });
    }
    if (t.closest("[data-block]")) {
      const v = await confirmDialog({
        title: tr("pro_lessons.045"),
        body: tr("pro_lessons.046", { date: esc(st.date) }),
        fields: [
          { key: "from", label: tr("pro_lessons.047"), type: "time", required: true, value: "10:00" },
          { key: "to", label: tr("pro_lessons.048"), type: "time", required: true, value: "11:00" },
          { key: "label", label: tr("pro_lessons.049"), placeholder: tr("pro_lessons.050") },
        ],
        ok: tr("pro_lessons.051"),
      });
      if (!v) return;
      return busy(null, async () => {
        await api.addBusyBlock({ startsAt: kstIso(st.date, v.from), endsAt: kstIso(st.date, v.to), ...(v.label ? { label: v.label } : {}) });
        toast(tr("pro_lessons.052"));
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
    box.innerHTML = String(html`<p class="note">${tr("pro_lessons.057", { KST_NOTE: KST_NOTE })}</p>
      <div class="av-g" style="margin-top:10px"><span></span>${[...WD].map((w) => html`<span>${w}</span>`)}
        ${HOURS.map((h) => html`<span>${tr("pro_lessons.056", { h: h })}</span>${[0, 1, 2, 3, 4, 5, 6].map((w) => {
          const s = key(w, h);
          return html`<button type="button" data-w="${w}" data-h="${h}" class="${s ? (s.cycle === "weekly" ? "w" : "b2") : ""}" aria-label="${tr("pro_lessons.055", { w: WD[w], h: h })}">${s ? (s.cycle === "weekly" ? tr("pro_lessons.053") : tr("pro_lessons.054")) : ""}</button>`;
        })}`)}</div>
      <label class="lab">${tr("pro_lessons.058")}</label><div class="drange"><input class="inp" type="date" data-from value="${av.lessonFrom ?? ""}"><span>${tr("pro_lessons.059")}</span><input class="inp" type="date" data-until value="${av.lessonUntil ?? ""}"><span>${tr("pro_lessons.060")}</span></div>
      <label class="lab">${tr("pro_lessons.061")}</label><div style="display:flex;gap:8px"><input class="inp" style="flex:1;min-width:0" type="date" data-off><button type="button" class="b sm" data-addoff>${tr("pro_lessons.062")}</button></div>
      <p class="chips" style="margin-top:8px">${av.offDays.map((d) => html`<button type="button" class="chip" data-deloff="${d}">${d} ✕</button>`)}</p>
      <p class="note">${tr("pro_lessons.063", { biweeklyAnchor: dateText(av.biweeklyAnchor) })}</p>
      <button type="button" class="b dk w" data-save style="margin-top:14px">${tr("pro_lessons.064")}</button>`);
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
        toast(tr("pro_lessons.065"));
      });
    }
  });
}

