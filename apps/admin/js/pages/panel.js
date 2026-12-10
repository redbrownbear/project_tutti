// 오른쪽 상세 패널(한 개를 같이 쓴다). 화면을 옮기면 닫힌다.
export function panelEl() {
  let p = document.getElementById("panel");
  if (!p) {
    p = document.createElement("aside");
    p.id = "panel";
    document.body.append(p);
    window.addEventListener("hashchange", () => p.classList.remove("on"));
    // 불러오기 실패로 머리글(✕)이 안 그려져도 닫을 수 있게 ✕ 클릭은 위임하고 Esc로도 닫는다.
    p.addEventListener("click", (e) => e.target.closest(".x") && p.classList.remove("on"));
    window.addEventListener("keydown", (e) => e.key === "Escape" && p.classList.remove("on"));
  }
  return p;
}
