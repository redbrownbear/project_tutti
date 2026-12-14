// 다국어 문구 테이블(i18n/strings.csv)과 화면 코드가 맞는지
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const { compile, parseCsv, TABLE } = await import(pathToFileURL(path.join(root, "scripts/build-i18n.mjs")).href);

async function files(dir, ext) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(full, ext)));
    else if (full.endsWith(ext)) out.push(full);
  }
  return out;
}

describe("i18n", () => {
  it("parses quoted cells, commas, newlines and an Excel BOM", () => {
    assert.deepEqual(parseCsv('﻿key,ko\r\na.b,"쉼표, ""따옴표""\n줄바꿈"\n\n'), [
      ["key", "ko"],
      ["a.b", '쉼표, "따옴표"\n줄바꿈'],
    ]);
  });

  it("fills blanks with Korean and flags bad rows", () => {
    const ok = compile("key,ko,en,note\na.x,{n}원,,\na.y,안녕,Hi,\n");
    assert.equal(ok.dict.en["a.x"], "{n}원");
    assert.equal(ok.missing.en, 1);
    assert.deepEqual(ok.problems, []);
    const bad = compile("key,ko,en,note\na.x,가,{oops},\na.x,나,b,\nBad Key,다,c,\na.z,{w}를,{v},{v}는 조사 없는 이름\n");
    assert.equal(bad.problems.length, 3);
  });

  it("generated files are up to date with the table", () => {
    execFileSync(process.execPath, [path.join(root, "scripts/build-i18n.mjs"), "--check"], { stdio: "pipe" });
  });

  it("every key used in web, admin and app code is in the table", async () => {
    const { dict } = compile(await readFile(TABLE, "utf8"));
    const known = new Set(Object.keys(dict.ko));
    const missing = [];
    const scan = [
      ...(await files(path.join(root, "apps/web/js"), ".js")),
      ...(await files(path.join(root, "apps/admin/js"), ".js")),
      ...(await files(path.join(root, "apps/shared/js"), ".js")),
    ].filter((f) => !f.includes(`${path.sep}i18n${path.sep}`));
    for (const f of scan) {
      for (const m of (await readFile(f, "utf8")).matchAll(/\b(?:t|tr)\(\s*"([a-z0-9_]+(?:\.[a-z0-9_]+)+)"/g)) if (!known.has(m[1])) missing.push(`${path.relative(root, f)}: ${m[1]}`);
    }
    for (const f of await files(path.join(root, "apps/mobile/lib"), ".dart")) {
      for (const m of (await readFile(f, "utf8")).matchAll(/\btr\(\s*'([a-z0-9_]+(?:\.[a-z0-9_]+)+)'/g)) if (!known.has(m[1])) missing.push(`${path.relative(root, f)}: ${m[1]}`);
    }
    assert.deepEqual(missing, []);
  });

  it("t() fills placeholders and shows the key when it is missing", async () => {
    globalThis.localStorage = { getItem: () => "en", setItem() {} };
    const { t, lang } = await import(pathToFileURL(path.join(root, "apps/shared/js/i18n.js")).href + "?en");
    assert.equal(lang, "en");
    assert.equal(t("common.won", { n: "50,000" }), "₩50,000");
    assert.equal(t("home.teacher_count", { n: 1 }), "1 teacher");
    assert.equal(t("home.teacher_count", { n: 3 }), "3 teachers");
    const warn = console.warn;
    console.warn = () => {};
    assert.equal(t("no.such_key"), "no.such_key");
    console.warn = warn;
    delete globalThis.localStorage;
  });
});
