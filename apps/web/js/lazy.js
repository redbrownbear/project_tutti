// 화면 코드를 필요할 때 받는다(routes.js).
const RELOADED = "ll.chunk-reload";

/**
 * 새 배포가 나가면 예전 화면 코드 파일은 없어진다. 열어 둔 탭에서 다른 화면으로 가다 못 받으면 한 번만 새로 고쳐 새 코드로 연다.
 * (주소는 이미 갈 화면으로 바뀌어 있어 새로 고치면 그 화면이 열린다)
 */
async function reloadOnce(err) {
  // '없음(404)'이 브라우저에 저장돼 있으면 되돌린 배포에서도 계속 못 받으니 한 번 새로 물어 지운다
  const url = /https?:\/\/\S+\.js/.exec(err?.message ?? "")?.[0];
  if (url) await fetch(url, { cache: "reload" }).catch(() => {});
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < 30_000) return false;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    return false; // 저장소를 못 쓰면 끝없이 새로 고칠 수 있어 하지 않는다
  }
  location.reload();
  return true;
}

/**
 * 라우터에 넘길 화면. load는 () => import("./pages/x.js") 모양 그대로 쓴다(배포 때 파일을 나누는 기준).
 * @param {() => Promise<any>} load
 * @param {(mod: any) => (el: HTMLElement, ctx: any) => any} pick
 */
export function lazy(load, pick) {
  const page = async (el, ctx) => {
    let mod;
    try {
      mod = await load();
    } catch (err) {
      if (await reloadOnce(err)) return;
      throw err;
    }
    // 받는 사이 다른 화면으로 갔으면 그리지 않는다
    if (ctx?.isCurrent && !ctx.isCurrent()) return;
    return pick(mod)(el, ctx);
  };
  page.load = load;
  return page;
}
