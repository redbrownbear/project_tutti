import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAuthorizeUrl, readCallback } from "../js/api/oauth.js";

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}
const origin = "https://project-masters-dev.web.app";

function roundTrip(provider, next) {
  const storage = memoryStorage();
  const url = new URL(buildAuthorizeUrl(provider, `${provider}-client`, { origin, next, storage }));
  return { storage, url, state: url.searchParams.get("state") };
}

describe("oauth", () => {
  it("builds the Kakao authorize URL with our redirect URI and a random state", () => {
    const { url, state } = roundTrip("kakao", "/orders");
    assert.equal(url.origin + url.pathname, "https://kauth.kakao.com/oauth/authorize");
    assert.equal(url.searchParams.get("client_id"), "kakao-client");
    assert.equal(url.searchParams.get("redirect_uri"), `${origin}/oauth/kakao`);
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.match(state, /^[0-9a-f]{32}$/);
    assert.notEqual(roundTrip("kakao").state, state);
  });

  it("asks again for the account (Kakao) or consent (Naver) only when reprompt is set", () => {
    const storage = memoryStorage();
    const k = new URL(buildAuthorizeUrl("kakao", "c", { origin, storage, reprompt: true }));
    assert.equal(k.searchParams.get("prompt"), "select_account");
    const n = new URL(buildAuthorizeUrl("naver", "c", { origin, storage, reprompt: true }));
    assert.equal(n.searchParams.get("auth_type"), "reprompt");
    const plain = new URL(buildAuthorizeUrl("kakao", "c", { origin, storage }));
    assert.equal(plain.searchParams.get("prompt"), null);
  });

  it("builds the Naver authorize URL", () => {
    const { url } = roundTrip("naver");
    assert.equal(url.origin + url.pathname, "https://nid.naver.com/oauth2.0/authorize");
    assert.equal(url.searchParams.get("redirect_uri"), `${origin}/oauth/naver`);
  });

  it("reads a Kakao callback into the server body and clears the saved state", () => {
    const { storage, state } = roundTrip("kakao", "/orders");
    const r = readCallback({ origin, pathname: "/oauth/kakao", search: `?code=abc&state=${state}`, storage });
    assert.deepEqual(r, { provider: "kakao", next: "/orders", body: { code: "abc", redirectUri: `${origin}/oauth/kakao` } });
    // 같은 응답을 다시 쓰면 거절
    assert.ok(readCallback({ origin, pathname: "/oauth/kakao", search: `?code=abc&state=${state}`, storage }).error);
  });

  it("reads a Naver callback with state", () => {
    const { storage, state } = roundTrip("naver");
    const r = readCallback({ origin, pathname: "/oauth/naver", search: `?code=c&state=${state}`, storage });
    assert.deepEqual(r.body, { code: "c", state });
  });

  it("rejects a wrong state, another provider, and a user cancel", () => {
    let { storage } = roundTrip("kakao");
    assert.ok(readCallback({ origin, pathname: "/oauth/kakao", search: "?code=a&state=forged", storage }).error);
    ({ storage } = roundTrip("kakao"));
    const s = JSON.parse(storage.getItem("oauth.pending")).state;
    assert.ok(readCallback({ origin, pathname: "/oauth/naver", search: `?code=a&state=${s}`, storage }).error);
    ({ storage } = roundTrip("naver"));
    assert.equal(readCallback({ origin, pathname: "/oauth/naver", search: "?error=access_denied", storage }).error, "로그인을 취소했어요.");
  });

  it("ignores other paths and unsafe next values", () => {
    assert.equal(readCallback({ origin, pathname: "/", search: "", storage: memoryStorage() }), null);
    const storage = memoryStorage();
    storage.setItem("oauth.pending", JSON.stringify({ provider: "kakao", state: "s", next: "//evil.example" }));
    assert.equal(readCallback({ origin, pathname: "/oauth/kakao", search: "?code=a&state=s", storage }).next, "/");
  });
});
