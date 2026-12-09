// 주소 라우터: '/teachers/123' → 패턴 '/teachers/:id'와 맞추고 그 화면의 render를 부른다.
// 주소에 #을 쓰지 않는다(History API). Hosting은 모든 주소를 index.html로 돌려준다(firebase.json rewrites).
// 예전 '#/...' 주소로 들어오면 같은 화면의 새 주소로 바꾼다.
// before(route, ctx)가 문자열을 돌려주면 그 주소로 보낸다(로그인이 필요한 화면 등).

/** 지금 화면 주소('/orders?tab=x') */
export function currentPath() {
  return location.pathname + location.search;
}

/** 화면 이동. '#/x'처럼 예전 모양으로 줘도 된다 */
export function go(to, { replace = false } = {}) {
  const url = String(to ?? "/").replace(/^#/, "") || "/";
  history[replace ? "replaceState" : "pushState"](null, "", url);
  window.dispatchEvent(new Event("app:navigate"));
}

// 이 앱이 그리는 주소인지(관리자 · 로그인 콜백 · 파일은 브라우저에 맡긴다)
function isAppPath(path) {
  return !/^\/(admin|oauth)(\/|$)/.test(path) && !/\.[a-z0-9]+$/i.test(path);
}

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
    const path = location.pathname.replace(/(.)\/+$/, "$1") || "/";
    const queryPart = location.search.slice(1);
    for (const { regex, keys, route } of compiled) {
      const match = regex.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      const query = Object.fromEntries(new URLSearchParams(queryPart));
      const ctx = { path, params, query, isCurrent: () => my === seq };
      const redirect = before ? await before(route, ctx) : null;
      if (my !== seq) return;
      if (redirect) {
        go(redirect, { replace: true });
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

  // 같은 사이트 안의 링크는 페이지를 새로 받지 않고 화면만 바꾼다
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const raw = a.getAttribute("href");
    if (raw.startsWith("#/")) {
      e.preventDefault();
      go(raw);
      return;
    }
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !isAppPath(url.pathname)) return;
    e.preventDefault();
    go(url.pathname + url.search);
  });

  // 화상 레슨 전체화면에서 뒤로 가기는 방을 떠나지 않고 전체화면만 끝낸다(pages/room.js)
  window.addEventListener("popstate", (e) => {
    if (window.__rvPopGuard?.(e)) return;
    resolve();
  });
  window.addEventListener("app:navigate", resolve);
  // 예전 해시 주소(#/refund 등)는 새 주소로 바꿔서 연다
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#/")) go(location.hash, { replace: true });
  });
  const start = () => {
    if (location.hash.startsWith("#/")) history.replaceState(null, "", location.hash.slice(1));
    return resolve();
  };
  return { start, reload: resolve };
}
