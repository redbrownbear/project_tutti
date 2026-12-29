// 주소 라우터: '/teachers/123' → 패턴 '/teachers/:id'와 맞추고 그 화면의 render를 부른다.
// 주소에 #을 쓰지 않는다(History API). Hosting은 모든 주소를 index.html로 돌려준다(firebase.json rewrites).
// 예전 '#/...' 주소로 들어오면 같은 화면의 새 주소로 바꾼다.
// before(route, ctx)가 문자열을 돌려주면 그 주소로 보낸다(로그인이 필요한 화면 등).

import { t } from "./shared/i18n.js";

/** 지금 화면 주소('/orders?tab=x') */
export function currentPath() {
  return location.pathname + location.search;
}

/** 화면 이동. '#/x'처럼 예전 모양으로 줘도 된다 */
export function go(to, { replace = false } = {}) {
  const url = String(to ?? "/").replace(/^#/, "") || "/";
  history[replace ? "replaceState" : "pushState"](null, "", url);
  window.dispatchEvent(new CustomEvent("app:navigate", { detail: { replace } }));
}

// 마이페이지 안에서 누른 화면(내 코멘트 · 결제 내역 등)은 페이지를 바꾸지 않고 팝업으로 연다(웹 v17).
// 주소는 그 화면 주소로 바뀌므로 새로고침 · 뒤로 가기 · 주소 복사가 그대로 된다. 닫으면 보던 자리로 돌아간다.
// 여는 조건: [data-pop] 안의 링크를 눌렀고, 그 화면(routes.js)에 pop(팝업 너비)이 있을 때.
let pop = null; // { base, depth, layer, box, host, opener, scroll, closing }
let popFrom = null; // 방금 누른 [data-pop] 안의 링크

/** 지금 열린 팝업을 닫는다. 팝업이 없으면 false */
export function closePop() {
  if (!pop) return false;
  if (!pop.closing) {
    pop.closing = true;
    history.go(-pop.depth);
  }
  return true;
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

  /** 팝업을 걷고 뒤 화면을 되살린다. refresh면 뒤 화면에 다시 받으라고 알린다(팝업에서 바꾼 것이 보이게) */
  function dropPop(refresh) {
    const { layer, base, opener, scroll, baseHost } = pop;
    pop = null;
    layer.remove();
    document.body.classList.remove("popon");
    for (const x of document.querySelectorAll("[data-popinert]")) {
      x.inert = false;
      delete x.dataset.popinert;
    }
    if (!refresh) return;
    if (currentPath() !== base) history.replaceState(null, "", base);
    window.scrollTo(0, scroll);
    opener?.focus?.({ preventScroll: true });
    baseHost.dispatchEvent(new CustomEvent("pop:closed"));
  }
  function openPop(opener) {
    const layer = document.createElement("div");
    layer.className = "poplayer";
    layer.innerHTML = `<div class="popdim" data-popx></div><div class="popbox" role="dialog" aria-modal="true"><button type="button" class="popx" data-popx>✕</button><div class="popbody"></div></div>`;
    layer.querySelector(".popx").setAttribute("aria-label", t("common.close"));
    layer.addEventListener("click", (e) => e.target.closest("[data-popx]") && closePop());
    for (const x of document.body.children) {
      if (x.id === "toast" || x.inert || x.tagName === "SCRIPT") continue;
      x.inert = true;
      x.dataset.popinert = "";
    }
    document.body.append(layer);
    document.body.classList.add("popon");
    pop = { base: popBase, depth: 1, layer, box: layer.querySelector(".popbox"), body: layer.querySelector(".popbody"), opener, scroll: window.scrollY, baseHost: outlet.firstElementChild, closing: false };
    layer.querySelector(".popx").focus({ preventScroll: true });
  }
  document.addEventListener("keydown", (e) => {
    // 팝업 위에 뜬 확인 창 · 다른 창이 있으면 그 창이 Esc를 받는다
    if (e.key === "Escape" && pop && !e.defaultPrevented && document.body.lastElementChild === pop.layer) closePop();
  });

  const routeOf = (path) => compiled.find((c) => c.regex.test(path))?.route;
  // 링크에 마우스를 올리거나 손을 대면 그 화면 코드를 미리 받아 둔다(누른 뒤 기다리지 않게)
  const warm = (e) => {
    const a = e.target.closest?.("a[href]");
    if (a && a.origin === location.origin && isAppPath(a.pathname)) routeOf(a.pathname)?.page?.load?.().catch(() => {});
  };
  document.addEventListener("pointerover", warm, { passive: true });
  document.addEventListener("focusin", warm);

  let popBase = "/"; // 지금 페이지로 그려진 화면의 주소
  let seq = 0;
  async function resolve(ev) {
    const my = ++seq;
    const opener = popFrom;
    popFrom = null;
    if (pop) {
      if (pop.closing || currentPath() === pop.base) return dropPop(true);
      if (ev?.type === "popstate") pop.depth = Math.max(1, pop.depth - 1);
      else if (!ev?.detail?.replace) pop.depth += 1;
    }
    const path = location.pathname.replace(/(.)\/+$/, "$1") || "/";
    const queryPart = location.search.slice(1);
    for (const { regex, keys, route } of compiled) {
      const match = regex.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      const query = Object.fromEntries(new URLSearchParams(queryPart));
      const ctx = { path, params, query, isCurrent: () => my === seq };
      route.page?.load?.().catch(() => {}); // 로그인 확인을 기다리는 동안 화면 코드를 같이 받는다(실패는 아래 route.page가 처리)
      const redirect = before ? await before(route, ctx) : null;
      if (my !== seq) return;
      if (redirect) {
        go(redirect, { replace: true });
        return;
      }
      if (route.pop && (pop || (opener?.isConnected && outlet.contains(opener)))) {
        if (!pop) openPop(opener);
        const inner = document.createElement("div");
        pop.box.style.setProperty("--popw", `${route.pop}px`);
        pop.body.replaceChildren(inner);
        pop.body.scrollTop = 0;
        await route.page(inner, { ...ctx, pop: true });
        return;
      }
      if (pop) dropPop(false);
      popBase = currentPath();
      // 화면마다 새 그릇을 써서 앞 화면이 붙인 이벤트가 남지 않게 한다
      const host = document.createElement("div");
      outlet.replaceChildren(host);
      after?.(route, ctx);
      window.scrollTo(0, 0);
      await route.page(host, ctx);
      return;
    }
    if (pop) dropPop(false);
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
    popFrom = a.closest("[data-pop]") ? a : null;
    go(url.pathname + url.search);
  });

  // 화상 레슨 전체화면에서 뒤로 가기는 방을 떠나지 않고 전체화면만 끝낸다(pages/room.js)
  window.addEventListener("popstate", (e) => {
    if (window.__rvPopGuard?.(e)) return;
    resolve(e);
  });
  window.addEventListener("app:navigate", resolve);
  // 예전 해시 주소(#/refund 등)는 새 주소로 바꿔서 연다
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#/")) go(location.hash, { replace: true });
  });
  // 거르기 · 탭처럼 화면이 주소만 고쳐 쓴 것(history.replaceState)도 돌아올 자리로 기억한다
  document.addEventListener("click", () => !pop && (popBase = currentPath()), true);
  const start = () => {
    if (location.hash.startsWith("#/")) history.replaceState(null, "", location.hash.slice(1));
    return resolve();
  };
  return { start, reload: resolve };
}
