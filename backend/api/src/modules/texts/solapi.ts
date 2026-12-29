/**
 * 솔라피(알림톡 · 문자) 서버 클라이언트. 규격: https://solapi.com/developers/api/messages , /messages-ata
 * 인증은 HMAC-SHA256(날짜 + salt). 알림톡이 안 가면(카카오톡 없음 · 차단 등) 솔라피가 같은 내용을 문자로 대신 보낸다(from이 등록된 발신번호일 때).
 * 멱등 키가 없다 → 응답을 못 받으면 '모름'으로 두고 다시 보내지 않는다.
 */
import { createHmac, randomBytes } from 'node:crypto';

export type TextRequest = {
  to: string;
  /** 문자로 보낼 때의 본문(변수를 채운 것) */
  text: string;
  /** 있으면 알림톡으로 보낸다 */
  template?: { id: string; variables: Record<string, string> } | undefined;
};
export type TextResult = { state: 'sent' | 'failed' | 'unknown'; ref?: string | undefined; note?: string | undefined };
export type TextClient = {
  /** 업체 이름(기록용) */
  name: string;
  /** 카카오 채널이 연결돼 알림톡을 보낼 수 있는지 */
  alimtalk: boolean;
  send(m: TextRequest): Promise<TextResult>;
};

const URL = 'https://api.solapi.com/messages/v4/send-many/detail';
const TIMEOUT_MS = 10_000;

export type SolapiConfig = { apiKey: string; apiSecret: string; /** 등록한 발신번호(숫자만) */ from: string; /** 카카오 채널 연동 id */ pfId?: string | undefined };

export function solapiAuth(apiKey: string, apiSecret: string, date: string, salt: string): string {
  const signature = createHmac('sha256', apiSecret).update(date + salt).digest('hex');
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

type SolapiBody = {
  errorCode?: string;
  errorMessage?: string;
  groupInfo?: { groupId?: string; count?: { registeredFailed?: number; total?: number } };
  failedMessageList?: { statusCode?: string; statusMessage?: string }[];
  messageList?: { messageId?: string }[];
} | null;

export function createSolapiClient(cfg: SolapiConfig, fetchImpl: typeof fetch = fetch): TextClient {
  return {
    name: 'solapi',
    alimtalk: !!cfg.pfId,
    async send(m) {
      const message: Record<string, unknown> = { to: m.to, from: cfg.from };
      if (m.template && cfg.pfId) {
        const variables = Object.fromEntries(Object.entries(m.template.variables).map(([k, v]) => [`#{${k}}`, v]));
        message.kakaoOptions = { pfId: cfg.pfId, templateId: m.template.id, variables, disableSms: false };
      } else message.text = m.text;
      let res: Response;
      try {
        res = await fetchImpl(URL, {
          method: 'POST',
          headers: { authorization: solapiAuth(cfg.apiKey, cfg.apiSecret, new Date().toISOString(), randomBytes(16).toString('hex')), 'content-type': 'application/json' },
          body: JSON.stringify({ messages: [message], showMessageList: true }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        return { state: 'unknown', note: err instanceof Error ? err.name : 'network' };
      }
      const body = (await res.json().catch(() => null)) as SolapiBody;
      const bad = body?.failedMessageList?.[0];
      if (bad) return { state: 'failed', note: `${bad.statusCode ?? ''} ${bad.statusMessage ?? ''}`.trim().slice(0, 200) };
      if (!res.ok) {
        const note = `${res.status} ${body?.errorCode ?? ''} ${body?.errorMessage ?? ''}`.trim().slice(0, 200);
        return { state: res.status >= 500 ? 'unknown' : 'failed', note };
      }
      if (!body?.groupInfo) return { state: 'unknown', note: 'empty response' };
      return { state: 'sent', ref: body.messageList?.[0]?.messageId ?? body.groupInfo.groupId };
    },
  };
}

/** 연습용(아무 데도 보내지 않는다). 키를 넣기 전에 DEV에서 흐름 · 기록을 보는 용도 — index.ts가 DEV_ACCESS=1에서만 만든다 */
export function createTestTextClient(): TextClient {
  return { name: 'test', alimtalk: true, send: async () => ({ state: 'sent', ref: `TEST-${Date.now()}`, note: '연습용 — 실제로 보내지 않음' }) };
}
