import { createBoltaClient } from './modules/payouts/accountHolder.js';
import { hyphenFromEnv } from './modules/payouts/hyphen.js';
import { createTestTransferClient } from './modules/payouts/testTransfer.js';
import { createTestIdentityClient } from './modules/payouts/identity.js';
import { createInicisIdentityClient } from './modules/payouts/inicis.js';
import { serve } from '@hono/node-server';
import { baseCorsOrigins, createApp } from './app.js';
import { applyMigrations, loadMigrations } from './lib/db/migrate.js';
import { createPool } from './lib/db/pool.js';
import { createCustomTokenIssuer, createFcmSender, createFirebaseVerifier } from './lib/firebase.js';
import { createGcsStorage } from './lib/storage.js';
import { createMediaWorkerKick } from './lib/mediaWorker.js';
import { createTossClient } from './modules/payments/toss.js';
import { createPaypleClient } from './modules/payments/payple.js';
import { createTossPayoutClient } from './modules/payouts/toss.js';
import { createPaypleHubClient } from './modules/payouts/payple.js';
import { parseAccountKey } from './modules/payouts/bank.js';
import { setTradeForcedOpen } from './lib/trade.js';
import { setFaceBlurForcedOn } from './lib/faceBlur.js';
import { createSolapiClient, createTestTextClient } from './modules/texts/solapi.js';
import { applyPolicyPreset } from './modules/settings/preset.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 환경 변수가 필요해요.`);
  return value;
}

const projectId = required('FIREBASE_PROJECT_ID');
const databaseUrl = required('DATABASE_URL');
// 버킷을 만들기 전에는 비워 둔다 — 파일 API만 503, 나머지는 그대로 돈다
const bucket = process.env.GCS_BUCKET;
const port = Number(process.env.PORT ?? 8080);

const db = createPool(databaseUrl);

// 카카오 · 네이버 키. 비어 있으면 그 회사 로그인만 503 '준비 중'이고 나머지는 그대로 돈다
const env = (name: string) => process.env[name]?.trim() || undefined;
// 거래를 늘 열어 두는 환경(DEV 전용). 정책 trade_open과 상관없이 주문 · 결제를 받는다
setTradeForcedOpen(env('TRADE_OPEN') === '1');
// 얼굴 자동 모자이크를 늘 켜 두는 환경(DEV 전용). 정책 face_blur_auto_enabled와 상관없이 올릴 때 맡길 수 있다
setFaceBlurForcedOn(env('FACE_BLUR_AUTO') === '1');
const list = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);
const kakaoKey = env('KAKAO_REST_API_KEY');
const naverId = env('NAVER_CLIENT_ID');
const naverSecret = env('NAVER_CLIENT_SECRET');
const socialLogin = {
  kakao: kakaoKey
    ? { restApiKey: kakaoKey, clientSecret: env('KAKAO_CLIENT_SECRET'), appId: env('KAKAO_APP_ID'), adminKey: env('KAKAO_ADMIN_KEY') }
    : undefined,
  naver: naverId && naverSecret ? { clientId: naverId, clientSecret: naverSecret } : undefined,
  createCustomToken: createCustomTokenIssuer(projectId),
};

// 토스페이먼츠 키(dev는 테스트 키). 토스 · 페이플 키가 다 비어 있으면 결제 API만 503 '준비 중'
const tossSecret = env('TOSS_SECRET_KEY');
const tossClientKey = env('TOSS_CLIENT_KEY');
// 페이플(2026-12-19 토스 대신 선택). PAYPLE_ENV=test(demo) | live. cst_id · custKey · 취소 키는 Secret으로.
// PAYPLE_REFERER = 페이플에 등록한 웹 도메인, PAYPLE_RESULT_URL = 이 API의 /payments/payple/result 절대 주소
const paypleCstId = env('PAYPLE_CST_ID');
const paypleCustKey = env('PAYPLE_CUST_KEY');
const paypleClientKey = env('PAYPLE_CLIENT_KEY');
const paypleReferer = env('PAYPLE_REFERER');
const paypleResultUrl = env('PAYPLE_RESULT_URL');
const payple =
  paypleCstId && paypleCustKey && paypleClientKey && paypleReferer && paypleResultUrl
    ? {
        client: createPaypleClient({
          env: env('PAYPLE_ENV') === 'live' ? 'live' : 'test',
          cstId: paypleCstId,
          custKey: paypleCustKey,
          clientKey: paypleClientKey,
          refundKey: env('PAYPLE_REFUND_KEY'),
          referer: paypleReferer,
        }),
        resultUrl: paypleResultUrl,
        webBaseUrl: env('WEB_BASE_URL') ?? paypleReferer,
      }
    : undefined;
