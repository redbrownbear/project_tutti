import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError, createApiClient, notReady } from "../js/api/client.js";

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(url, init);
    const { status = 200, body } = next;
    return new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  return { fn, calls };
}

describe("api client", () => {
  it("joins the base URL, drops empty query values and sends the token", async () => {
    const f = fakeFetch([{ body: { ok: true } }]);
    const api = createApiClient({ baseUrl: "https://api.test/", getIdToken: async () => "tok", fetchImpl: f.fn });
    assert.deepEqual(await api.get("/experts", { query: { categoryId: "c1", cursor: undefined, limit: 20 } }), { ok: true });
    assert.equal(f.calls[0].url, "https://api.test/experts?categoryId=c1&limit=20");
    assert.equal(f.calls[0].init.headers.authorization, "Bearer tok");
    assert.equal(f.calls[0].init.method, "GET");
  });

  it("does not send a token to public endpoints", async () => {
    const f = fakeFetch([{ body: {} }]);
    let asked = false;
    const api = createApiClient({ baseUrl: "https://api.test", getIdToken: async () => ((asked = true), "tok"), fetchImpl: f.fn });
    await api.get("/categories", { auth: false });
    assert.equal(f.calls[0].init.headers.authorization, undefined);
    assert.equal(asked, false);
  });

  it("sends JSON bodies", async () => {
    const f = fakeFetch([{ status: 201, body: { order: { id: "o1" } } }]);
    const api = createApiClient({ baseUrl: "https://api.test", fetchImpl: f.fn });
    await api.post("/orders", { serviceId: "s1" });
    assert.equal(f.calls[0].init.body, JSON.stringify({ serviceId: "s1" }));
    assert.equal(f.calls[0].init.headers["content-type"], "application/json");
  });

  it("returns null for 204", async () => {
    const f = fakeFetch([{ status: 204 }]);
    const api = createApiClient({ baseUrl: "https://api.test", fetchImpl: f.fn });
    assert.equal(await api.delete("/comments/1"), null);
  });

  it("turns server errors into ApiError with code and message", async () => {
    const f = fakeFetch([{ status: 409, body: { error: { code: "order.invalid_transition", message: "안 돼요" } } }]);
    const api = createApiClient({ baseUrl: "https://api.test", fetchImpl: f.fn });
    await assert.rejects(api.post("/orders/1/cancel", {}), (e) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.status, 409);
      assert.equal(e.code, "order.invalid_transition");
      assert.equal(e.message, "안 돼요");
      return true;
    });
  });

  it("handles non-JSON error bodies", async () => {
    const f = fakeFetch([{ status: 502, body: "<html>bad gateway</html>" }]);
    const api = createApiClient({ baseUrl: "https://api.test", fetchImpl: f.fn });
    await assert.rejects(api.get("/x"), (e) => e.status === 502 && e.code === "http_502");
  });

  it("refreshes the token once on 401, then reports unauthorized", async () => {
    const tokens = [];
    let unauthorized = 0;
    const f = fakeFetch([{ status: 401, body: {} }, { status: 200, body: { ok: 1 } }]);
    const api = createApiClient({
      baseUrl: "https://api.test",
      getIdToken: async (force) => (tokens.push(force), force ? "fresh" : "old"),
      onUnauthorized: () => unauthorized++,
      fetchImpl: f.fn,
    });
    assert.deepEqual(await api.get("/auth/me"), { ok: 1 });
    assert.deepEqual(tokens, [false, true]);
    assert.equal(f.calls[1].init.headers.authorization, "Bearer fresh");
    assert.equal(unauthorized, 0);

    const g = fakeFetch([{ status: 401, body: {} }, { status: 401, body: { error: { code: "auth.unauthorized", message: "로그인" } } }]);
    const api2 = createApiClient({ baseUrl: "https://api.test", getIdToken: async () => "t", onUnauthorized: () => unauthorized++, fetchImpl: g.fn });
    await assert.rejects(api2.get("/auth/me"), (e) => e.status === 401);
    assert.equal(unauthorized, 1);
  });

  it("reports network failures and timeouts as status 0", async () => {
    const f = fakeFetch([new TypeError("fetch failed")]);
    const api = createApiClient({ baseUrl: "https://api.test", fetchImpl: f.fn });
    await assert.rejects(api.get("/x"), (e) => e.status === 0 && e.code === "network");

    const slow = (_url, init) =>
      new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
    const api2 = createApiClient({ baseUrl: "https://api.test", fetchImpl: slow, timeoutMs: 20 });
    await assert.rejects(api2.get("/x"), (e) => e.code === "timeout");
  });

  it("refuses to call without a base URL", async () => {
    const api = createApiClient({ baseUrl: "" });
    await assert.rejects(api.get("/x"), (e) => e.code === "config.missing_base_url");
  });

  it("marks endpoints the server does not have yet", async () => {
    await assert.rejects(notReady("알림함")(), (e) => e.code === "api.not_ready" && e.message.includes("알림함"));
  });
});
