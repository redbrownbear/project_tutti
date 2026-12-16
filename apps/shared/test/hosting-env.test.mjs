// 호스팅 환경(DEV / LIVE) 고르기 — scripts/hosting-env.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyPaths, hostingEnvs, pickHostingEnv } from "../../../scripts/hosting-env.mjs";

test("LIVE는 공개 전까지 검색 차단(네이버 검수 동안은 화면만 임시로 열림)", () => {
  assert.equal(hostingEnvs.live.index, false);
});

test("APP_ENV · 배포 대상 프로젝트로 환경을 고른다", () => {
  assert.equal(pickHostingEnv({}), "dev");
  assert.equal(pickHostingEnv({ APP_ENV: "live" }), "live");
  assert.equal(pickHostingEnv({ GCLOUD_PROJECT: "project-masters-live" }), "live");
  assert.equal(pickHostingEnv({ GCLOUD_PROJECT: "project-masters-dev" }), "dev");
});

test("어긋나거나 모르는 값이면 멈춘다", () => {
  assert.throws(() => pickHostingEnv({ APP_ENV: "live", GCLOUD_PROJECT: "project-masters-dev" }));
  assert.throws(() => pickHostingEnv({ GCLOUD_PROJECT: "projecterrand" }));
  assert.throws(() => pickHostingEnv({ APP_ENV: "prod" }));
});

test("빈 설정 값을 찾는다", () => {
  assert.deepEqual(emptyPaths({ a: "x", b: "", c: { d: "", e: "y" } }), ["b", "c.d"]);
});
