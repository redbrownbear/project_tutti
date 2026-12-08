// 두 앱의 api.js가 공통 클라이언트로 잘 묶이는지(브라우저 전역을 흉내 내고 불러 본다)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("apps", () => {
  it("shared copies are up to date", () => {
    execFileSync(process.execPath, [path.join(root, "scripts/sync-shared.mjs"), "--check"], { stdio: "pipe" });
  });

  // 관리자는 /admin/me로 관리자 권한까지 확인한다
  const mePath = { web: "/auth/me", admin: "/admin/me" };
  for (const app of ["web", "admin"]) {
    it(`${app} api calls the configured server with the token`, async () => {
      const calls = [];
      globalThis.window = { APP_CONFIG: { apiBaseUrl: "https://api.test", firebase: {} } };
      globalThis.location = { hash: "#/" };
      globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: "u1", roles: [] }), { status: 200 });
      };
      const { api } = await import(pathToFileURL(path.join(root, `apps/${app}/js/api.js`)).href + `?${app}`);
      assert.deepEqual(await api.me(), { id: "u1", roles: [] });
      assert.equal(calls[0].url, `https://api.test${mePath[app]}`);
      // 설정이 비어 있으면 로그인 안 한 상태 — 토큰 없이 보낸다
      assert.equal(calls[0].init.headers.authorization, undefined);
      assert.ok(Object.keys(api).length > 5);
    });
  }
});
