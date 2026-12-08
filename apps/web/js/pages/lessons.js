// 1:1 레슨 — 예약 · 일정 API가 아직 없어 '준비 중'으로 보여 준다.
import { api } from "../api.js";
import { html, view } from "../shared/ui.js";

export async function lessonsPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Private Lesson</div><h1>레슨</h1>
    <p>코멘트를 받은 선생님에게 대면 · 온라인 1:1 레슨을 예약할 수 있어요. 가격은 선생님이 정해요.</p></div>
    <div style="padding-bottom:80px"><div class="pn"><h3>예약한 레슨</h3><div id="ls"></div></div></div></div>`);
  await view(el.querySelector("#ls"), () => api.lessons(), () => null);
}
