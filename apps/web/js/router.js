// 해시 라우터: '#/experts/123' → 패턴 '/experts/:id'와 맞추고 그 화면의 render를 부른다.
// 해시를 쓰면 Hosting에 따로 rewrites 설정이 필요 없다.

export function createRouter(routes, outlet, notFound) {
  const compiled = routes.map(({ path, page }) => {
    const keys = [];
    const pattern = path.replace(/:([a-zA-Z]+)/g, (_, key) => {
      keys.push(key);
      return "([^/]+)";
    });
    return { regex: new RegExp(`^${pattern}$`), keys, page };
  });

  function resolve() {
    const [pathPart, queryPart = ""] = (location.hash.slice(1) || "/").split("?");
    for (const { regex, keys, page } of compiled) {
      const match = regex.exec(pathPart);
      if (!match) continue;
      const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      const query = Object.fromEntries(new URLSearchParams(queryPart));
      outlet.replaceChildren();
      page.render(outlet, { params, query });
      return;
    }
    outlet.replaceChildren();
    notFound(outlet);
  }

  window.addEventListener("hashchange", resolve);
  return { start: resolve };
}
