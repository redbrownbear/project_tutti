// 약관 · 정책 문서. 본문은 법률 검토 뒤 확정되므로 지금은 제목과 준비 중 안내만 둔다.
import { html, state } from "../shared/ui.js";

export function docPage(title) {
  return (el) => {
    el.innerHTML = String(html`<div class="wrap" style="max-width:860px"><div class="pgh"><div class="eyebrow">Policy</div><h1>${title}</h1></div>
      <div style="padding-bottom:80px">${state.empty("문서를 준비하고 있어요", "정책이 확정되면 이곳에 올라와요.")}</div></div>`);
  };
}
