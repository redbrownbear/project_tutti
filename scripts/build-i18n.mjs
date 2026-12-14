// 다국어 문구 테이블(i18n/strings.csv) → 웹 · 앱이 읽는 파일을 만든다.
//   웹(원본): apps/shared/js/i18n/<언어>.js  — sync-shared.mjs가 apps/web · apps/admin의 js/shared로 복사
//   앱:       apps/mobile/lib/core/i18n/strings.g.dart
// 테이블 열: key, ko, en, …(언어 추가는 열만 늘리면 된다), note(번역 참고 메모 — 파일에는 안 들어감)
// 빈 칸은 기본 언어(ko) 문구로 채운다(화면에 키가 보이지 않게). --check에서 빈 칸 수를 알려 준다.
// --check: 만든 파일이 테이블과 다르거나, 키가 겹치거나, 번역에 기본 언어에 없는 {자리표시}가 있으면 실패(테스트 · 커밋 전 확인용).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TABLE = path.join(root, "i18n/strings.csv");
export const BASE = "ko";
const EMPTY = "<empty>";
// 서버에 한국어로 저장된 값(분야 · 악기 이름, 시 · 도, 전문 분야 태그 등)을 화면에서만 바꿔 보여 줄 때 쓰는 줄.
// 이 접두사로 시작하는 키는 한국어 문구 → 그 언어 문구 표(data)로도 나간다(웹 td() · 앱 trData()).
// 같은 한국어가 여러 줄이면 번역도 같아야 한다(다르면 --check 실패).
export const DATA_PREFIXES = ["data.", "region."];

/** RFC 4180 CSV(따옴표 · 줄바꿈 · 엑셀 BOM 허용) → 문자열 배열의 배열 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

const holes = (s) => new Set([...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
// 번역 문구의 {자리표시}는 기본 언어 문구(또는 note 열에 적어 둔 자리)에 있는 것만 쓸 수 있다.
// 한국어 조사용 자리처럼 어떤 언어에서 안 쓰는 건 빼도 된다.
const unknownHoles = (v, allowed) => [...holes(v)].filter((h) => !allowed.has(h));

/** 테이블 → { langs, dict: {lang: {key: text}}, problems, missing: {lang: count} } */
export function compile(text) {
  const [head, ...body] = parseCsv(text);
  const col = (name) => head.indexOf(name);
  if (col("key") !== 0 || col(BASE) < 0) throw new Error(`첫 줄은 key,${BASE},… 이어야 해요`);
  const langs = head.filter((h, i) => i > 0 && h !== "note" && h.trim() !== "");
  const dict = Object.fromEntries(langs.map((l) => [l, {}]));
  const missing = Object.fromEntries(langs.map((l) => [l, 0]));
  const problems = [];
  const seen = new Set();
  body.forEach((r, n) => {
    const line = n + 2;
    const key = r[0].trim();
    if (!key || key.startsWith("#")) return;
    if (!/^[a-z0-9_]+(\.[a-z0-9_]+)+$/.test(key)) problems.push(`${line}줄: 키 모양이 이상해요(${key}) — 소문자 · 숫자 · _ 를 점으로 이어 주세요`);
    if (seen.has(key)) problems.push(`${line}줄: 키가 겹쳐요(${key})`);
    seen.add(key);
    const base = r[col(BASE)] ?? "";
    if (!base) problems.push(`${line}줄: ${BASE} 문구가 비었어요(${key})`);
    const allowed = new Set([...holes(base), ...(col("note") >= 0 ? holes(r[col("note")] ?? "") : [])]);
    for (const l of langs) {
      const v = r[head.indexOf(l)] ?? "";
      if (!v) missing[l]++;
      else if (unknownHoles(v, allowed).length) problems.push(`${line}줄: ${l}에 ${BASE}에 없는 {${unknownHoles(v, allowed).join("}, {")}}가 있어요(${key})`);
      // 그 언어에서 일부러 아무 글자도 안 보이게 할 때는 <empty>라고 쓴다(빈 칸은 '번역 안 됨'이라 한국어로 채워진다)
      dict[l][key] = v === EMPTY ? "" : v || base;
    }
  });
  // 서버 값 표: 한국어 → 언어별 문구
  const data = Object.fromEntries(langs.map((l) => [l, {}]));
  for (const [key, base] of Object.entries(dict[BASE] ?? {})) {
    if (!DATA_PREFIXES.some((p) => key.startsWith(p))) continue;
    for (const l of langs) {
      if (l === BASE) continue;
      const prev = data[l][base];
      if (prev != null && prev !== dict[l][key]) problems.push(`서버 값 번역이 달라요: ${base} → ${prev} / ${dict[l][key]} (${l}, ${key})`);
      data[l][base] = dict[l][key];
    }
  }
  return { langs, dict, data, problems, missing };
}

