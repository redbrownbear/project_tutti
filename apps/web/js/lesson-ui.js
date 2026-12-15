// 레슨 화면 조각(web v4 #16 #17 #18 #28): 한국 시간 표시, 달력, 예약 창(방식 · 날짜 · 시간), 시간 고르기, 입장 안내,
// 미리 볼 자료 · 지난 코멘트. 시간은 모두 한국 시간(KST) 기준이다 — 해외에서 열어도 같은 시각으로 보인다.
import { api } from "./api.js";
import { uploadOne } from "./upload.js";
import { busy, dateText, html, raw, toast, won } from "./shared/ui.js";
import { t } from "./shared/i18n.js";

const KST_MS = 9 * 3600_000;
const WD = t("date.weekdays_sun").split(",");
export const KST_NOTE = t("lesson.kst_note");

/** 그 순간의 한국 날짜 · 시각 */
export function kst(iso) {
  const d = new Date(Date.parse(iso) + KST_MS);
  return { date: d.toISOString().slice(0, 10), y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay() };
}
const p2 = (n) => String(n).padStart(2, "0");
/** "12월 20일(토) 19:00" */
export function kstText(iso, withDate = true) {
  if (!iso) return "—";
  const k = kst(iso);
  return `${withDate ? `${t("date.month_day", { m: k.m, d: k.d, mon: t("date.months").split(",")[k.m - 1] })}(${WD[k.wd]}) ` : ""}${k.h}:${p2(k.mi)}`;
}
/** 한국 날짜 + "HH:MM" → ISO */
export const kstIso = (date, hm) => new Date(`${date}T${hm}:00+09:00`).toISOString();
export const todayKst = () => kst(new Date().toISOString()).date;
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monthOf = (date) => date.slice(0, 7);
/** "2026-12" → n달 뒤 "YYYY-MM" */
export const shiftMonth = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`;
};
/** 그 달 마지막 날 "YYYY-MM-DD" */
export const monthEnd = (ym) => addDays(`${shiftMonth(ym, 1)}-01`, -1);

/** 창 하나(닫기 · 바깥 누르면 닫힘). 돌려준 close()로 닫는다 */
export function sheet(title, bodyHtml, { wide = false } = {}) {
  const ov = document.createElement("div");
  ov.className = "dialog-ov";
  ov.innerHTML = String(html`<div class="dialog${wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${title}"><h3>${title}</h3><div data-body>${raw(String(bodyHtml))}</div></div>`);
  let onClose = () => {};
  const close = (v) => {
    ov.remove();
    onClose(v);
  };
  ov.addEventListener("click", (e) => {
    if (e.target === ov || e.target.closest("[data-x]")) close(null);
  });
  document.body.append(ov);
  return { el: ov.querySelector("[data-body]"), close, done: new Promise((r) => (onClose = r)) };
}

/**
 * 월 달력. marks: { "YYYY-MM-DD": ["k" | "m" ...] } 점 색(k 주황 · m 회색), enabled(date): 누를 수 있는 날.
 */
export function monthCalendar(ym, { marks = {}, selected = null, enabled = () => true } = {}) {
  const first = `${ym}-01`;
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(html`<span></span>`);
  for (let d = first; monthOf(d) === ym; d = addDays(d, 1)) {
    const dots = marks[d] ?? [];
    const on = enabled(d);
    cells.push(html`<button type="button" class="cal-d${d === selected ? " on" : ""}${d === todayKst() ? " today" : ""}" data-date="${d}" ${on ? "" : raw("disabled")}>${Number(d.slice(8))}${dots.length ? html`<i>${dots.slice(0, 3).map((c) => html`<b class="${c}"></b>`)}</i>` : ""}</button>`);
  }
  const [y, m] = ym.split("-").map(Number);
  return html`<div class="cal"><div class="cal-h"><button type="button" class="b sm" data-mon="-1" aria-label="${t("lesson.prev_month")}">‹</button><b>${t("date.year_month", { y, m, mon: t("date.months").split(",")[m - 1] })}</b><button type="button" class="b sm" data-mon="1" aria-label="${t("lesson.next_month")}">›</button></div>
    <div class="cal-g">${[...WD].map((w) => html`<span class="cal-w">${w}</span>`)}${cells}</div></div>`;
}

/**
 * 레슨 예약 창(수강생): 방식(가격 있는 것만) → 달력(빈 시간 있는 날에 점) → 시간 버튼 → 남길 말.
 * 무료 취소 기한 안 시간이면 "환불 불가 확인" 체크가 있어야 보낸다. 가능 시간을 정하지 않은 선생님은 희망 시간을 적는다.
 * preferMode: 처음 고를 방식("offline" · "online", 없으면 첫 방식)
 * @returns {Promise<{mode, startsAt, note?, lateAck?} | null>}
 */
export function bookingDialog(expertId, s, preferMode) {
  const opt = s.lessonOptions;
  const modes = [opt.offline ? ["offline", t("onboard.offline"), opt.offline.priceKrw, opt.offline.location] : null, opt.online ? ["online", t("onboard.online"), opt.online.priceKrw, null] : null].filter(Boolean);
  const st = { mode: (modes.find((m) => m[0] === preferMode) ?? modes[0])[0], ym: monthOf(todayKst()), date: null, at: null, data: null, policy: {} };
  const sh = sheet(t("lesson.book_title", { title: s.title }), html`<div data-modes class="chips" style="margin-top:12px"></div><p class="note" data-where style="margin-top:8px"></p>
    <div data-cal style="margin-top:14px"></div><div data-times class="chips" style="margin-top:12px"></div>
    <p class="note" style="margin-top:10px">${KST_NOTE} ${t("lesson.slot_len", { n: opt.durationMin })}</p>
    <div data-late></div>
    <label class="lab">${t("lesson.message_teacher")}<textarea class="inp" data-note placeholder="${t("lesson.message_placeholder")}"></textarea></label>
    <p class="err" data-err></p><p class="note">${t("lesson.pay_after_confirm")}</p>
    <div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b dk" data-ok>${t("lesson.send_request")}</button></div>`, { wide: true });
  const $ = (q) => sh.el.querySelector(q);
  const err = (t) => ($("[data-err]").textContent = t);
  const drawModes = () => {
    $("[data-modes]").innerHTML = String(html`${modes.map(([k, n, price]) => html`<button type="button" class="chip${k === st.mode ? " on" : ""}" data-mode="${k}">${n} · ${won(price)}</button>`)}`);
    const m = modes.find((x) => x[0] === st.mode);
    const open = st.policy.roomOpenBeforeMin;
    $("[data-where]").textContent = st.mode === "offline" ? t("lesson.place", { place: m[3] }) : open ? t("lesson.video_in_app_open", { n: open }) : t("lesson.video_in_app");
  };
  const late = () => st.at && st.policy.freeCancelHours != null && Date.parse(st.at) - Date.now() < st.policy.freeCancelHours * 3600_000;
  const drawLate = () => {
    const h = st.policy.freeCancelHours;
    const days = h != null && h % 24 === 0 ? t("unit.days", { n: h / 24 }) : t("unit.hours", { n: h });
    $("[data-late]").innerHTML = late()
      ? String(html`<div class="alert" style="margin-top:12px"><b>${t("lesson.late_title", { period: days })}</b><p style="margin-top:4px">${t("lesson.no_refund")}</p>
          <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" data-ack> ${t("lesson.ack")}</label></div>`)
      : "";
  };
  const drawTimes = () => {
    const day = st.data?.days?.find((d) => d.date === st.date);
    $("[data-times]").innerHTML = String(
      day ? html`${day.slots.map((x) => html`<button type="button" class="chip${x.startsAt === st.at ? " on" : ""}" data-at="${x.startsAt}">${x.time}</button>`)}` : st.date ? html`<p class="note">${t("lesson.no_slots")}</p>` : "",
    );
    drawLate();
  };
  const drawCal = () => {
    if (st.data && !st.data.configured) {
      $("[data-cal]").innerHTML = String(html`<label class="lab">${t("lesson.want_time")}<input class="inp" type="datetime-local" data-free></label><p class="note">${t("lesson.no_hours")}</p>`);
      $("[data-free]").addEventListener("change", (e) => {
        st.at = e.target.value ? kstIso(e.target.value.slice(0, 10), e.target.value.slice(11, 16)) : null;
        drawLate();
      });
      return;
    }
    const marks = {};
    for (const d of st.data?.days ?? []) if (d.slots.length) marks[d.date] = ["k"];
    $("[data-cal]").innerHTML = String(monthCalendar(st.ym, { marks, selected: st.date, enabled: (d) => !!marks[d] }));
  };
  const load = async () => {
    const today = todayKst();
    const from = st.ym === monthOf(today) ? today : `${st.ym}-01`;
    $("[data-cal]").innerHTML = String(html`<p class="note">${t("lesson.loading_slots")}</p>`);
    try {
      st.data = await api.lessonSlots(expertId, { from, to: monthEnd(st.ym), mode: st.mode, serviceId: s.id });
      st.policy = st.data.policy ?? {};
    } catch (e) {
      st.data = { configured: true, days: [] };
      err(e.message ?? t("lesson.slots_failed"));
    }
    drawModes();
    drawCal();
    drawTimes();
  };
  sh.el.addEventListener("click", (e) => {
    const tg = e.target;
    const mode = tg.closest("[data-mode]");
    if (mode) {
      st.mode = mode.dataset.mode;
      st.date = st.at = null;
      return void load();
    }
    const mon = tg.closest("[data-mon]");
    if (mon) {
      const next = shiftMonth(st.ym, Number(mon.dataset.mon));
      if (next < monthOf(todayKst())) return;
      st.ym = next;
      st.date = st.at = null;
      return void load();
    }
    const d = tg.closest("[data-date]");
    if (d) {
      st.date = d.dataset.date;
      st.at = null;
      drawCal();
      return drawTimes();
    }
    const at = tg.closest("[data-at]");
    if (at) {
      st.at = at.dataset.at;
      return drawTimes();
    }
    if (tg.closest("[data-ok]")) {
      if (!st.at) return err(t("lesson.pick_time"));
      if (!(Date.parse(st.at) > Date.now())) return err(t("lesson.future_time"));
      const isLate = late();
      if (isLate && !$("[data-ack]")?.checked) return err(t("lesson.ack_needed"));
      const note = $("[data-note]").value.trim();
      sh.close({ mode: st.mode, startsAt: st.at, ...(note ? { note } : {}), ...(isLate ? { lateAck: true } : {}) });
    }
  });
  load();
  return sh.done;
}

