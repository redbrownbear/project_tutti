import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import type { App as FirebaseApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import type { VerifyIdToken } from './context.js';
import type { PushMessage, PushSender } from '../modules/push/service.js';

/**
 * 서비스 계정 키 파일 없이 기본 자격 증명을 쓴다.
 * Cloud Run에서는 서비스 계정, PC에서는 `gcloud auth application-default login`.
 */
function firebaseApp(projectId: string): FirebaseApp {
  return (
    getApps()[0] ??
    initializeApp({
      credential: applicationDefault(),
      projectId,
    })
  );
}

export function createFirebaseVerifier(projectId: string): VerifyIdToken {
  const auth = getAuth(firebaseApp(projectId));
  return async (idToken) => {
    const decoded = await auth.verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: decoded.email_verified === true,
      signInProvider: decoded.firebase?.sign_in_provider,
    };
  };
}

/**
 * 카카오 · 네이버로 확인한 사용자에게 Firebase 커스텀 토큰을 내준다.
 * 키 파일이 없으므로 IAM signBlob으로 서명한다 — 서버 서비스 계정에 자기 자신에 대한
 * roles/iam.serviceAccountTokenCreator와 IAM Service Account Credentials API가 필요하다.
 */
export function createCustomTokenIssuer(projectId: string) {
  const auth = getAuth(firebaseApp(projectId));
  return (uid: string, claims: Record<string, unknown>) => auth.createCustomToken(uid, claims);
}

// 기기에서 앱을 지웠거나 토큰이 바뀐 경우 — 이 토큰은 지운다
const DEAD_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/**
 * FCM 발송. 서버 서비스 계정에 roles/firebasecloudmessaging.admin(또는 cloudmessaging.messages.create)이 필요하다.
 * webBaseUrl은 웹 푸시를 눌렀을 때 열 주소의 앞부분(예: https://lesson-link.co/).
 */
export function createFcmSender(projectId: string, webBaseUrl: string): PushSender {
  const messaging = getMessaging(firebaseApp(projectId));
  const base = webBaseUrl.endsWith('/') ? webBaseUrl : `${webBaseUrl}/`;
  return {
    async send(tokens: string[], m: PushMessage) {
      const data: Record<string, string> = { notificationId: m.id, kind: m.kind };
      if (m.link) data.link = m.link;
      const res = await messaging.sendEachForMulticast({
        tokens,
        notification: { title: m.title, ...(m.body ? { body: m.body } : {}) },
        data,
        android: { priority: 'high' },
        apns: { payload: { aps: { sound: 'default' } } },
        webpush: { fcmOptions: { link: m.link ? `${base}${m.link}` : base } },
      });
      const dead: string[] = [];
      res.responses.forEach((r, i) => {
        if (!r.success && r.error && DEAD_TOKEN_CODES.has(r.error.code)) dead.push(tokens[i]!);
      });
      return { successCount: res.successCount, failureCount: res.failureCount, deadTokens: dead };
    },
  };
}
