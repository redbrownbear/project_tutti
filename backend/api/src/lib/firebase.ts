import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { VerifyIdToken } from './context.js';

/**
 * 서비스 계정 키 파일 없이 기본 자격 증명을 쓴다.
 * Cloud Run에서는 서비스 계정, PC에서는 `gcloud auth application-default login`.
 */
function firebaseAuth(projectId: string) {
  const app =
    getApps()[0] ??
    initializeApp({
      credential: applicationDefault(),
      projectId,
    });
  return getAuth(app);
}

export function createFirebaseVerifier(projectId: string): VerifyIdToken {
  const auth = firebaseAuth(projectId);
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
  const auth = firebaseAuth(projectId);
  return (uid: string, claims: Record<string, unknown>) => auth.createCustomToken(uid, claims);
}
