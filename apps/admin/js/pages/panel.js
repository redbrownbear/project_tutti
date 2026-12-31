// 오른쪽 상세 패널(한 개를 같이 쓴다). 화면을 옮기거나 바깥 · ✕ · Esc를 누르면 닫힌다.
let ov;
let back;

export function closePanel() {
  document.getElementById("panel")?.classList.remove("on");
  ov?.classList.remove("on");
  if (back?.isConnected) back.focus?.();
  back = null;
}

export function panelEl() {
  let p = document.getElementById("panel");
  if (!p) {
    ov = document.createElement("div");
    ov.id = "ov";
    p = document.createElement("aside");
    p.id = "panel";
    p.tabIndex = -1;
    p.setAttribute("aria-label", "상세");
    document.body.append(ov, p);
    ov.addEventListener("click", closePanel);
    window.addEventListener("hashchange", closePanel);
    p.addEventListener("click", (e) => {
      if (e.target.closest(".x")) closePanel();
      const tr = e.target.closest("tr[data-href]");
      if (tr) location.hash = tr.dataset.href;
    });
    // 확인 창이 떠 있으면 Esc는 그 창만 닫는다
    window.addEventListener("keydown", (e) => e.key === "Escape" && !document.querySelector(".dialog-ov") && closePanel(), true);
  }
  return p;
}

/** 패널을 열고 돌려준다 */
export function openPanel() {
  const p = panelEl();
  if (!p.classList.contains("on")) back = document.activeElement;
  p.classList.add("on");
  ov.classList.add("on");
  return p;
}
