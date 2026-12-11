import { createHmac } from 'node:crypto';

/** LiveKit Cloud 접속 정보. 키 · 비밀은 환경 변수(비밀은 Secret Manager)에서만 받는다. */
export type LiveKitConfig = { url: string; apiKey: string; apiSecret: string };

export type RoomGrant = {
  room: string;
  identity: string;
  name: string;
  /** 토큰 유효 시간(초). 방에 들어간 뒤에는 연결이 끊기지 않는 한 토큰이 만료돼도 계속 이어진다 */
  ttlSec: number;
};

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/**
 * LiveKit 접속 토큰(HS256 JWT). 공식 server SDK의 AccessToken과 같은 클레임을 쓴다.
 * 녹화(roomRecord) · 방 관리(roomAdmin) 권한은 주지 않는다 — 레슨 녹화는 서버에 저장하지 않는다(2026-12-10 회의).
 * 필요한 사람은 각자 기기로 녹화한다(웹 room-recorder.js는 내 기기에만 저장).
 */
export function createLiveKitToken(cfg: LiveKitConfig, g: RoomGrant, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: cfg.apiKey,
    sub: g.identity,
    name: g.name,
    nbf: iat,
    exp: iat + g.ttlSec,
    video: {
      room: g.room,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
  };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = createHmac('sha256', cfg.apiSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}
