// apps/shared/js를 apps/web/js/shared, apps/admin/js/shared로 복사한다(Hosting은 앱 폴더만 올리기 때문).
// --check: 복사본이 원본과 다르면 실패(테스트 · 커밋 전 확인용).
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "apps/shared/js");
const targets = ["apps/web/js/shared", "apps/admin/js/shared"].map((p) => path.join(root, p));
const check = process.argv.includes("--check");

async function files(dir, base = dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(full, base)));
    else out.push(path.relative(base, full));
  }
  return out;
}

let stale = 0;
for (const rel of await files(src)) {
  const content = await readFile(path.join(src, rel), "utf8");
  for (const target of targets) {
    const dest = path.join(target, rel);
    const current = await readFile(dest, "utf8").catch(() => null);
    if (current === content) continue;
    if (check) {
      console.error(`다름: ${path.relative(root, dest)}`);
      stale++;
    } else {
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, content);
      console.log(`복사: ${path.relative(root, dest)}`);
    }
  }
}
if (check && stale) {
  console.error("node scripts/sync-shared.mjs 로 다시 복사하세요.");
  process.exit(1);
}
