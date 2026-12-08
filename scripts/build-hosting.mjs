// 호스팅에 올릴 폴더(dist/hosting)를 만든다: 웹(apps/web)을 그대로, 관리자(apps/admin)는 /admin 아래로.
// 관리자를 같은 도메인의 /admin 경로로 열기 위해서다(예: https://lesson-link.co/admin).
// firebase.json의 predeploy가 배포 직전에 부른다. 로컬 확인 전에도 직접 실행한다.
import { cp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist/hosting");
const skip = (src) => !path.basename(src).startsWith(".");

await rm(out, { recursive: true, force: true });
await cp(path.join(root, "apps/web"), out, { recursive: true, filter: skip });
await cp(path.join(root, "apps/admin"), path.join(out, "admin"), { recursive: true, filter: skip });
console.log(`호스팅 폴더 만듦: ${path.relative(root, out)} (관리자는 /admin)`);
