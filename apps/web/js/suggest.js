// 건의하기(2026-12-27 회의): 화면 구석의 작은 단추. "제 악기가 없어요" 같은 요청을 1:1 문의보다 가볍게 받는다.
// 따로 저장하지 않고 1:1 문의에 분류 '건의'(suggestion)로 남긴다 — 관리자는 문의 화면에서 보고, 답하면 고객센터 1:1 문의에 보인다.
// 로그인한 사람에게만 보인다(누가 보냈는지 알아야 답할 수 있다). 전체 화면으로 덮는 흐름(가입 · 로그인)에서는 숨긴다.
import { api } from "./api.js";
import { confirmDialog, html, toast } from "./shared/ui.js";
import { t } from "./shared/i18n.js";

const MAX = 1000;
const HIDE = /^\/(login|join|test)(\/|$)/;
let btn = null;

/** 화면이 바뀌거나 로그인 상태가 바뀔 때 부른다 */
export function drawSuggest(user, path) {
  const show = !!user && !HIDE.test(path);
  if (!show) return void btn?.remove();
  if (!btn) {
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "sgbtn";
    btn.innerHTML = String(html`<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg><span>${t("sg.btn")}</span>`);
    btn.addEventListener("click", ask);
  }
  if (!btn.isConnected) document.body.append(btn);
}

async function ask() {
  const from = location.pathname;
  const v = await confirmDialog({
    title: t("sg.title"),
    body: t("sg.body"),
    fields: [{ key: "body", label: t("sg.label"), type: "textarea", required: true, placeholder: t("sg.ph") }],
    ok: t("lesson.send"),
    validate: async (x) => {
      const text = x.body.trim();
      if (text.length < 5) return t("sg.too_short");
      if (text.length > MAX) return t("sg.too_long", { n: MAX });
      // 제목은 첫 줄에서 만든다. 어느 화면에서 보냈는지도 같이 남긴다(운영팀이 상황을 알 수 있게)
      await api.createInquiry({ category: "suggestion", title: text.split("\n")[0].slice(0, 60), body: `${text}\n\n(${t("sg.from")}: ${from})` });
      return null;
    },
  });
  if (v) toast(t("sg.sent"));
}
