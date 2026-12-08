// 오른쪽 상세 패널(한 개를 같이 쓴다). 화면을 옮기면 닫힌다.
export function panelEl() {
  let p = document.getElementById("panel");
  if (!p) {
    p = document.createElement("aside");
    p.id = "panel";
    document.body.append(p);
    window.addEventListener("hashchange", () => p.classList.remove("on"));
  }
  return p;
}
