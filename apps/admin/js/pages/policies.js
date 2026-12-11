// 정책 — 아직 정하지 않은 값(마감 · 기한 · 가격 범위 · 보관 기간)과 수수료. 비워 두면 그 기능은 '정책 없음'으로 동작한다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, state, toast, view, won } from "../shared/ui.js";

const KIND = { crit: "코멘트", lesson: "1:1 레슨", note: "코멘트 노트" };
// 숫자 하나가 아닌 값의 입력 칸
const OBJ = {
  feedback_rating: [["max", "최고 점수"], ["step", "단위"]],
  note_price_range: [["min", "최저(원)"], ["max", "최고(원)"]],
  service_price_range: [["min", "최저(원)"], ["max", "최고(원)"]],
  curation_new_expert: [["maxDays", "승인 후 며칠 안(일)"], ["maxComments", "누적 코멘트 몇 건 미만"]],
  hobby_comment_price: [["ratio", "기본 코멘트 대비 비율(예: 0.4)"], ["minKrw", "최저(원)"], ["roundKrw", "반올림 단위(원)"], ["optionsKrw", "선생님 선택지(원, 쉼표로)"]],
  order_deadline_extension: [["maxCount", "주문당 횟수"], ["hours", "한 번에 몇 시간"]],
};
// 숫자 목록 칸(쉼표로 입력)
const LIST = new Set(["optionsKrw"]);
// 켬 · 끔 값
const BOOL = new Set(["payment_test_mode", "lesson_room_test_mode", "lesson_recording_enabled", "face_blur_auto_enabled", "repeat_discount_default_on", "teacher_preregistration_open"]);
// 날짜 · 시각 값(한국 시간으로 넣고 보여 준다, 서버에는 +09:00이 붙은 ISO로)
const TIME = new Set(["referral_event_starts_at", "referral_event_ends_at"]);
const kstInput = (iso) => (iso ? new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 16) : "");

