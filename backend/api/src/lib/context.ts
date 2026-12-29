import type { Hono } from 'hono';
import type { CurrentUser } from '../modules/users/service.js';
import type { Db } from './db/types.js';
import type { FileStorage } from './storage.js';
import type { SocialLoginDeps } from '../modules/auth/social.js';
import type { PaymentDeps } from '../modules/payments/service.js';
import type { PayoutDeps } from '../modules/payouts/toss.js';
import type { PaypleHubDeps } from '../modules/payouts/payple-service.js';
import type { BankPayoutDeps } from '../modules/payouts/bank.js';
import type { PushSender } from '../modules/push/service.js';
import type { TextDeps } from '../modules/texts/service.js';
import type { LiveKitConfig } from '../modules/video/livekit.js';

/** 서버가 Firebase ID 토큰을 확인한 결과. 사용자 식별은 이 값만 쓴다. */
export type VerifiedToken = {
  uid: string;
  email: string | null;
  /** 이메일 소유가 확인됐는지(Google 로그인은 true) */
  emailVerified?: boolean | undefined;
  /** 로그인 방법: google.com · password · custom(카카오 · 네이버) 등 */
  signInProvider?: string | undefined;
};

/** 토큰을 확인하고, 유효하지 않으면 예외를 던진다. 테스트에서는 가짜로 바꿔 끼운다. */
export type VerifyIdToken = (idToken: string) => Promise<VerifiedToken>;

/** 앱이 바깥에서 받는 것. 테스트는 PGlite와 가짜 토큰 확인을 넘긴다. */
export type AppDeps = {
  verifyIdToken: VerifyIdToken;
  db: Db;
  /** 파일 저장소. 없으면 파일 API는 503을 돌려준다(버킷을 만들기 전 · 파일을 쓰지 않는 테스트). */
  storage?: FileStorage | undefined;
  /** 브라우저에서 부를 수 있는 출처. 없으면 dev 호스팅 · localhost. */
  corsOrigins?: (string | RegExp)[] | undefined;
  /** 카카오 · 네이버 로그인. 없거나 회사 설정이 비면 그 회사 로그인은 503(키를 받기 전). */
  socialLogin?: SocialLoginDeps | undefined;
  /** 토스페이먼츠. 없으면(키를 넣기 전) 결제 API는 503 '준비 중' */
  payments?: PaymentDeps | undefined;
  /** 토스 지급대행(선생님 정산 지급). 없으면(계약 · 키 전) 정산 계좌 등록 · 지급 요청은 503 */
  payouts?: PayoutDeps | undefined;
  /** 페이플 정산지급대행. 있으면 정산 계좌 · 지급은 페이플로(토스 지급대행보다 먼저) */
  paypleHub?: PaypleHubDeps | undefined;
  /** 자체 정산 계좌번호 암호화 키. 없으면 자체 정산 계좌 등록 · 대량이체 파일은 503 */
  bankPayout?: BankPayoutDeps | undefined;
  /** FCM 푸시 발송. 없으면 /jobs/push는 503(알림함에는 그대로 쌓인다) */
  push?: PushSender | undefined;
  /** 알림톡 · 문자(솔라피). 없으면 문자는 나가지 않고 알림함 · 푸시만 */
  texts?: TextDeps | undefined;
  /** LiveKit Cloud(화상 레슨). 없으면(키를 넣기 전) 입장 API는 503 '준비 중' */
  liveKit?: LiveKitConfig | undefined;
  /** 영상 처리기(얼굴 모자이크 Cloud Run Job) 깨우기. 없으면 예약 실행만 기다린다 */
  mediaWorker?: { kick(): Promise<void> } | undefined;
  /** 콩쿠르 공식 페이지 받기. 없으면 fetch(테스트는 가짜) */
  fetchPage?: import('../modules/competitions/collect.js').FetchPage | undefined;
  /** 예약 작업(/jobs/*) 호출 토큰. 없으면 예약 작업 API는 503 */
  jobsToken?: string | undefined;
  /**
   * 관리자 접속 제한. 있으면 관리자 API는 이 도메인의 Google 계정(이메일 확인됨)으로 로그인했을 때만 열린다.
   * bootstrapEmails에 있는 계정은 처음 들어올 때 관리자 역할을 받는다(첫 관리자용).
   */
  adminAccess?: { emailDomains: string[]; bootstrapEmails?: string[] | undefined } | undefined;
  /** 이메일 · 비밀번호 로그인을 허용할 계정(PG 심사 등 테스트용). adminAccess가 켜져 있으면 여기 없는 비밀번호 로그인은 막는다 */
  testLoginEmails?: string[] | undefined;
  /**
   * 심사 신청하면 바로 승인하는 테스트 선생님 계정(PG 심사용, 이메일 · 비밀번호 로그인만). testLoginEmails에도 있어야 한다.
   * LIVE에는 관리자 테스트 계정을 두지 않으므로 심사용 선생님만 이렇게 승인한다(2026-12-16 사용자: 테스트 계정 · 상품까지 다 만들기)
   */
  testAutoApproveEmails?: string[] | undefined;
  /**
   * 개발 환경(DEV) 접속 제한. 있으면 로그인이 필요한 API는 허용한 사람만 쓸 수 있다(나머지는 403 auth.dev_only).
   * emailDomains: 이메일이 확인된 Google 계정 도메인(예: marketmile.net). accounts: 이메일 또는 Firebase uid(kakao:123 등).
   * adminAccounts: 개발 환경에서만 이메일 · 비밀번호로 관리자에 들어올 수 있는 테스트 계정(처음 들어올 때 관리자 역할을 받는다).
   * LIVE에는 넣지 않는다.
   */
  devAccess?: { emailDomains: string[]; accounts: string[]; adminAccounts?: string[] | undefined } | undefined;
};

export type AppEnv = {
  Variables: {
    user: CurrentUser;
    token: VerifiedToken;
    /** requireUser를 이미 통과했는지(회원용 · 관리자용은 따로) */
    authScope: 'member' | 'admin';
  };
};

export type App = Hono<AppEnv>;