/**
 * 시간 하나 고르기(한국 시간). expertId를 주면 선생님 빈 시간 달력, 아니면 날짜 · 시각 입력.
 * @returns {Promise<{startsAt: string|null, message: string} | null>}
 */
export function pickTimeDialog({ title, body = "", expertId = null, serviceId = null, optional = false, ok = t("lesson.send"), messageLabel = t("lesson.message_optional") }) {
  const st = { ym: monthOf(todayKst()), date: null, at: null, data: null };
  const sh = sheet(title, html`${body ? html`<p class="sub">${raw(body)}</p>` : ""}<div data-cal style="margin-top:12px"></div><div data-times class="chips" style="margin-top:10px"></div>
    <p class="note" style="margin-top:8px">${KST_NOTE}</p>
    <label class="lab">${messageLabel}<textarea class="inp" data-msg></textarea></label><p class="err" data-err></p>
    <div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b dk" data-ok>${ok}</button></div>`, { wide: true });
  const $ = (q) => sh.el.querySelector(q);
  const free = () => {
    $("[data-cal]").innerHTML = String(html`<label class="lab">${optional ? t("lesson.want_time_optional") : t("lesson.new_time")}<input class="inp" type="datetime-local" step="3600" data-free></label><p class="note">${t("lesson.on_the_hour")}</p>`);
    $("[data-free]").addEventListener("change", (e) => (st.at = e.target.value ? kstIso(e.target.value.slice(0, 10), e.target.value.slice(11, 16)) : null));
  };
  const drawTimes = () => {
    const day = st.data?.days?.find((d) => d.date === st.date);
    $("[data-times]").innerHTML = String(day ? html`${day.slots.map((x) => html`<button type="button" class="chip${x.startsAt === st.at ? " on" : ""}" data-at="${x.startsAt}">${x.time}</button>`)}` : "");
  };
  const drawCal = () => {
    const marks = {};
    for (const d of st.data?.days ?? []) if (d.slots.length) marks[d.date] = ["k"];
    $("[data-cal]").innerHTML = String(monthCalendar(st.ym, { marks, selected: st.date, enabled: (d) => !!marks[d] }));
  };
  const load = async () => {
    if (!expertId) return free();
    const today = todayKst();
    try {
      st.data = await api.lessonSlots(expertId, { from: st.ym === monthOf(today) ? today : `${st.ym}-01`, to: monthEnd(st.ym), ...(serviceId ? { serviceId } : {}) });
    } catch {
      st.data = null;
    }
    if (!st.data?.configured) return free();
    drawCal();
    drawTimes();
  };
  sh.el.addEventListener("click", (e) => {
    const tg = e.target;
    const mon = tg.closest("[data-mon]");
    if (mon) {
      const next = shiftMonth(st.ym, Number(mon.dataset.mon));
      if (next < monthOf(todayKst())) return;
      st.ym = next;
      st.date = st.at = null;
      return void load();
    }
    const d = tg.closest("[data-date]");
    if (d) {
      st.date = d.dataset.date;
      st.at = null;
      drawCal();
      return drawTimes();
    }
    const at = tg.closest("[data-at]");
    if (at) {
      st.at = at.dataset.at;
      return drawTimes();
    }
    if (tg.closest("[data-ok]")) {
      if (!st.at && !optional) return void ($("[data-err]").textContent = t("lesson.pick_time"));
      if (st.at && !(Date.parse(st.at) > Date.now())) return void ($("[data-err]").textContent = t("lesson.future_time"));
      sh.close({ startsAt: st.at, message: $("[data-msg]").value.trim() });
    }
  });
  load();
  return sh.done;
}

