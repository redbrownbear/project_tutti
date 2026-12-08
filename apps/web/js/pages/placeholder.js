/** 아직 만들지 않은 화면. 제목과 이 화면이 쓸 API만 보여 준다. */
export function placeholder(title, apis = []) {
  return {
    render(el) {
      const h = document.createElement("h2");
      h.textContent = title;
      const p = document.createElement("p");
      p.textContent = "준비 중인 화면이에요.";
      el.append(h, p);
      if (apis.length) {
        const small = document.createElement("p");
        small.className = "muted";
        small.textContent = `API: ${apis.join(", ")}`;
        el.append(small);
      }
    },
  };
}
