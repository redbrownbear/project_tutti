import { getStorage } from 'firebase-admin/storage';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';

/** 객체 정보. 없으면 stat이 null을 돌려준다. */
export type StoredObject = { size: number; contentType: string | null };

/**
 * 파일 저장소. 원본은 비공개 버킷에 두고, 클라이언트는 여기서 만든 짧은 Signed URL로만 올리고 받는다.
 * 테스트는 메모리 구현(createMemoryStorage)을 쓴다.
 */
export interface FileStorage {
  /** 올리기 주소. 클라이언트는 받은 headers를 그대로 붙여 PUT 한다. */
  createUploadUrl(
    path: string,
    opts: { contentType: string; maxBytes: number; expiresInSec: number },
  ): Promise<{ url: string; headers: Record<string, string> }>;
  /** 받기 주소. */
  createDownloadUrl(path: string, opts: { expiresInSec: number; downloadName?: string | undefined }): Promise<string>;
  stat(path: string): Promise<StoredObject | null>;
  /** 지운다. 이미 없으면 그대로 성공으로 본다. */
  delete(path: string): Promise<void>;
}

/** GCS 구현. 서비스 계정 키 파일 없이 기본 자격 증명으로 서명한다(Cloud Run 서비스 계정에 토큰 생성자 권한 필요). */
export function createGcsStorage(projectId: string, bucketName: string): FileStorage {
  const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
  const bucket = getStorage(app).bucket(bucketName);
  return {
    async createUploadUrl(path, { contentType, maxBytes, expiresInSec }) {
      // 크기 상한을 서명에 넣어 버킷이 더 큰 파일을 거부하게 한다
      const headers = { 'content-type': contentType, 'x-goog-content-length-range': `0,${maxBytes}` };
      const [url] = await bucket.file(path).getSignedUrl({
        version: 'v4',
        action: 'write',
        contentType,
        expires: Date.now() + expiresInSec * 1000,
        extensionHeaders: { 'x-goog-content-length-range': headers['x-goog-content-length-range'] },
      });
      return { url, headers };
    },
    async createDownloadUrl(path, { expiresInSec, downloadName }) {
      const [url] = await bucket.file(path).getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + expiresInSec * 1000,
        // 내려받기: 브라우저가 재생 대신 파일로 저장한다
        ...(downloadName ? { responseDisposition: `attachment; filename="${downloadName.replace(/[^\w.-]/g, '_')}"` } : {}),
      });
      return url;
    },
    async stat(path) {
      const file = bucket.file(path);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [meta] = await file.getMetadata();
      return { size: Number(meta.size ?? 0), contentType: meta.contentType ?? null };
    },
    async delete(path) {
      await bucket.file(path).delete({ ignoreNotFound: true });
    },
  };
}

/** 메모리 구현 — 테스트와 로컬 개발용. put으로 '올린 것처럼' 만든다. */
export function createMemoryStorage() {
  const objects = new Map<string, StoredObject>();
  const failDeletes = new Set<string>();
  const storage: FileStorage & {
    objects: Map<string, StoredObject>;
    put(path: string, size: number, contentType: string): void;
    failDeleteOf(path: string): void;
  } = {
    objects,
    put(path, size, contentType) {
      objects.set(path, { size, contentType });
    },
    failDeleteOf(path) {
      failDeletes.add(path);
    },
    async createUploadUrl(path, { contentType, maxBytes }) {
      return {
        url: `memory://upload/${path}`,
        headers: { 'content-type': contentType, 'x-goog-content-length-range': `0,${maxBytes}` },
      };
    },
    async createDownloadUrl(path) {
      return `memory://download/${path}`;
    },
    async stat(path) {
      return objects.get(path) ?? null;
    },
    async delete(path) {
      if (failDeletes.has(path)) throw new Error('delete failed');
      objects.delete(path);
    },
  };
  return storage;
}
