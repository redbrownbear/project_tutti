// 1:1 레슨 — 내가 요청한 레슨(수강생), 선생님이면 받은 레슨 요청도.
import { isTeacher, whenReady } from "../session.js";
import { html } from "../shared/ui.js";
import { renderOrderList } from "./orders.js";

export async function lessonsPage(el, { query }) {
  await whenReady();
  const pro = isTeacher() && query.as === "expert";
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Private Lesson</div><h1>레슨</h1>
    <p>선생님 프로필에서 대면 · 온라인 1:1 레슨을 요청할 수 있어요. 선생님이 확정하면 결제해요.</p>
    ${isTeacher() ? html`<p style="margin-top:12px"><a class="b sm ${pro ? "" : "dk"}" href="#/lessons">내가 요청한 레슨</a> <a class="b sm ${pro ? "dk" : ""}" href="#/lessons?as=expert">받은 레슨 요청</a></p>` : ""}</div>
    <div id="ls"></div></div>`);
  await renderOrderList(el.querySelector("#ls"), { role: pro ? "expert" : "buyer", tab: query.tab, base: pro ? "/lessons?as=expert" : "/lessons", kind: "lesson" });
}
