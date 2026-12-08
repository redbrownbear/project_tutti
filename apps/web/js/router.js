// 해시 라우터: '#/teachers/123' → 패턴 '/teachers/:id'와 맞추고 그 화면의 render를 부른다.
// 해시를 쓰면 Hosting에 따로 rewrites 설정이 필요 없다.
// before(route, ctx)가 문자열을 돌려주면 그 주소로 보낸다(로그인이 필요한 화면 등).

export function createRouter(routes, outlet, { notFound, before, after } = {}) {
  const compiled = routes.map((route) => {
    const keys = [];
    const pattern = route.path.replace(/:([a-zA-Z]+)/g, (_, key) => {
      keys.push(key);
      return "([^/]+)";
    });
    return { regex: new RegExp(`^${pattern}$`), keys, route };
  });

  let seq = 0;
  async function resolve() {
    const my = ++seq;
    const [path, queryPart = ""] = (location.hash.slice(1) || "/").split("?");
    for (const { regex, keys, route } of compiled) {
      const match = regex.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      const query = Object.fromEntries(new URLSearchParams(queryPart));
      const ctx = { path, params, query, isCurrent: () => my === seq };
      const redirect = before ? await before(route, ctx) : null;
      if (my !== seq) return;
      if (redirect) {
        location.hash = redirect;
        return;
      }
      // 화면마다 새 그릇을 써서 앞 화면이 붙인 이벤트가 남지 않게 한다
      const host = document.createElement("div");
      outlet.replaceChildren(host);
      after?.(route, ctx);
      window.scrollTo(0, 0);
      await route.page(host, ctx);
      return;
    }
    outlet.replaceChildren();
    after?.(null, { path });
    notFound?.(outlet);
  }

  window.addEventListener("hashchange", resolve);
  return { start: resolve, reload: resolve };
}
