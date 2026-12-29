// KG이니시스 통합인증(간편인증: PASS · 카카오 · 네이버 · 토스 등) — 정산 계좌 본인인증용 IdentityClient.
// 규격: https://manual.inicis.com/sa/auth.html (2026-12-29 확인)
//   ① 화면이 https://sa.inicis.com/auth 로 폼 POST(400x640 팝업) → ② 창이 successUrl · failUrl로 폼 POST(resultCode, authRequestUrl, txId, token)
//   → ③ 서버가 authRequestUrl에 {mid, txId}를 물어 결과를 받는다. 이름 · 생년월일은 SEED-CBC로 잠겨 온다(키 = token을 base64로 푼 16바이트).
// 이 업체를 쓰지 않게 되면 이 파일 · lib/seed.ts · index.ts의 INICIS_SA_* 만 지우면 된다.
import { createHash } from 'node:crypto';
import { ApiError } from '../../lib/errors.js';
import { seedCbcDecrypt } from '../../lib/seed.js';
import type { IdentityClient } from './identity.js';

const AUTH_URL = 'https://sa.inicis.com/auth';
/** 결과를 물어볼 수 있는 이니시스 서버. 창이 준 주소가 여기가 아니면 가짜로 본다(규격의 필수 검증) */
const RESULT_HOSTS = new Set(['kssa.inicis.com', 'fcsa.inicis.com']);
/** 간편인증. PASS 인증서는 간편인증에만 있다(본인확인 03에는 없음) */
const SERVICE = '01';

export type InicisConfig = {
  mid: string;
  apiKey: string;
  /** SEED iv(16글자). 규격 문서에 없고 계약 뒤 이니시스가 알려 준다 */
  seedIv: string;
  /** 결과를 받을 이 API의 주소(…/settlements/identity/return). 뒤에 /<거래 번호>가 붙는다. 다 합쳐 128바이트까지 */
  returnUrl: string;
};

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** 이유는 result에 남기고, 화면에는 같은 안내만 보여 준다 */
export class IdentityFailed extends ApiError {
  constructor(readonly result: string) {
    super(400, 'identity.failed', '본인인증을 마치지 못했어요. 다시 시도해 주세요.');
  }
}

export function createInicisIdentityClient(cfg: InicisConfig, fetchFn: typeof fetch = fetch): IdentityClient {
  const iv = Buffer.from(cfg.seedIv, 'utf8');
  if (iv.length !== 16) throw new Error('INICIS_SA_SEED_IV must be 16 characters');
  const base = cfg.returnUrl.replace(/\/$/, '');
  if (base.length + 21 > 128) throw new Error('INICIS_SA_RETURN_URL is too long');
  return {
    provider: 'inicis',
    byReturn: true,
    start: async (_userId, requestId) => ({
      url: AUTH_URL,
      fields: {
        mid: cfg.mid,
        reqSvcCd: SERVICE,
        mTxId: requestId,
        authHash: sha256(cfg.mid + requestId + cfg.apiKey),
        flgFixedUser: 'N',
        reservedMsg: 'isUseToken=Y',
        successUrl: `${base}/${requestId}`,
        failUrl: `${base}/${requestId}`,
      },
    }),
    complete: async (_userId, payload, requestId) => {
      const code = str(payload.resultCode);
      if (code !== '0000') throw new IdentityFailed(`창 ${code || '응답 없음'}`);
      const txId = str(payload.txId);
      let url: URL;
      try {
        url = new URL(str(payload.authRequestUrl));
      } catch {
        throw new IdentityFailed('결과 주소 없음');
      }
      if (url.protocol !== 'https:' || url.port || !RESULT_HOSTS.has(url.hostname) || !txId) throw new IdentityFailed('결과 주소가 이니시스가 아님');

      let r: Record<string, unknown>;
      try {
        const res = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json;charset=utf-8' },
          body: JSON.stringify({ mid: cfg.mid, txId }),
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        r = (await res.json()) as Record<string, unknown>;
      } catch (err) {
        console.error('[identity] inicis result', err instanceof Error ? err.message : err);
        throw new IdentityFailed('결과 조회 실패');
      }
      if (str(r.resultCode) !== '0000') throw new IdentityFailed(`조회 ${str(r.resultCode) || '응답 없음'}`);
      // 다른 사람 · 다른 때의 결과를 끼워 넣지 못하게: 우리가 연 그 거래의 결과여야 한다
      if (str(r.mTxId) !== requestId || str(r.txId) !== txId) throw new IdentityFailed('거래 번호가 다름');

      const key = Buffer.from(str(payload.token), 'base64');
      const open = (v: unknown) => seedCbcDecrypt(key, iv, Buffer.from(str(v), 'base64')).toString('utf8').trim();
      let name: string;
      let birth: string;
      try {
        name = open(r.userName);
        birth = str(r.userBirthday) ? open(r.userBirthday).replace(/\D/g, '') : '';
      } catch {
        // iv가 틀렸거나 token이 맞지 않는다
        console.error('[identity] inicis decrypt failed — check INICIS_SA_SEED_IV');
        throw new IdentityFailed('이름을 풀지 못함(SEED iv 확인)');
      }
      if (!name || name.length > 50 || /[\u0000-\u001f\ufffd]/.test(name)) throw new IdentityFailed('이름을 풀지 못함(SEED iv 확인)');
      return { name, birthDate: birthDate(birth), txId };
    },
  };
}

function birthDate(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}
