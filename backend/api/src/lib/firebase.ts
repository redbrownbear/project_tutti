import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { VerifyIdToken } from './context.js';

/**
 * 서비스 계정 키 파일 없이 기본 자격 증명을 쓴다.
 * Cloud Run에서는 서비스 계정, PC에서는 `gcloud auth application-default login`.
 */
export function createFirebaseVerifier(projectId: string): VerifyIdToken {
  const app =
    getApps()[0] ??
    initializeApp({
      credential: applicationDefault(),
      projectId,
    });
  const auth = getAuth(app);
  return async (idToken) => {
    const decoded = await auth.verifyIdToken(idToken);
    return { uid: decoded.uid, email: decoded.email ?? null };
  };
}