/** 수강생 취소 사유(시안) — 기타는 글 필수 */
export const CANCEL_REASONS = [
  ["schedule_changed", t("lesson.r_schedule")],
  ["other_teacher", t("lesson.r_other_teacher")],
  ["other", t("lesson.r_other")],
];

/** @returns {Promise<{reasonCode, reason?} | null>} */
export function cancelReasonDialog(amountText) {
  const sh = sheet(t("lesson.cancel_title"), html`<p class="sub">${t("lesson.cancel_refund", { amount: amountText })}</p>
    <div style="display:grid;gap:8px;margin-top:14px">${CANCEL_REASONS.map(([k, n], i) => html`<label style="display:flex;gap:8px;align-items:center"><input type="radio" name="cr" value="${k}" ${i === 0 ? raw("checked") : ""}> ${n}</label>`)}</div>
    <textarea class="inp" data-other placeholder="${t("lesson.cancel_placeholder")}" style="margin-top:10px;display:none"></textarea><p class="err" data-err></p>
    <div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b rd" data-ok>${t("lesson.cancel_btn")}</button></div>`);
  const $ = (q) => sh.el.querySelector(q);
  sh.el.addEventListener("change", () => ($("[data-other]").style.display = $("input[name=cr]:checked").value === "other" ? "" : "none"));
  sh.el.addEventListener("click", (e) => {
    if (!e.target.closest("[data-ok]")) return;
    const reasonCode = $("input[name=cr]:checked").value;
    const reason = $("[data-other]").value.trim();
    if (reasonCode === "other" && !reason) return void ($("[data-err]").textContent = t("lesson.cancel_reason_needed"));
    sh.close({ reasonCode, ...(reasonCode === "other" ? { reason } : {}) });
  });
  return sh.done;
}

