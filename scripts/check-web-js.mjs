#!/usr/bin/env node
// 웹 · 관리자 · 공용 JS에서 '없는 이름'을 찾는다: 가져오지 않고 쓴 이름, 다른 파일에 없는 것을 가져온 것.
// 배포할 때 화면 JS를 묶기는 하지만(bundle-web.mjs) 없는 이름은 잡아내지 못해서, 이런 실수는 그 화면을 열 때에야 터진다
// (2026-12-27 가져오기 정리 때 선생님 가입 화면이 이렇게 멈췄다). 배포 전에 여기서 막는다.
//   node scripts/check-web-js.mjs
// TypeScript 컴파일러의 JS 검사를 빌려 쓰되, 이름 관련 오류만 본다(타입 오류는 보지 않는다).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// TS2304 없는 이름 · TS2552 없는 이름(비슷한 이름 있음) · TS2305/TS2614/TS2724 없는 것을 가져옴 · TS2307 없는 파일을 가져옴
const CODES = /error TS(2304|2552|2305|2614|2724|2307):/;

function jsFiles(dir, skip) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!skip.includes(name)) out.push(...jsFiles(p, skip));
    } else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}

// apps/web/js/shared · apps/admin/js/shared는 apps/shared/js의 복사본이라 원본만 본다
const files = [...jsFiles(join(root, "apps/web/js"), ["shared"]), ...jsFiles(join(root, "apps/admin/js"), ["shared"]), ...jsFiles(join(root, "apps/shared/js"), [])];

const local = join(root, "backend/api/node_modules/.bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
const args = ["--allowJs", "--checkJs", "--noEmit", "--target", "es2022", "--module", "esnext", "--moduleResolution", "bundler", "--lib", "es2023,dom,dom.iterable", "--skipLibCheck", ...files];
const run = existsSync(local)
  ? spawnSync(local, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32" })
  : spawnSync("npx", ["--yes", "-p", "typescript@7", "tsc", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32" });
if (run.error) {
  console.error("TypeScript 컴파일러를 실행하지 못했어요:", run.error.message);
  process.exit(2);
}
// https:// 로 가져오는 Firebase SDK는 로컬에 없으니 뺀다
const bad = `${run.stdout}\n${run.stderr}`
  .split("\n")
  .filter((l) => CODES.test(l) && !/'https:\/\//.test(l))
  .map((l) => relative(root, l.trim()).replace(/\\/g, "/"));
if (bad.length) {
  console.error(`없는 이름을 쓰는 곳 ${bad.length}곳:`);
  for (const l of bad) console.error("  " + l);
  process.exit(1);
}
console.log(`화면 JS ${files.length}개 · 없는 이름 없음`);
