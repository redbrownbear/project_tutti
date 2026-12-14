// 1:1 레슨 — 내가 요청한 레슨(수강생), 선생님이면 받은 레슨 요청도.
import { isTeacher, whenReady } from "../session.js";
import { html } from "../shared/ui.js";
import { t } from "../shared/i18n.js";
import { renderOrderList } from "./order-list.js";

export async function lessonsPage(el, { query }) {
  await whenReady();
  const pro = isTeacher() && query.as === "expert";
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Private Lesson</div><h1>${t("lessons.title")}</h1>
    <p>${t("lessons.intro")}</p>
    ${isTeacher() ? html`<p style="margin-top:12px"><a class="b sm ${pro ? "" : "dk"}" href="/lessons">${t("lessons.mine")}</a> <a class="b sm ${pro ? "dk" : ""}" href="/lessons?as=expert">${t("lessons.received")}</a></p>` : ""}</div>
    <div id="ls"></div></div>`);
  await renderOrderList(el.querySelector("#ls"), { role: pro ? "expert" : "buyer", tab: query.tab, base: pro ? "/lessons?as=expert" : "/lessons", kind: "lesson" });
}
