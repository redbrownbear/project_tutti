// 서버 커서로 넘기는 목록 표('더 보기'). 회원 · 주문 · 결제 화면이 같이 쓴다.
import { busy, html, state, view } from "../shared/ui.js";

/** 표 + '더 보기'(서버 커서). key는 응답에서 목록이 든 칸 이름. onCount는 지금까지 받은 줄 수(다음 쪽이 있으면 「50+」) */
export async function pagedTable(el, load, key, { empty, head, row, onRow, onCount }) {
  let rows = [];
  let cursor;
  const more = async () => {
    const res = await load(cursor);
    rows = rows.concat(res[key]);
    cursor = res.nextCursor;
    return res;
  };
  await view(el, more, () => body());
  function body() {
    onCount?.(cursor ? `${rows.length}+` : rows.length);
    if (!rows.length) return state.empty(empty);
    return html`<div class="tw"><table class="t">${head}<tbody>${rows.map(row)}</tbody></table></div>
      ${cursor ? html`<div class="bar" style="justify-content:center;margin-top:12px"><button type="button" class="btn" data-more>더 보기</button></div>` : ""}`;
  }
  el.onclick = async (e) => {
    const m = e.target.closest("[data-more]");
    if (m) {
      await busy(m, async () => {
        await more();
        el.innerHTML = String(body());
      });
      return;
    }
    const tr = e.target.closest("tr[data-id]");
    const r = tr && rows.find((x) => x.id === tr.dataset.id);
    if (r) onRow(r);
  };
}
