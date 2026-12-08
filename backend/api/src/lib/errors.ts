/** 클라이언트에 그대로 돌려줄 오류. app.onError가 { error: { code, message } }로 바꾼다. */
export class ApiError extends Error {
  constructor(
    readonly status: 400 | 402 | 403 | 404 | 409 | 410 | 429 | 502 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
