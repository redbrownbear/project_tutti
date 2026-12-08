// API 호출. 로그인 뒤에는 Firebase ID 토큰을 Authorization 헤더로 보낸다 — 서버는 이 토큰만 믿는다.

let getIdToken = async () => null;

/** 로그인 연결이 생기면 토큰을 꺼내는 함수를 넣는다. */
export function setTokenProvider(fn) {
  getIdToken = fn;
}

export async function api(path, { method = "GET", body } = {}) {
  const base = window.APP_CONFIG?.apiBaseUrl;
  if (!base) throw new Error("API 주소가 설정되지 않았어요 (js/config.js의 apiBaseUrl).");
  const headers = { "content-type": "application/json" };
  const token = await getIdToken();
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message ?? `요청에 실패했어요 (${res.status}).`);
  return data;
}
