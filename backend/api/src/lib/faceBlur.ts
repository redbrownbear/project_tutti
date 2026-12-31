import type { SqlExecutor } from './db/migrate.js';
import { getSetting } from './settings.js';

// 얼굴 자동 모자이크를 늘 켜 두는 환경 값(Cloud Run FACE_BLUR_AUTO=1, 서버가 뜰 때 한 번 정한다). 있으면 정책 face_blur_auto_enabled보다 먼저다.
// 2026-12-27 사용자: 새 시안(코멘트 신청의 「얼굴 모자이크」 체크)은 DEV에서만 다시 켠다. LIVE에는 넣지 않는다(정책으로만 켠다 · 처리기 media-worker가 떠 있어야 한다)
let forcedOn = false;
export function setFaceBlurForcedOn(on: boolean): void {
  forcedOn = on;
}
export const faceBlurForcedOn = (): boolean => forcedOn;

/** 얼굴 자동 모자이크를 쓰는지: 켜져 있으면 학생이 영상을 올릴 때 맡길 수 있고, 꺼져 있으면 직접 가린 영상을 올린다 */
export async function faceBlurAuto(db: SqlExecutor): Promise<boolean> {
  return forcedOn || (await getSetting<boolean>(db, 'face_blur_auto_enabled')) === true;
}