const tossPay = tossSecret && tossClientKey ? { toss: createTossClient(tossSecret), clientKey: tossClientKey } : undefined;
// 새 결제는 PAYMENT_PROVIDER(없으면 페이플 키가 있으면 페이플). 예전 결제의 환불은 결제한 결제사로
const providerEnv = env('PAYMENT_PROVIDER');
const provider: 'toss' | 'payple' | undefined = providerEnv === 'toss' || providerEnv === 'payple' ? providerEnv : undefined;
const payments =
  payple || tossPay
    ? { ...tossPay, payple, provider }
    : undefined;
// 지급대행(선생님 정산 지급). 보안 키(16진수 64자)는 상점관리자 > 개발 정보에서. 비어 있으면 계좌 등록 · 지급만 503
const tossSecurityKey = env('TOSS_SECURITY_KEY');
const payouts =
  tossSecret && tossSecurityKey
    ? { client: createTossPayoutClient(tossSecret, tossSecurityKey), securityKey: tossSecurityKey }
    : undefined;

// 페이플 정산지급대행(선생님 정산 지급). 결제(cpay)와 키가 다르다. 등록한 서버 IP에서만 통한다(Cloud NAT 고정 IP).
// 있으면 정산 계좌 · 지급은 페이플로. PAYPLE_HUB_WEBHOOK_URL = 이 API의 /payouts/payple/webhook(테스트 서버는 요청마다 보낸다)
const hubCstId = env('PAYPLE_HUB_CST_ID');
const hubCustKey = env('PAYPLE_HUB_CUST_KEY');
const paypleHub =
  hubCstId && hubCustKey
    ? {
        client: createPaypleHubClient({
          env: (env('PAYPLE_HUB_ENV') ?? env('PAYPLE_ENV')) === 'live' ? 'live' : 'test',
          cstId: hubCstId,
          custKey: hubCustKey,
        }),
        webhookUrl: env('PAYPLE_HUB_WEBHOOK_URL'),
      }
    : undefined;

// 자체 정산(회사 계좌에서 직접 이체, 정책 self_settlement_enabled). 선생님 계좌번호 암호화 키(32바이트 hex/base64, Secret Manager).
// 비어 있으면 자체 정산 계좌 등록 · 대량이체 파일은 503
const accountKey = parseAccountKey(env('SETTLEMENT_ACCOUNT_KEY'));
if (env('SETTLEMENT_ACCOUNT_KEY') && !accountKey) console.error('SETTLEMENT_ACCOUNT_KEY must be 32 bytes (hex 64 or base64)');
// 자동 송금: 하이픈 값(HYPHEN_*, scripts/set-hyphen-keys.cmd)이 모두 있으면 하이픈으로 보낸다. HYPHEN_ENV=test는 DEV에서만, live는 LIVE에서만 통한다.
// BANK_TRANSFER_PROVIDER=test는 돈이 나가지 않는 연습용이라 DEV 접속 제한이 켜진 환경에서만 통한다.
// BOLTA_API_KEY(볼타 개발자센터 키): 있으면 계좌를 등록할 때 은행에 등록된 예금주와 비교한다
const testTransfer = env('BANK_TRANSFER_PROVIDER') === 'test' && env('DEV_ACCESS') === '1';
// 정산 계좌 본인인증(PASS 포함): KG이니시스 통합인증 키가 모두 있으면 진짜 인증 창(scripts/set-inicis-keys.cmd).
// 없을 때 IDENTITY_PROVIDER=test는 적은 이름을 그대로 인증된 것으로 치는 연습용이라 DEV 접속 제한이 켜진 환경에서만 통한다.
const testIdentity = env('IDENTITY_PROVIDER') === 'test' && env('DEV_ACCESS') === '1';
const saMid = env('INICIS_SA_MID');
const saKey = env('INICIS_SA_API_KEY');
const saIv = env('INICIS_SA_SEED_IV');
const saReturn = env('INICIS_SA_RETURN_URL');
const inicisIdentity = saMid && saKey && saIv && saReturn ? createInicisIdentityClient({ mid: saMid, apiKey: saKey, seedIv: saIv, returnUrl: saReturn }) : undefined;
const boltaKey = env('BOLTA_API_KEY');
const bankPayout = accountKey
  ? {
      accountKey,
      transfer: hyphenFromEnv(env, db) ?? (testTransfer ? createTestTransferClient() : undefined),
      accountHolder: boltaKey ? createBoltaClient(boltaKey) : undefined,
      identity: inicisIdentity ?? (testIdentity ? createTestIdentityClient() : undefined),
      webBaseUrl: env('WEB_BASE_URL') ?? `https://${projectId}.web.app`,
    }
  : undefined;

// 알림톡 · 문자(솔라피). 키 · 발신번호가 있으면 실제로 보내고(SOLAPI_PF_ID = 카카오 채널 연동 id, 없으면 문자만),
// 없으면 DEV에서만 연습용(보내지 않고 기록만). 정책 text_alerts_enabled가 켜져 있어야 나간다
const solapiKey = env('SOLAPI_API_KEY');
const solapiSecret = env('SOLAPI_API_SECRET');
const solapiFrom = env('SOLAPI_SENDER')?.replace(/\D/g, '');
const devOnly = env('DEV_ACCESS') === '1';
const textClient =
  solapiKey && solapiSecret && solapiFrom
    ? createSolapiClient({ apiKey: solapiKey, apiSecret: solapiSecret, from: solapiFrom, pfId: env('SOLAPI_PF_ID') })
    : devOnly
      ? createTestTextClient()
      : undefined;
