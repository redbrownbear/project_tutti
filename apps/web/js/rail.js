// 옆으로 넘기는 카드 줄(12.27 ⑮): 화살표 없이 끌어서 넘기고, 줄 아래 얇은 막대가 지금 위치를 알려 준다.
//  - 마우스: 눌러서 끌면 따라 움직이고, 놓으면 카드 자리에 맞는다(CSS scroll-snap). 끈 뒤의 클릭은 카드로 넘어가지 않는다.
//  - 손가락 · 휠 · 키보드: 브라우저 기본 스크롤 그대로.
//  - 카드가 다 보이면 막대를 숨긴다.
const DRAG_START = 6; // 이만큼(px) 움직여야 끌기로 본다 — 그 전에는 그냥 클릭

/** 줄(.rt) 바로 아래에 넣을 막대 */
export const RAIL_BAR = '<div class="rlb" aria-hidden="true" hidden><i></i></div>';

/** 막대 길이 · 위치를 줄의 스크롤에 맞춘다 */
export function drawRail(row) {
  const bar = row.nextElementSibling;
  if (!bar?.classList.contains("rlb")) return;
  const over = row.scrollWidth > row.clientWidth + 2;
  bar.hidden = !over;
  if (!over) return;
  const thumb = bar.firstElementChild;
  thumb.style.width = `${(row.clientWidth / row.scrollWidth) * 100}%`;
  thumb.style.left = `${(row.scrollLeft / row.scrollWidth) * 100}%`;
}

/** root 안의 줄(.rt)에 끌기 · 막대를 붙인다. 줄을 다시 그려도 그대로 동작한다(root에 한 번만) */
export function bindRails(root) {
  let drag = null; // { row, x, left, moved }
  root.addEventListener("scroll", (e) => e.target.classList?.contains("rt") && drawRail(e.target), true);
  root.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const row = e.target.closest(".rt");
    if (!row || !root.contains(row) || row.scrollWidth <= row.clientWidth + 2) return;
    drag = { row, x: e.clientX, left: row.scrollLeft, moved: false };
  });
  const move = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < DRAG_START) return;
    if (!drag.moved) {
      drag.moved = true;
      drag.row.classList.add("dg"); // 끄는 동안은 자리 맞춤을 끈다
    }
    drag.row.scrollLeft = drag.left - dx;
  };
  const end = () => {
    if (!drag) return;
    const { row, moved } = drag;
    drag = null;
    if (!moved) return;
    row.classList.remove("dg"); // 자리 맞춤이 다시 켜지며 가까운 카드에 붙는다
    row.dataset.dragged = "1";
    setTimeout(() => delete row.dataset.dragged, 0);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
  // 끌고 난 뒤 손을 뗄 때 생기는 클릭은 카드 · 찜으로 넘기지 않는다
  root.addEventListener("click", (e) => {
    if (e.target.closest(".rt")?.dataset.dragged) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
  root.addEventListener("dragstart", (e) => e.target.closest(".rt") && e.preventDefault());
  return () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
  };
}