/** 녹화 안내(2026-12-10 회의): 서버에는 녹화를 저장하지 않고, 필요한 사람이 각자 기기로 녹화한다 */
export const RECORDING_NOTE = t("lesson.recording");

/** 화상 레슨 입장 전 안내(시안 체크리스트). 들어가기를 누르면 true */
export function entryDialog(openBeforeMin) {
  const sh = sheet(t("lesson.before_enter"), html`<p class="sub">${t("lesson.room_rules", { n: openBeforeMin ?? 5 })}</p>
    <ul class="chk" style="margin:14px 0 0 18px;line-height:1.9;font-size:14px">
      <li>${t("lesson.check_cam")}</li>
      <li>${t("lesson.landscape")}</li>
      <li>${t("lesson.earphones")}</li>
      <li>${t("lesson.materials_open")}</li>
    </ul>
    <p class="alert gd" style="margin-top:12px">${RECORDING_NOTE}</p>
    <p class="note" style="margin-top:12px">${t("lesson.reconnect")}</p>
    <div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b dk" data-ok>${t("lesson.enter")}</button></div>`);
  sh.el.addEventListener("click", (e) => e.target.closest("[data-ok]") && sh.close(true));
  return sh.done;
}

const MAT_KIND = { score: t("teacher.sheet"), video: t("media.video"), memo: t("lesson.memo"), youtube: t("lesson.youtube") };

