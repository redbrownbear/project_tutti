// 알림톡 · 문자(솔라피). 종류마다 카카오에 등록할 문구를 복사하고, 승인받은 템플릿 id를 넣는다. 아래에 최근 발송 기록.
// 템플릿 id가 없는 종류는 같은 내용을 문자로 보낸다. 전체 켬 · 끔과 시험 번호는 정책(운영 스위치)에 있다.
import { api } from "../api.js";
import { stampText } from "../dates.js";
import { confirmDialog, html, state, toast, view } from "../shared/ui.js";

const STATE = { sent: ["보냄", "g"], failed: ["실패", "r"], unknown: ["결과 모름", "a"], skipped: ["안 보냄", ""] };
const CHANNEL = { alimtalk: "알림톡", sms: "문자" };

/** 지금 실제로 나가는 상태인지 한 문장으로 */
function statusText(d) {
  if (!d.provider) return "솔라피 키가 아직 없어 문자가 나가지 않아요. 알림함과 푸시는 그대로 가요.";
  if (!d.enabled) return "지금은 꺼져 있어요. 정책 › 운영 스위치에서 「알림톡 · 문자 자동 발송」을 켜 주세요.";
  if (d.provider === "test") return "연습 방식이에요. 실제로 보내지 않고 아래에 기록만 남아요. 솔라피 키를 넣으면 실제로 나가요.";
  if (d.testNumbersOnly && !d.hasTestNumbers) return "개발 환경이라 시험 번호로만 보내요. 정책 › 운영 스위치의 「시험 번호」에 받을 번호를 적어 주세요.";
  if (d.testNumbersOnly) return "개발 환경이라 정책에 적은 시험 번호로만 실제로 보내요.";
  return d.alimtalk ? "켜져 있어요. 템플릿 id가 있으면 알림톡으로, 없으면 문자로 보내요." : "켜져 있어요. 카카오 채널이 연결되지 않아 모두 문자로 보내요.";
}

export async function textsPage(el) {
  el.onclick = (e) => {
    const b = e.target.closest("[data-copy], [data-edit]");
    const ev = b && data?.events.find((x) => x.event === (b.dataset.copy ?? b.dataset.edit));
    if (ev) return b.dataset.copy ? copyBody(ev) : edit(ev, () => textsPage(el));
  };
  const data = await view(
    el,
    () => api.textAlerts(),
    (d) => html`<p class="note"><b>확인할 것</b> <b>${statusText(d)}</b> 받는 사람이 알림톡을 껐거나 휴대폰 번호가 없으면 보내지 않아요. 밤 9시 ~ 아침 8시에는 야간 알림에 동의한 사람에게만 보내고, 나머지는 아침에 보내요.</p>
      <div class="tw"><table class="t"><colgroup><col style="width:90px"><col><col style="width:26%"><col style="width:90px"><col style="width:180px"></colgroup>
        <thead><tr><th>받는 사람</th><th>언제</th><th>템플릿 id</th><th>상태</th><th></th></tr></thead>
        <tbody>${d.events.map((e) => html`<tr><td>${e.to === "expert" ? "선생님" : "학생"}</td><td><b>${e.label}</b></td><td class="mono wr">${e.templateId ?? "없음 (문자로 보냄)"}</td>
          <td><span class="chip ${e.enabled ? "g" : ""}">${e.enabled ? "켬" : "끔"}</span></td>
          <td><button type="button" class="btn s" data-copy="${e.event}">문구</button> <button type="button" class="btn s" data-edit="${e.event}">설정</button></td></tr>`)}</tbody></table></div>
      <div class="card" style="margin-top:16px"><h3>최근 발송 50건</h3>${
        d.recent.length
          ? html`<div class="tw"><table class="t"><thead><tr><th>시각</th><th>종류</th><th>받는 사람</th><th>방법</th><th>결과</th><th>메모</th></tr></thead><tbody>${d.recent.map((r) => {
              const [name, tone] = STATE[r.state] ?? [r.state, ""];
              return html`<tr><td>${stampText(r.createdAt)}</td><td>${r.label}</td><td>${r.name || "(이름 없음)"}${r.phoneLast4 ? ` · ${r.phoneLast4}` : ""}</td><td>${CHANNEL[r.channel] ?? r.channel}</td><td><span class="chip ${tone}">${name}</span></td><td class="wr">${r.note ?? "—"}</td></tr>`;
            })}</tbody></table></div>`
          : state.empty("아직 보낸 기록이 없어요")
      }</div>`,
  );
}

/** 카카오에 그대로 등록할 문구 */
async function copyBody(e) {
  const ok = await confirmDialog({
    title: `${e.label} 문구`,
    body: String(html`솔라피 › 카카오 › 알림톡 템플릿에 아래 문구를 그대로 등록해 주세요.<br>변수: ${e.variables.map((v) => `#{${v}}`).join(", ")}<br><br><span style="white-space:pre-wrap">${e.body}</span>`),
    ok: "복사",
  });
  if (!ok) return;
  try {
    await navigator.clipboard.writeText(e.body);
    toast("문구를 복사했어요");
  } catch {
    toast("복사하지 못했어요. 글자를 직접 골라 복사해 주세요");
  }
}

async function edit(e, done) {
  let saved = false;
  await confirmDialog({
    title: `${e.label} 설정`,
    body: "승인받은 템플릿 id를 넣으면 알림톡으로 보내요. 비우면 문자로 보내요.",
    fields: [
      { key: "templateId", label: "템플릿 id", value: e.templateId ?? "" },
      { key: "enabled", label: "보내기", type: "select", value: e.enabled ? "1" : "", options: [["1", "켬"], ["", "끔"]] },
    ],
    ok: "저장",
    validate: async (x) => {
      await api.saveTextAlert(e.event, { templateId: x.templateId.trim() || null, enabled: x.enabled === "1" });
      saved = true;
      return null;
    },
  });
  if (saved) {
    toast("저장했어요");
    await done();
  }
}
