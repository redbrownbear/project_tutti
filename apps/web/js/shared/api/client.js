// 웹 · 관리자 공통 API 클라이언트. 원본은 apps/shared/js — 앱 폴더의 js/shared는 scripts/sync-shared.mjs가 복사한 것이니 직접 고치지 않는다.
import { t } from "../i18n.js";
// 서버는 Authorization의 Firebase ID 토큰만 믿는다. 클라이언트가 보내는 사용자 id로는 아무것도 정하지 않는다.

/** 서버 오류 `{ error: { code, message } }`, 또는 네트워크 · 시간 초과 · 설정 문제. status 0은 서버에 닿지 못한 것. */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_TIMEOUT_MS = 15000;

function joinUrl(baseUrl, path, query) {
  const url = `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/**
 * @param {object} opts
 * @param {string} opts.baseUrl API 주소(예: https://api.example.com)
 * @param {(forceRefresh?: boolean) => Promise<string|null>} [opts.getIdToken] 로그인 안 했으면 null
 * @param {() => void} [opts.onUnauthorized] 토큰을 새로 받아도 401이면 부른다(로그인 화면으로 보내기 등)
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {number} [opts.timeoutMs]
 */
export function createApiClient({
  baseUrl,
  getIdToken = async () => null,
  onUnauthorized = () => {},
  fetchImpl = (...args) => fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  async function send(method, url, body, token, signal) {
    const headers = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new ApiError(0, "timeout", t("common.timeout"))), timeoutMs);
    const onAbort = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.reason instanceof ApiError) throw controller.signal.reason;
      if (signal?.aborted) throw err;
      throw new ApiError(0, "network", t("common.network"));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async function parse(res) {
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (res.ok) return data;
    const code = data?.error?.code ?? `http_${res.status}`;
    const message = data?.error?.message ?? t("common.request_failed", { status: res.status });
    throw new ApiError(res.status, code, message);
  }

  /**
   * @param {string} method
   * @param {string} path
   * @param {{ body?: unknown, query?: Record<string, unknown>, auth?: boolean, signal?: AbortSignal, blob?: boolean }} [opts]
   *   auth: false면 토큰을 붙이지 않는다(공개 API). blob: true면 성공한 응답을 파일 내용(Blob)으로 돌려준다.
   */
  async function request(method, path, { body, query, auth = true, signal, blob = false } = {}) {
    if (!baseUrl) throw new ApiError(0, "config.missing_base_url", "API 주소가 설정되지 않았어요 (js/config.js의 apiBaseUrl).");
    const url = joinUrl(baseUrl, path, query);
    const token = auth ? await getIdToken(false) : null;
    let res = await send(method, url, body, token, signal);
    if (res.status === 401 && token) {
      // 토큰이 막 만료됐을 수 있어 한 번만 새로 받아 다시 보낸다
      const fresh = await getIdToken(true);
      if (fresh) res = await send(method, url, body, fresh, signal);
      if (res.status === 401) onUnauthorized();
    } else if (res.status === 401 && auth) {
      onUnauthorized();
    }
    return blob && res.ok ? res.blob() : parse(res);
  }

  return {
    request,
    get: (path, opts) => request("GET", path, opts),
    post: (path, body, opts) => request("POST", path, { ...opts, body }),
    put: (path, body, opts) => request("PUT", path, { ...opts, body }),
    patch: (path, body, opts) => request("PATCH", path, { ...opts, body }),
    delete: (path, opts) => request("DELETE", path, opts),
  };
}

/** 아직 서버에 없는 API. 화면은 이 오류로 '준비 중'을 보여 준다. */
export function notReady(name) {
  return async () => {
    throw new ApiError(0, "api.not_ready", `아직 준비 중인 기능이에요 (${name}).`);
  };
}