const texts = textClient ? { client: textClient, webBaseUrl: env('WEB_BASE_URL') ?? `https://${projectId}.web.app`, testNumbersOnly: devOnly } : undefined;

// LiveKit Cloud(화상 레슨). 비어 있으면 입장 API만 503 '준비 중'. 비밀은 Secret Manager에서
const lkUrl = env('LIVEKIT_URL');
const lkKey = env('LIVEKIT_API_KEY');
const lkSecret = env('LIVEKIT_API_SECRET');
const liveKit = lkUrl && lkKey && lkSecret ? { url: lkUrl, apiKey: lkKey, apiSecret: lkSecret } : undefined;

// 개발 환경은 시작할 때 아직 적용하지 않은 마이그레이션을 적용한다(파일마다 트랜잭션 하나).
if (process.env.MIGRATE_ON_START === '1') {
  const migrations = await loadMigrations();
  const applied = await db.session((conn) => applyMigrations(conn, migrations));
  console.log(applied.length ? `migrations applied: ${applied.join(', ')}` : 'migrations up to date');
}
// 환경 초기값(DEV 전용): POLICY_PRESET에 적힌 정책값 · 수수료를 한 번 넣는다. LIVE에는 이 값을 두지 않는다
const preset = await applyPolicyPreset(db, env('POLICY_PRESET'));
if (preset.applied) console.log(`policy preset applied: settings [${preset.settings.join(', ')}] fees [${preset.fees.join(', ')}]`);

const app = createApp({
  verifyIdToken: createFirebaseVerifier(projectId),
  db,
  socialLogin,
  payments,
  payouts,
  paypleHub,
  bankPayout,
  texts,
  liveKit,
  // 웹 푸시를 눌렀을 때 열 주소의 앞부분
  push: createFcmSender(projectId, env('WEB_BASE_URL') ?? `https://${projectId}.web.app/`),
  jobsToken: env('JOBS_TOKEN'),
  // 얼굴 모자이크 처리기(Cloud Run Job). 비어 있으면 예약 실행만 기다린다
  mediaWorker: env('MEDIA_WORKER_JOB') ? createMediaWorkerKick(env('MEDIA_WORKER_JOB')!) : undefined,
  // 관리자는 회사 Google 계정(@marketmile.net)으로만. 바꾸려면 ADMIN_EMAIL_DOMAINS(쉼표 구분)
  adminAccess: {
    emailDomains: list(env('ADMIN_EMAIL_DOMAINS') ?? 'marketmile.net'),
    bootstrapEmails: list(env('ADMIN_BOOTSTRAP_EMAILS') ?? ''),
  },
  // PG 심사용 테스트 계정(이메일 · 비밀번호 로그인). 바꾸려면 TEST_LOGIN_EMAILS(쉼표 구분)
  testLoginEmails: list(env('TEST_LOGIN_EMAILS') ?? 'pg-review@lesson-link.co'),
  // 심사 신청하면 바로 승인하는 테스트 선생님(PG 심사용). 기본은 없음
  testAutoApproveEmails: list(env('TEST_AUTO_APPROVE_EMAILS') ?? ''),
  // 개발 환경 접속 제한. DEV_ACCESS=1일 때만 켠다(LIVE에는 설정하지 않는다)
  devAccess:
    env('DEV_ACCESS') === '1'
      ? {
          // 'none' = 회사 Google 로그인도 막기(2026-12-15 사용자: DEV는 테스트 계정 로그인만)
          emailDomains: env('DEV_ACCESS_DOMAINS') === 'none' ? [] : list(env('DEV_ACCESS_DOMAINS') ?? 'marketmile.net'),
          accounts: list(env('DEV_ACCESS_ACCOUNTS') ?? ''),
          adminAccounts: list(env('DEV_ADMIN_ACCOUNTS') ?? ''),
        }
      : undefined,
  storage: bucket ? createGcsStorage(projectId, bucket) : undefined,
  // 이 프로젝트의 호스팅 주소 + localhost만 기본. 도메인(lesson-link.co, dev.lesson-link.co)은 환경마다 CORS_ORIGINS로
  corsOrigins: [
    ...baseCorsOrigins(projectId),
    ...(process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  ],
});

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`api listening on :${info.port}`);
});

// 새 버전 배포 · 인스턴스 줄이기: Cloud Run은 SIGTERM을 보내고 10초 뒤 강제로 끈다. 받던 요청을 마저 끝내고 DB 연결을 돌려준다
process.once('SIGTERM', () => {
  console.log('shutting down');
  setTimeout(() => process.exit(0), 9_000).unref();
  server.close(() => void db.end().finally(() => process.exit(0)));
});