/** 미리 볼 자료 목록(+ 레슨 전이면 올리기). box에 그린다 */
export async function renderMaterials(box, o, { editable = true } = {}) {
  const draw = async () => {
    let materials = [];
    try {
      materials = (await api.lessonMaterials(o.id)).materials;
    } catch (e) {
      box.innerHTML = String(html`<p class="sub">${e.message ?? t("lesson.mat_failed")}</p>`);
      return;
    }
    const open = editable && ["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status) && Date.parse(o.lesson.startsAt) > Date.now();
    box.innerHTML = String(html`${materials.length
      ? html`<div class="lst">${materials.map((m) => html`<div class="up" style="display:flex;gap:10px;align-items:center"><span class="st m">${MAT_KIND[m.kind]}</span><div class="gr" style="flex:1">${m.title ? html`<b>${m.title}</b>` : m.kind === "memo" ? "" : html`<b>${MAT_KIND[m.kind]}</b>`}<small>${m.byRole === "expert" ? t("common.teacher") : t("common.student")} · ${dateText(m.createdAt, true)}</small>${m.kind === "memo" && m.memo ? html`<p style="white-space:pre-line;font-size:13.5px;margin-top:4px">${m.memo}</p>` : ""}</div>
          ${m.mediaFileId ? html`<button type="button" class="b sm" data-open="${m.mediaFileId}">${t("lesson.view")}</button>` : ""}${m.youtubeUrl ? html`<a class="b sm" href="${m.youtubeUrl}" target="_blank" rel="noopener">${t("lesson.open")}</a>` : ""}
          ${open && m.mine ? html`<button type="button" class="b sm" data-del="${m.id}">${t("lesson.delete")}</button>` : ""}</div>`)}</div>`
      : html`<p class="sub">${t("lesson.no_materials")}</p>`}
      ${open ? html`<p class="chips" style="margin-top:12px"><button type="button" class="chip" data-add="score">${t("lesson.add_score")}</button><button type="button" class="chip" data-add="video">${t("lesson.add_video")}</button><button type="button" class="chip" data-add="memo">${t("lesson.add_memo")}</button><button type="button" class="chip" data-add="youtube">${t("lesson.add_youtube")}</button></p>
        <p class="note">${t("lesson.mat_note")}</p>` : ""}`);
  };
  box.onclick = async (e) => {
    const tg = e.target;
    const op = tg.closest("[data-open]");
    if (op) return busy(op, async () => window.open((await api.mediaAccess(op.dataset.open)).url, "_blank", "noopener"));
    const del = tg.closest("[data-del]");
    if (del) return busy(del, async () => (await api.deleteLessonMaterial(o.id, del.dataset.del), toast(t("lesson.deleted")), draw()));
    const add = tg.closest("[data-add]");
    if (!add) return;
    const kind = add.dataset.add;
    const fileKind = kind === "score" || kind === "video";
    const sh = sheet(t("lesson.upload_kind", { kind: MAT_KIND[kind] }), html`
      ${fileKind ? html`<label class="lab">${t("lesson.file")}<input class="inp" type="file" data-f accept="${kind === "score" ? "image/*,application/pdf" : "video/*,audio/*"}"></label>` : ""}
      ${kind === "youtube" ? html`<label class="lab">${t("credentials.070")}<input class="inp" data-yt placeholder="https://youtu.be/..."></label>` : ""}
      ${kind === "memo" ? html`<label class="lab">${t("lesson.memo")}<textarea class="inp" data-memo placeholder="${t("lesson.memo_placeholder")}"></textarea></label>` : html`<label class="lab">${t("lesson.name_optional")}<input class="inp" data-title placeholder="${t("lesson.name_example")}"></label>`}
      <p class="err" data-err></p><div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b dk" data-ok>${t("lesson.upload")}</button></div>`);
    sh.el.addEventListener("click", async (ev) => {
      const okBtn = ev.target.closest("[data-ok]");
      if (!okBtn) return;
      const q = (s) => sh.el.querySelector(s);
      await busy(okBtn, async () => {
        try {
          const body = { kind };
          const title = q("[data-title]")?.value.trim();
          if (title) body.title = title;
          if (fileKind) {
            const f = q("[data-f]").files?.[0];
            if (!f) throw new Error(t("lesson.pick_file"));
            body.fileId = await uploadOne(f, undefined, undefined, "lesson_material");
          }
          if (kind === "youtube") body.youtubeUrl = q("[data-yt]").value.trim();
          if (kind === "memo") body.memo = q("[data-memo]").value.trim();
          await api.addLessonMaterial(o.id, body);
          sh.close(true);
          toast(t("lesson.uploaded"));
          draw();
        } catch (err) {
          q("[data-err]").textContent = err.message ?? t("lesson.upload_failed");
        }
      });
    });
  };
  await draw();
}

/** 레슨 화면에서 여는 자료 · 지난 코멘트(새 창으로 열어 레슨 방은 그대로) */
export function lessonRefsDialog(o) {
  const sh = sheet(t("lesson.materials_title"), html`<h4 style="margin-top:12px">${t("lesson.preview_mat")}</h4><div data-m><p class="note">${t("common.loading_dots")}</p></div>
    <h4 style="margin-top:18px">${o.myRole === "expert" ? t("lesson.sent_to_student") : t("lesson.got_from_teacher")}</h4><div data-p><p class="note">${t("common.loading_dots")}</p></div>
    <div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button></div>`, { wide: true });
  renderMaterials(sh.el.querySelector("[data-m]"), o, { editable: false });
  api.lessonPastFeedback(o.id).then(
    ({ items }) =>
      (sh.el.querySelector("[data-p]").innerHTML = String(
        items.length
          ? html`<div class="lst">${items.map((i) => html`<a href="${i.submissionId ? `/submissions/${i.submissionId}` : `/orders/${i.orderId}`}" target="_blank" rel="noopener"><div class="gr"><b>${i.title ?? t("method.comment")}</b><small>${t("lesson.arrived_on", { date: dateText(i.deliveredAt) })}</small></div><span class="chev"></span></a>`)}</div>`
          : html`<p class="sub">${t("lesson.no_feedback")}</p>`,
      )),
    (e) => (sh.el.querySelector("[data-p]").textContent = e.message ?? t("common.load_failed_short")),
  );
  return sh.done;
}

