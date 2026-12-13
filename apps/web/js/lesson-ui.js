// 레슨 화면 조각(web v4 #16 #17 #18 #28): 한국 시간 표시, 달력, 예약 창(방식 · 날짜 · 시간), 시간 고르기, 입장 안내,
// 미리 볼 자료 · 지난 코멘트. 시간은 모두 한국 시간(KST) 기준이다 — 해외에서 열어도 같은 시각으로 보인다.
import { api } from "./api.js";
import { uploadOne } from "./upload.js";
import { busy, dateText, html, raw, toast, won } from "./shared/ui.js";

const KST_MS = 9 * 3600_000;
const WD = "일월화수목금토";
export const KST_NOTE = "모든 시간은 한국 시간(KST) 기준이에요.";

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
  return `${withDate ? `${k.m}월 ${k.d}일(${WD[k.wd]}) ` : ""}${k.h}:${p2(k.mi)}`;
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
  return html`<div class="cal"><div class="cal-h"><button type="button" class="b sm" data-mon="-1" aria-label="이전 달">‹</button><b>${y}년 ${m}월</b><button type="button" class="b sm" data-mon="1" aria-label="다음 달">›</button></div>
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
  const modes = [opt.offline ? ["offline", "대면 레슨", opt.offline.priceKrw, opt.offline.location] : null, opt.online ? ["online", "온라인 레슨", opt.online.priceKrw, null] : null].filter(Boolean);
  const st = { mode: (modes.find((m) => m[0] === preferMode) ?? modes[0])[0], ym: monthOf(todayKst()), date: null, at: null, data: null, policy: {} };
  const sh = sheet(`${s.title} 예약`, html`<div data-modes class="chips" style="margin-top:12px"></div><p class="note" data-where style="margin-top:8px"></p>
    <div data-cal style="margin-top:14px"></div><div data-times class="chips" style="margin-top:12px"></div>
    <p class="note" style="margin-top:10px">${KST_NOTE} 한 칸은 ${opt.durationMin}분이에요.</p>
    <div data-late></div>
    <label class="lab">선생님께 남길 말(선택)<textarea class="inp" data-note placeholder="배우고 싶은 곡 · 지금 수준을 적어 주세요"></textarea></label>
    <p class="err" data-err></p><p class="note">선생님이 확정하면 결제할 수 있어요.</p>
    <div class="acts"><button type="button" class="b" data-x>닫기</button><button type="button" class="b dk" data-ok>예약 요청 보내기</button></div>`, { wide: true });
  const $ = (q) => sh.el.querySelector(q);
  const err = (t) => ($("[data-err]").textContent = t);
  const drawModes = () => {
    $("[data-modes]").innerHTML = String(html`${modes.map(([k, n, price]) => html`<button type="button" class="chip${k === st.mode ? " on" : ""}" data-mode="${k}">${n} · ${won(price)}</button>`)}`);
    const m = modes.find((x) => x[0] === st.mode);
    const open = st.policy.roomOpenBeforeMin;
    $("[data-where]").textContent = st.mode === "offline" ? `장소: ${m[3]}` : `앱 · 웹 안에서 화상으로 해요${open ? ` (입장은 ${open}분 전부터)` : ""}.`;
  };
  const late = () => st.at && st.policy.freeCancelHours != null && Date.parse(st.at) - Date.now() < st.policy.freeCancelHours * 3600_000;
  const drawLate = () => {
    const h = st.policy.freeCancelHours;
    const days = h != null && h % 24 === 0 ? `${h / 24}일` : `${h}시간`;
    $("[data-late]").innerHTML = late()
      ? String(html`<div class="alert" style="margin-top:12px"><b>레슨까지 ${days}이 안 남았어요</b><p style="margin-top:4px">예약이 확정되면 취소 · 환불이 안 돼요.</p>
          <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" data-ack> 취소 · 환불이 안 되는 것을 확인했어요</label></div>`)
      : "";
  };
  const drawTimes = () => {
    const day = st.data?.days?.find((d) => d.date === st.date);
    $("[data-times]").innerHTML = String(
      day ? html`${day.slots.map((x) => html`<button type="button" class="chip${x.startsAt === st.at ? " on" : ""}" data-at="${x.startsAt}">${x.time}</button>`)}` : st.date ? html`<p class="note">이날은 빈 시간이 없어요.</p>` : "",
    );
    drawLate();
  };
  const drawCal = () => {
    if (st.data && !st.data.configured) {
      $("[data-cal]").innerHTML = String(html`<label class="lab">희망 날짜 · 시간(한국 시간)<input class="inp" type="datetime-local" data-free></label><p class="note">선생님이 아직 가능 시간을 정하지 않았어요. 희망 시간을 보내면 선생님이 확정하거나 다른 시간을 알려 줘요.</p>`);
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
    $("[data-cal]").innerHTML = String(html`<p class="note">빈 시간을 불러오는 중이에요…</p>`);
    try {
      st.data = await api.lessonSlots(expertId, { from, to: monthEnd(st.ym), mode: st.mode, serviceId: s.id });
      st.policy = st.data.policy ?? {};
    } catch (e) {
      st.data = { configured: true, days: [] };
      err(e.message ?? "빈 시간을 불러오지 못했어요.");
    }
    drawModes();
    drawCal();
    drawTimes();
  };
  sh.el.addEventListener("click", (e) => {
    const t = e.target;
    const mode = t.closest("[data-mode]");
    if (mode) {
      st.mode = mode.dataset.mode;
      st.date = st.at = null;
      return void load();
    }
    const mon = t.closest("[data-mon]");
    if (mon) {
      const next = shiftMonth(st.ym, Number(mon.dataset.mon));
      if (next < monthOf(todayKst())) return;
      st.ym = next;
      st.date = st.at = null;
      return void load();
    }
    const d = t.closest("[data-date]");
    if (d) {
      st.date = d.dataset.date;
      st.at = null;
      drawCal();
      return drawTimes();
    }
    const at = t.closest("[data-at]");
    if (at) {
      st.at = at.dataset.at;
      return drawTimes();
    }
    if (t.closest("[data-ok]")) {
      if (!st.at) return err("날짜와 시간을 골라 주세요.");
      if (!(Date.parse(st.at) > Date.now())) return err("지금 이후 시간을 골라 주세요.");
      const isLate = late();
      if (isLate && !$("[data-ack]")?.checked) return err("취소 · 환불이 안 되는 것을 확인해 주세요.");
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
export function pickTimeDialog({ title, body = "", expertId = null, serviceId = null, optional = false, ok = "보내기", messageLabel = "남길 말(선택)" }) {
  const st = { ym: monthOf(todayKst()), date: null, at: null, data: null };
  const sh = sheet(title, html`${body ? html`<p class="sub">${raw(body)}</p>` : ""}<div data-cal style="margin-top:12px"></div><div data-times class="chips" style="margin-top:10px"></div>
    <p class="note" style="margin-top:8px">${KST_NOTE}</p>
    <label class="lab">${messageLabel}<textarea class="inp" data-msg></textarea></label><p class="err" data-err></p>
    <div class="acts"><button type="button" class="b" data-x>닫기</button><button type="button" class="b dk" data-ok>${ok}</button></div>`, { wide: true });
  const $ = (q) => sh.el.querySelector(q);
  const free = () => {
    $("[data-cal]").innerHTML = String(html`<label class="lab">${optional ? "원하는 날짜 · 시간(선택)" : "새 날짜 · 시간"}<input class="inp" type="datetime-local" step="3600" data-free></label><p class="note">정각으로 골라 주세요.</p>`);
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
    const t = e.target;
    const mon = t.closest("[data-mon]");
    if (mon) {
      const next = shiftMonth(st.ym, Number(mon.dataset.mon));
      if (next < monthOf(todayKst())) return;
      st.ym = next;
      st.date = st.at = null;
      return void load();
    }
    const d = t.closest("[data-date]");
    if (d) {
      st.date = d.dataset.date;
      st.at = null;
      drawCal();
      return drawTimes();
    }
    const at = t.closest("[data-at]");
    if (at) {
      st.at = at.dataset.at;
      return drawTimes();
    }
    if (t.closest("[data-ok]")) {
      if (!st.at && !optional) return void ($("[data-err]").textContent = "날짜와 시간을 골라 주세요.");
      if (st.at && !(Date.parse(st.at) > Date.now())) return void ($("[data-err]").textContent = "지금 이후 시간을 골라 주세요.");
      sh.close({ startsAt: st.at, message: $("[data-msg]").value.trim() });
    }
  });
  load();
  return sh.done;
}

/** 수강생 취소 사유(시안) — 기타는 글 필수 */
export const CANCEL_REASONS = [
  ["schedule_changed", "일정이 바뀌었어요"],
  ["other_teacher", "다른 선생님과 하기로 했어요"],
  ["other", "기타 (직접 쓰기)"],
];

/** @returns {Promise<{reasonCode, reason?} | null>} */
export function cancelReasonDialog(amountText) {
  const sh = sheet("레슨 취소", html`<p class="sub">${amountText} 전액 환불돼요. 카드사에 따라 3~5일 걸릴 수 있어요.</p>
    <div style="display:grid;gap:8px;margin-top:14px">${CANCEL_REASONS.map(([k, n], i) => html`<label style="display:flex;gap:8px;align-items:center"><input type="radio" name="cr" value="${k}" ${i === 0 ? raw("checked") : ""}> ${n}</label>`)}</div>
    <textarea class="inp" data-other placeholder="취소 이유를 적어 주세요" style="margin-top:10px;display:none"></textarea><p class="err" data-err></p>
    <div class="acts"><button type="button" class="b" data-x>닫기</button><button type="button" class="b rd" data-ok>취소하기</button></div>`);
  const $ = (q) => sh.el.querySelector(q);
  sh.el.addEventListener("change", () => ($("[data-other]").style.display = $("input[name=cr]:checked").value === "other" ? "" : "none"));
  sh.el.addEventListener("click", (e) => {
    if (!e.target.closest("[data-ok]")) return;
    const reasonCode = $("input[name=cr]:checked").value;
    const reason = $("[data-other]").value.trim();
    if (reasonCode === "other" && !reason) return void ($("[data-err]").textContent = "취소 이유를 적어 주세요.");
    sh.close({ reasonCode, ...(reasonCode === "other" ? { reason } : {}) });
  });
  return sh.done;
}

/** 녹화 안내(2026-12-10 회의): 서버에는 녹화를 저장하지 않고, 필요한 사람이 각자 기기로 녹화한다 */
export const RECORDING_NOTE = "레슨 녹화는 서버에 저장되지 않아요. 필요하면 각자 기기로 녹화해 주세요(상대에게 미리 알려 주세요).";

/** 화상 레슨 입장 전 안내(시안 체크리스트). 들어가기를 누르면 true */
export function entryDialog(openBeforeMin) {
  const sh = sheet("레슨 입장 전에 확인해 주세요", html`<p class="sub">레슨 방은 시작 ${openBeforeMin ?? 5}분 전에 열려요. 끝나는 시간에 자동으로 끊기지 않고, 화면에는 시작 후 지난 시간만 보여요. 조금 넘기는 건 선생님이 정해요.</p>
    <ul class="chk" style="margin:14px 0 0 18px;line-height:1.9;font-size:14px">
      <li>카메라 · 마이크가 켜지는지 확인해요</li>
      <li>악기와 손이 함께 보이게 휴대폰은 가로로 세워 두세요</li>
      <li>이어폰을 쓰면 소리가 울리지 않아요</li>
      <li>받은 코멘트와 악보가 레슨 화면에 바로 열려요</li>
    </ul>
    <p class="alert gd" style="margin-top:12px">${RECORDING_NOTE}</p>
    <p class="note" style="margin-top:12px">연결 문제로 10분 넘게 진행하지 못하면 다시 잡거나 전액 환불돼요.</p>
    <div class="acts"><button type="button" class="b" data-x>닫기</button><button type="button" class="b dk" data-ok>들어가기</button></div>`);
  sh.el.addEventListener("click", (e) => e.target.closest("[data-ok]") && sh.close(true));
  return sh.done;
}

const MAT_KIND = { score: "악보", video: "영상", memo: "메모", youtube: "유튜브" };

/** 미리 볼 자료 목록(+ 레슨 전이면 올리기). box에 그린다 */
export async function renderMaterials(box, o, { editable = true } = {}) {
  const draw = async () => {
    let materials = [];
    try {
      materials = (await api.lessonMaterials(o.id)).materials;
    } catch (e) {
      box.innerHTML = String(html`<p class="sub">${e.message ?? "자료를 불러오지 못했어요."}</p>`);
      return;
    }
    const open = editable && ["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status) && Date.parse(o.lesson.startsAt) > Date.now();
    box.innerHTML = String(html`${materials.length
      ? html`<div class="lst">${materials.map((m) => html`<div class="up" style="display:flex;gap:10px;align-items:center"><span class="st m">${MAT_KIND[m.kind]}</span><div class="gr" style="flex:1">${m.title ? html`<b>${m.title}</b>` : m.kind === "memo" ? "" : html`<b>${MAT_KIND[m.kind]}</b>`}<small>${m.byRole === "expert" ? "선생님" : "수강생"} · ${dateText(m.createdAt, true)}</small>${m.kind === "memo" && m.memo ? html`<p style="white-space:pre-line;font-size:13.5px;margin-top:4px">${m.memo}</p>` : ""}</div>
          ${m.mediaFileId ? html`<button type="button" class="b sm" data-open="${m.mediaFileId}">보기</button>` : ""}${m.youtubeUrl ? html`<a class="b sm" href="${m.youtubeUrl}" target="_blank" rel="noopener">열기</a>` : ""}
          ${open && m.mine ? html`<button type="button" class="b sm" data-del="${m.id}">지우기</button>` : ""}</div>`)}</div>`
      : html`<p class="sub">아직 올린 자료가 없어요.</p>`}
      ${open ? html`<p class="chips" style="margin-top:12px"><button type="button" class="chip" data-add="score">+ 악보</button><button type="button" class="chip" data-add="video">+ 영상</button><button type="button" class="chip" data-add="memo">+ 메모</button><button type="button" class="chip" data-add="youtube">+ 유튜브 링크</button></p>
        <p class="note">레슨 전까지 더하거나 바꿀 수 있어요. 선생님과 함께 봐요.</p>` : ""}`);
  };
  box.onclick = async (e) => {
    const t = e.target;
    const op = t.closest("[data-open]");
    if (op) return busy(op, async () => window.open((await api.mediaAccess(op.dataset.open)).url, "_blank", "noopener"));
    const del = t.closest("[data-del]");
    if (del) return busy(del, async () => (await api.deleteLessonMaterial(o.id, del.dataset.del), toast("지웠어요"), draw()));
    const add = t.closest("[data-add]");
    if (!add) return;
    const kind = add.dataset.add;
    const fileKind = kind === "score" || kind === "video";
    const sh = sheet(`${MAT_KIND[kind]} 올리기`, html`
      ${fileKind ? html`<label class="lab">파일<input class="inp" type="file" data-f accept="${kind === "score" ? "image/*,application/pdf" : "video/*,audio/*"}"></label>` : ""}
      ${kind === "youtube" ? html`<label class="lab">유튜브 주소<input class="inp" data-yt placeholder="https://youtu.be/..."></label>` : ""}
      ${kind === "memo" ? html`<label class="lab">메모<textarea class="inp" data-memo placeholder="선생님께 미리 알리고 싶은 것"></textarea></label>` : html`<label class="lab">이름(선택)<input class="inp" data-title placeholder="예: 쇼팽 발라드 1번"></label>`}
      <p class="err" data-err></p><div class="acts"><button type="button" class="b" data-x>닫기</button><button type="button" class="b dk" data-ok>올리기</button></div>`);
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
            if (!f) throw new Error("파일을 골라 주세요.");
            body.fileId = await uploadOne(f, undefined, undefined, "lesson_material");
          }
          if (kind === "youtube") body.youtubeUrl = q("[data-yt]").value.trim();
          if (kind === "memo") body.memo = q("[data-memo]").value.trim();
          await api.addLessonMaterial(o.id, body);
          sh.close(true);
          toast("자료를 올렸어요");
          draw();
        } catch (err) {
          q("[data-err]").textContent = err.message ?? "올리지 못했어요.";
        }
      });
    });
  };
  await draw();
}

/** 레슨 화면에서 여는 자료 · 지난 코멘트(새 창으로 열어 레슨 방은 그대로) */
export function lessonRefsDialog(o) {
  const sh = sheet("자료 · 지난 코멘트", html`<h4 style="margin-top:12px">미리 볼 자료</h4><div data-m><p class="note">불러오는 중이에요…</p></div>
    <h4 style="margin-top:18px">${o.myRole === "expert" ? "이 학생에게 보낸 코멘트" : "이 선생님께 받은 코멘트"}</h4><div data-p><p class="note">불러오는 중이에요…</p></div>
    <div class="acts"><button type="button" class="b" data-x>닫기</button></div>`, { wide: true });
  renderMaterials(sh.el.querySelector("[data-m]"), o, { editable: false });
  api.lessonPastFeedback(o.id).then(
    ({ items }) =>
      (sh.el.querySelector("[data-p]").innerHTML = String(
        items.length
          ? html`<div class="lst">${items.map((i) => html`<a href="${i.submissionId ? `/submissions/${i.submissionId}` : `/orders/${i.orderId}`}" target="_blank" rel="noopener"><div class="gr"><b>${i.title ?? "코멘트"}</b><small>${dateText(i.deliveredAt)} 도착</small></div><span class="chev"></span></a>`)}</div>`
          : html`<p class="sub">아직 받은 코멘트가 없어요.</p>`,
      )),
    (e) => (sh.el.querySelector("[data-p]").textContent = e.message ?? "불러오지 못했어요."),
  );
  return sh.done;
}

