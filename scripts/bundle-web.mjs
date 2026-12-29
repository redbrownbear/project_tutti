// 호스팅에 올릴 때 화면 파일을 묶고 줄인다(esbuild). 화면 코드는 그대로 Vanilla JS이고, 로컬 확인은 묶지 않은 원본으로도 된다.
// 왜: 묶지 않으면 첫 화면을 여는 데 파일 100개 가까이를 여섯 단계로 줄줄이 받고, 다시 올 때마다 바뀌었는지 전부 다시 묻는다.
//  - JS: 시작 코드 + 화면별 파일(routes.js의 lazy). 이름에 내용 해시가 들어가 브라우저 · CDN이 오래 저장해도 된다(firebase.json /assets).
//  - CSS: index.html에 적힌 순서 그대로 한 파일로.
//  - index.html: 설정(config.js)을 안에 넣고, 주소 · 언어 · 로그인 여부로 필요한 파일을 미리 받게 한다.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** esbuild가 아직 없으면(PC에서 손으로 배포할 때) scripts/package-lock.json대로 받는다 */
async function loadEsbuild() {
  try {
    return await import("esbuild");
  } catch {
    console.log("[build-hosting] esbuild를 받아요(npm ci --prefix scripts)");
    const r = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: here, stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) throw new Error("esbuild를 받지 못했어요. scripts 폴더에서 npm ci를 실행해 보세요.");
    return import("esbuild");
  }
}

const must = (html, re, to, what) => {
  const out = html.replace(re, to);
  if (out === html) throw new Error(`index.html에서 ${what}을(를) 찾지 못했어요.`);
  return out;
};