function valueText(key, v) {
  if (v == null) return html`<span class="cnt">${key === "lesson_recording_enabled" ? "정하지 않음(켬)" : "정하지 않음"}</span>`;
  if (key === "feedback_rating") return `${v.max}점 만점 · ${v.step}점 단위`;
  if (key === "note_price_range" || key === "service_price_range") return `${won(v.min)} ~ ${won(v.max)}`;
  if (key === "curation_new_expert") return `승인 후 ${v.maxDays}일 안 또는 누적 코멘트 ${v.maxComments}건 미만`;
  if (key === "hobby_comment_price") return `기본의 ${Math.round(v.ratio * 100)}% · ${won(v.roundKrw)} 단위 반올림 · 최저 ${won(v.minKrw)} · 선택지 ${v.optionsKrw.map(won).join(", ")}`;
  if (key === "order_deadline_extension") return `${v.maxCount}번 · ${v.hours}시간씩`;
  if (TIME.has(key)) return `${dateText(v, true)} (한국 시간)`;
  if (typeof v === "boolean") return v ? "켬" : "끔";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export async function policiesPage(el) {
  el.innerHTML = String(html`<div class="card"><h3>정책값</h3><div id="settings"></div></div><div class="card" style="margin-top:12px"><h3>수수료</h3><div id="fees"></div></div>`);
  const sEl = el.querySelector("#settings");
  const fEl = el.querySelector("#fees");
  let settings = [];
  const drawSettings = () =>
    view(sEl, () => api.policies(), (r) => {
      settings = r.settings;
      return html`<div class="tw"><table class="t"><colgroup><col><col style="width:30%"><col style="width:14%"><col style="width:12%"></colgroup>
        <thead><tr><th>항목</th><th>값</th><th>바뀐 날</th><th></th></tr></thead>
        <tbody>${settings.map((s) => html`<tr><td>${s.label}</td><td>${valueText(s.key, s.value)}</td><td>${dateText(s.updatedAt)}</td><td><button type="button" class="btn" data-key="${s.key}">바꾸기</button></td></tr>`)}</tbody></table></div>`;
    });
  const drawFees = () =>
    view(fEl, () => api.feePolicies(), ({ policies }) =>
      html`<div class="bar"><span class="cnt">새 수수료는 넣는 순간부터 확정되는 정산에 적용돼요. 이미 확정된 정산은 바뀌지 않아요.</span><span class="sp"></span><button type="button" class="btn p" id="addFee">수수료 추가</button></div>
        ${policies.length
          ? html`<div class="tw"><table class="t"><thead><tr><th>상품</th><th>고정</th><th>비율</th><th>적용 시작</th><th>적용 끝</th><th>메모</th></tr></thead>
            <tbody>${policies.map((f) => html`<tr><td>${f.productType ? KIND[f.productType] ?? f.productType : "전체(기본)"}</td><td>${won(f.fixedKrw)}</td><td>${(f.rateBp / 100).toFixed(2)}%</td><td>${dateText(f.effectiveFrom, true)}</td><td>${f.effectiveTo ? dateText(f.effectiveTo, true) : html`<span class="chip g">적용 중</span>`}</td><td>${f.note ?? ""}</td></tr>`)}</tbody></table></div>`
          : state.empty("수수료 정책이 없어요")}`,
    );
  await Promise.all([drawSettings(), drawFees()]);

  sEl.onclick = async (e) => {
    const b = e.target.closest("[data-key]");
    const s = b && settings.find((x) => x.key === b.dataset.key);
    if (!s) return;
    const parts = OBJ[s.key];
    // 켬 · 끔 값은 목록에 없어도 지금 값이 true/false면 스위치로 연다(QA M-8: 빈 숫자 칸으로 열리던 것)
    const bool = BOOL.has(s.key) || typeof s.value === "boolean";
    const time = TIME.has(s.key);
    const fields = time
      ? [{ key: "v", label: `${s.label} · 한국 시간`, type: "datetime-local", value: kstInput(s.value) }]
      : bool
      ? [{ key: "v", label: s.label, type: "select", value: s.value == null ? "" : String(s.value), options: [["", "정하지 않음"], ["true", "켬"], ["false", "끔"]] }]
      : parts
        ? parts.map(([k, label]) => (LIST.has(k) ? { key: k, label, value: (s.value?.[k] ?? []).join(", ") } : { key: k, label, type: "number", value: s.value?.[k] ?? "" }))
        : [{ key: "v", label: s.label, type: "number", value: s.value ?? "" }];
    // 창 안에서 값을 확인하고 저장한다(틀려도 적은 값이 남는다)
    const toValue = (v) => {
      if (bool) return { value: v.v === "" ? null : v.v === "true" };
      if (time) return v.v ? { value: `${v.v.length === 16 ? `${v.v}:00` : v.v}+09:00` } : { value: null };
      const x = { ...v };
      for (const k of Object.keys(x)) {
        if (!LIST.has(k)) continue;
        const list = String(x[k] ?? "").split(/[,\s]+/).filter(Boolean).map((t) => Number(t.replace(/원$/, "")));
        if (list.some((n) => !Number.isFinite(n))) return { error: "숫자만 쉼표로 나눠 적어 주세요. 예: 20000, 30000" };
        x[k] = list.length ? list : null;
      }
      const vals = Object.values(x);
      if (vals.some((n) => typeof n === "number" && !Number.isFinite(n))) return { error: "숫자만 적어 주세요." };
      const empty = vals.every((n) => n == null);
      if (!empty && parts && parts.some(([k]) => x[k] == null)) return { error: "모든 칸을 채워 주세요. 모두 비우면 '정하지 않음'이 돼요." };
      return { value: empty ? null : parts ? Object.fromEntries(parts.map(([k]) => [k, x[k]])) : x.v };
    };
    let saved = false;
    const v = await confirmDialog({
      title: s.label,
      body: bool ? "켬 · 끔 · 정하지 않음 중에서 골라요." : time ? "추천 이벤트는 시작 · 끝이 모두 있어야 켜져요. 비우고 저장하면 '정하지 않음'(이벤트 꺼짐)으로 돌아가요." : "칸을 모두 비우고 저장하면 '정하지 않음'으로 돌아가요.",
      fields,
      ok: "저장",
      validate: async (raw) => {
        const r = toValue(raw);
        if (r.error) return r.error;
        if (JSON.stringify(r.value ?? null) === JSON.stringify(s.value ?? null)) return null; // 그대로면 저장하지 않음
        await api.updatePolicy(s.key, r.value);
        saved = true;
        return null;
      },
    });
    if (!v || !saved) return;
    toast("저장했어요");
    drawSettings();
  };

  fEl.onclick = async (e) => {
    const b = e.target.closest("#addFee");
    if (!b) return;
    const v = await confirmDialog({
      title: "수수료 추가",
      body: "같은 상품의 지금 수수료는 끝나고 이 값으로 바뀌어요.",
      fields: [
        { key: "productType", label: "상품", type: "select", value: "crit", options: [["crit", "코멘트"], ["lesson", "1:1 레슨"], ["note", "코멘트 노트"], ["", "전체(기본)"]] },
        { key: "fixedKrw", label: "고정 금액(원)", type: "number", value: 0 },
        { key: "rate", label: "비율(%)", type: "number", value: 0 },
        { key: "note", label: "메모(선택)", type: "textarea" },
      ],
      ok: "추가",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.createFeePolicy({
        productType: v.productType || null,
        fixedKrw: Math.round(v.fixedKrw ?? 0),
        rateBp: Math.round((v.rate ?? 0) * 100),
        ...(v.note ? { note: v.note } : {}),
      });
      toast("수수료를 추가했어요");
      drawFees();
    });
  };
}
