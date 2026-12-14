// 호스팅에 올릴 폴더(dist/hosting)를 만든다: 웹(apps/web)을 그대로, 관리자(apps/admin)는 /admin 아래로.
// 관리자를 같은 도메인의 /admin 경로로 열기 위해서다(예: https://lesson-link.co/admin).
// firebase.json의 predeploy가 배포 직전에 부른다. 로컬 확인 전에도 직접 실행한다.
//
// 환경(DEV / LIVE): APP_ENV=dev|live, 없으면 배포 대상 프로젝트(GCLOUD_PROJECT)로 고른다. 기본은 dev.
//  - live: scripts/hosting-env.mjs의 LIVE 값(Firebase · API 주소)을 config.js 끝에 덧붙인다. 빈 값이 있으면 멈춘다.
//  - dev: 검색 차단(robots.txt Disallow, <meta name="robots" content="noindex,nofollow">), 로그인부터(requireLogin),
//         closedHosts(예: lesson-link.co)로 들어오면 /closed.html('준비 중')로 보낸다.
import { appendFile, cp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { emptyPaths, hostingEnvs, pickHostingEnv } from "./hosting-env.mjs";

const CLOSED_PAGE = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex,nofollow" /><title>Lesson Link</title><link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1a1814;color:#f4efe6;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;text-align:center}
b{display:block;font:500 34px/1.2 Georgia,serif;letter-spacing:.02em;margin-bottom:18px}p{margin:6px 0;color:#cfc6b6;font-size:15px}</style></head>
<body><main><b>Lesson Link</b><p>서비스를 준비하고 있어요. 곧 찾아올게요.</p><p>We're getting ready. See you soon.</p><p>準備中です。もうしばらくお待ちください。</p></main></body></html>
`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist/hosting");
const skip = (src) => !path.basename(src).startsWith(".");

const envName = pickHostingEnv();
const env = hostingEnvs[envName];
if (env.overrides) {
  const empty = emptyPaths(env.overrides);
  if (empty.length) {
    throw new Error(`${envName} 설정이 비어 있어요(scripts/hosting-env.mjs): ${empty.join(", ")}`);
  }
}

await rm(out, { recursive: true, force: true });
await cp(path.join(root, "apps/web"), out, { recursive: true, filter: skip });
await cp(path.join(root, "apps/admin"), path.join(out, "admin"), { recursive: true, filter: skip });

// 환경 표시 + 환경별 값 덧붙이기(config.js가 window.APP_CONFIG를 만든 뒤에 실행된다)
for (const [dir, isWeb] of [[out, true], [path.join(out, "admin"), false]]) {
  const extra = { env: envName, requireLogin: env.requireLogin === true };
  if (env.overrides) {
    const { webVapidKey, firebase, ...rest } = env.overrides;
    Object.assign(extra, rest, { firebase: isWeb ? { ...firebase, vapidKey: webVapidKey } : firebase });
  }
  await appendFile(
    path.join(dir, "js/config.js"),
    `\n// build-hosting.mjs가 덧붙임(${envName})\nObject.assign(window.APP_CONFIG, ${JSON.stringify(extra)});\n`,
  );
}

// 검색 노출: dev는 막고, live는 index.html 설정 그대로
const indexHtml = path.join(out, "index.html");
if (!env.index) {
  const html = await readFile(indexHtml, "utf8");
  const blocked = html.replace(/<meta name="robots" content="[^"]*"\s*\/?>/, '<meta name="robots" content="noindex,nofollow" />');
  if (blocked === html) throw new Error("index.html에서 robots meta를 찾지 못했어요.");
  await writeFile(indexHtml, blocked);
  await writeFile(path.join(out, "robots.txt"), "User-agent: *\nDisallow: /\n");
}

// 닫은 주소: 웹 · 관리자 첫 화면 맨 앞에서 /closed.html로 보낸다(다른 스크립트가 돌기 전에)
if (env.closedHosts?.length) {
  const hosts = JSON.stringify(env.closedHosts);
  const guard = `<script>if(${hosts}.includes(location.hostname))location.replace("/closed.html");</script>`;
  for (const file of [indexHtml, path.join(out, "admin/index.html")]) {
    const html = await readFile(file, "utf8");
    const guarded = html.replace(/<head>/, `<head>\n    ${guard}`);
    if (guarded === html) throw new Error(`${path.relative(root, file)}에서 <head>를 찾지 못했어요.`);
    await writeFile(file, guarded);
  }
  await writeFile(path.join(out, "closed.html"), CLOSED_PAGE);
}

console.log(`호스팅 폴더 만듦: ${path.relative(root, out)} (환경 ${envName}, 관리자는 /admin)`);