/** routes.js에서 화면 주소 → 화면 파일(js/ 기준). lazy(() => import("./pages/x.js")) 모양만 읽는다 */
export function routeFiles(source) {
  const named = Object.fromEntries([...source.matchAll(/const (\w+) = (?:\(\w+\) => )?lazy\(\(\) => import\("\.\/([^"]+)"\)/g)].map((m) => [m[1], m[2]]));
  const out = [];
  for (const line of source.split("\n")) {
    const p = /^\s*\{ path: "([^"]+)", page: (?:lazy\(\(\) => import\("\.\/([^"]+)"\)|(\w+))/.exec(line);
    if (!p) continue;
    const file = p[2] ?? named[p[3]];
    if (file) out.push({ path: p[1], file, auth: /\b(auth|teacher): true/.test(line) });
  }
  return out;
}

/**
 * 첫 화면에 필요한 파일을 main.js가 돌기 전에 미리 받게 하는 작은 스크립트(index.html 안).
 * 틀려도 화면은 그대로 열린다(미리 받기만 어긋난다). 언어 고르기는 js/shared/i18n.js, 로그인 여부는 js/session.js와 같은 값을 본다.
 */
function bootScript(d) {
  const g = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const add = (h) => {
    const l = document.createElement("link");
    l.rel = "modulepreload";
    l.crossOrigin = "anonymous";
    l.href = h;
    document.head.append(l);
  };
  const known = (l) => (d.langs[l] ? l : null);
  let lang = known(d.lang) || known(new URLSearchParams(location.search).get("lang")) || known(g("ll.lang"));
  if (!lang) {
    const mine = (navigator.languages || []).map((l) => l.slice(0, 2).toLowerCase());
    lang = mine.find(known) || (mine.length ? "en" : "ko");
  }
  add(d.langs[lang]);
  if (!d.routes) return;
  const signed = g("ll.signed");
  const cfg = window.APP_CONFIG;
  let p = location.pathname.replace(/(.)\/+$/, "$1");
  const find = (x) => d.routes.find((r) => new RegExp(r[0]).test(x));
  if (p === "/") p = signed !== "1" ? "/about" : /"status":"approved"/.test(g("ll.me")) ? "/pro" : "/find";
  let r = find(p);
  if (signed !== "1" && r && (r[2] || (cfg.requireLogin && !d.open.includes(p)))) r = find("/login");
  if (r) r[1].forEach((i) => add(d.files[i]));
  if (signed === "1") d.sdk.forEach(add);
}

/**
 * @param {{ root: string, src: string, out: string, base: string, config: string }} o
 *   src: 앱 폴더(apps/web), out: 만들 폴더(dist/hosting), base: 주소 앞부분("/" · "/admin/"), config: config.js 내용(환경 값까지 붙인 것)
 */
export async function bundleApp({ root, src, out, base, config }) {
  const esbuild = await loadEsbuild();
  const assets = path.join(out, "assets");
  await mkdir(assets, { recursive: true });
  let html = await readFile(path.join(src, "index.html"), "utf8");

  // JS: 원본도 최상위 await를 쓰므로 그걸 아는 브라우저(es2022)면 된다
  const js = await esbuild.build({
    absWorkingDir: root,
    entryPoints: [path.join(src, "js/main.js")],
    bundle: true,
    splitting: true,
    format: "esm",
    minify: true,
    target: "es2022",
    charset: "utf8",
    legalComments: "none",
    outdir: assets,
    entryNames: "[name]-[hash]",
    chunkNames: "[name]-[hash]",
    metafile: true,
    logLevel: "warning",
  });
  const outputs = js.metafile.outputs;
  const url = (o) => `${base}assets/${path.basename(o)}`;
  const rel = (f) => path.relative(root, path.join(src, "js", f)).replace(/\\/g, "/");
  const outOf = (f) => Object.keys(outputs).find((o) => outputs[o].entryPoint === rel(f));
  /** 그 파일과 그 파일이 곧바로 필요로 하는 파일들 */
  const withImports = (o, seen = new Set()) => {
    if (seen.has(o)) return seen;
    seen.add(o);
    for (const i of outputs[o].imports) if (i.kind === "import-statement" && !i.external) withImports(i.path, seen);
    return seen;
  };
  const main = outOf("main.js");
  const mainFiles = withImports(main);

  // CSS: 적힌 순서가 곧 우선순위라 그대로 이어 붙인다. /img 그림은 주소 그대로 둔다
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" \/>\s*/g)].filter((m) => m[1].startsWith(`${base}css/`));
  const css = await esbuild.build({
    stdin: { contents: sheets.map((m) => `@import "./${m[1].slice(base.length)}";`).join("\n"), resolveDir: src, loader: "css" },
    bundle: true,
    minify: true,
    charset: "utf8",
    legalComments: "none",
    external: ["/img/*", "/icons/*"],
    outdir: assets,
    entryNames: "style-[hash]",
    metafile: true,
    logLevel: "warning",
  });
  const cssUrl = url(Object.keys(css.metafile.outputs)[0]);

  const langs = Object.fromEntries(["ko", "en", "ja"].map((l) => [l, url(outOf(`shared/i18n/${l}.js`))]));
  const routesSrc = await readFile(path.join(src, "js/routes.js"), "utf8");
  const lazyRoutes = routeFiles(routesSrc);
  const fixedLang = /<html[^>]* data-lang="(\w+)"/.exec(html)?.[1] ?? null;
  const sdkBase = /FIREBASE_SDK = "([^"]+)"/.exec(await readFile(path.join(src, "js/shared/api/auth.js"), "utf8"))?.[1];
  const files = []; // 화면들이 같이 쓰는 파일이 많아 번호로 적는다
  const no = (u) => (files.includes(u) || files.push(u), files.indexOf(u));
  const boot = {
    lang: fixedLang,
    langs,
    sdk: sdkBase ? [`${sdkBase}/firebase-app.js`, `${sdkBase}/firebase-auth.js`] : [],
    ...(lazyRoutes.length
      ? {
          open: [...((await readFile(path.join(src, "js/main.js"), "utf8")).match(/OPEN_WITHOUT_LOGIN = new Set\(\[([^\]]*)\]/)?.[1].matchAll(/"([^"]+)"/g) ?? [])].map((m) => m[1]),
          routes: lazyRoutes.map((r) => [
            `^${r.path.replace(/:[a-zA-Z]+/g, "[^/]+")}$`,
            [...withImports(outOf(r.file))].filter((o) => !mainFiles.has(o)).map((o) => no(url(o))),
            ...(r.auth ? [1] : []),
          ]),
          files,
        }
      : {}),
  };
  const inline = (await esbuild.transform(`${config}\n;(${bootScript})(${JSON.stringify(boot)});`, { minify: true, charset: "utf8", target: "es2020" })).code.trim();
  if (inline.includes("</script")) throw new Error("설정 값에 </script가 들어 있어 index.html에 넣을 수 없어요.");

  // API 서버와는 화면이 돌기 전에 미리 연결해 둔다
  const api = [...config.matchAll(/apiBaseUrl"?:\s*"(https:\/\/[^"/]+)/g)].at(-1)?.[1];
  for (const m of sheets) html = html.replace(m[0], "");
  html = must(html, `<script src="${base}js/config.js"></script>`, "", "config.js");
  html = must(html, /\s*<script type="module" src="[^"]*js\/main\.js"><\/script>/, "", "main.js");
  // 글꼴 목록은 다른 서버(jsdelivr)에 있어, 그걸 기다리느라 화면이 늦지 않게 뒤에서 받는다(그동안은 기기 글꼴)
  html = html.replace(/<link rel="stylesheet" href="(https:[^"]+)" \/>/g, `<link rel="stylesheet" href="$1" media="print" onload="this.media='all'" />`);
  html = must(
    html,
    /\s*<\/head>/,
    () => `
    ${api ? `<link rel="preconnect" href="${api}" crossorigin />\n    ` : ""}<script data-config>${inline}</script>
    <link rel="stylesheet" href="${cssUrl}" />
    ${[...mainFiles].filter((o) => o !== main).map((o) => `<link rel="modulepreload" href="${url(o)}" />\n    `).join("")}<script type="module" src="${url(main)}"></script>
  </head>`,
    "</head>",
  );
  await writeFile(path.join(out, "index.html"), html);
  // 묶은 원본은 올리지 않는다
  for (const d of ["js", "css"]) await rm(path.join(out, d), { recursive: true, force: true });
  const size = (list) => Math.round(list.reduce((n, o) => n + (outputs[o]?.bytes ?? 0), 0) / 1024);
  console.log(`[build-hosting] ${base} 묶음: 시작 코드 ${size([...mainFiles])}KB(파일 ${mainFiles.size}개), 화면 파일 ${Object.keys(outputs).length - mainFiles.size}개`);
}