const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const dartStr = (s) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\$/g, "\\$").replace(/\n/g, "\\n")}'`;

export function outputs({ langs, dict, data }) {
  const files = {};
  for (const l of langs) {
    files[`apps/shared/js/i18n/${l}.js`] =
      `// 자동 생성 — 고치지 마세요. 원본: i18n/strings.csv → node scripts/build-i18n.mjs\nexport default ${JSON.stringify(sortKeys(dict[l]), null, 1)};\n` +
      `// 서버에 한국어로 저장된 값 → 이 언어 문구(td())\nexport const data = ${JSON.stringify(sortKeys(data[l]), null, 1)};\n`;
  }
  const dart = [
    "// 자동 생성 — 고치지 마세요. 원본: i18n/strings.csv → node scripts/build-i18n.mjs",
    "// ignore_for_file: lines_longer_than_80_chars",
    "",
    `const kLangs = <String>[${langs.map(dartStr).join(", ")}];`,
    "",
    "const kStrings = <String, Map<String, String>>{",
    ...langs.flatMap((l) => [`  ${dartStr(l)}: {`, ...Object.entries(sortKeys(dict[l])).map(([k, v]) => `    ${dartStr(k)}: ${dartStr(v)},`), "  },"]),
    "};",
    "",
    "/// 서버에 한국어로 저장된 값 → 언어별 문구(trData())",
    "const kData = <String, Map<String, String>>{",
    ...langs.filter((l) => l !== BASE).flatMap((l) => [`  ${dartStr(l)}: {`, ...Object.entries(sortKeys(data[l])).map(([k, v]) => `    ${dartStr(k)}: ${dartStr(v)},`), "  },"]),
    "};",
    "",
  ].join("\n");
  files["apps/mobile/lib/core/i18n/strings.g.dart"] = dart;
  return files;
}

async function main() {
  const check = process.argv.includes("--check");
  const compiled = compile(await readFile(TABLE, "utf8"));
  if (compiled.problems.length) {
    console.error(compiled.problems.join("\n"));
    process.exit(1);
  }
  let stale = 0;
  for (const [rel, content] of Object.entries(outputs(compiled))) {
    const dest = path.join(root, rel);
    const current = await readFile(dest, "utf8").catch(() => null);
    if (current === content) continue;
    if (check) {
      console.error(`다름: ${rel}`);
      stale++;
    } else {
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, content);
      console.log(`만듦: ${rel}`);
    }
  }
  const keys = Object.keys(compiled.dict[BASE]).length;
  const gaps = compiled.langs.filter((l) => compiled.missing[l]).map((l) => `${l} ${compiled.missing[l]}개`);
  console.log(`문구 ${keys}개 · 언어 ${compiled.langs.join(", ")}${gaps.length ? ` · 번역 빈 칸: ${gaps.join(", ")}(${BASE} 문구로 보여요)` : ""}`);
  if (check && stale) {
    console.error("node scripts/build-i18n.mjs 로 다시 만들고, node scripts/sync-shared.mjs 로 복사하세요.");
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
