// 이미지 처리(sharp). 악보마켓에서 쓴다: 올린 파일이 진짜 이미지인지 확인 · 맛보기 이미지(위쪽만 선명, 아래는 모자이크) 만들기.
// sharp는 쓸 때 불러온다 — 실행 파일이 없는 환경에서도 서버는 뜨고, 이 기능만 503으로 알린다.
import { ApiError } from './errors.js';
import { WATERMARK_PNG } from './watermarkPng.js';

type Sharp = (typeof import('sharp'))['default'];
let loaded: Promise<Sharp> | null = null;
async function lib(): Promise<Sharp> {
  const loading = (loaded ??= import('sharp').then((m) => m.default));
  try {
    return await loading;
  } catch {
    loaded = null;
    throw new ApiError(503, 'image.unavailable', '이미지 처리를 지금 할 수 없어요. 잠시 후 다시 해 주세요.');
  }
}

/** 서버가 읽을 수 있는 이미지 형식 */
const READABLE = ['jpeg', 'png', 'webp'] as const;
export type ImageInfo = { format: (typeof READABLE)[number]; width: number; height: number };

/**
 * 파일 내용이 진짜 이미지인지 본다(이름 · MIME만 이미지인 파일을 거른다).
 * 읽을 수 없으면 null.
 */
export async function inspectImage(data: Buffer): Promise<ImageInfo | null> {
  const sharp = await lib();
  try {
    const m = await sharp(data, { failOn: 'error' }).metadata();
    if (!m.width || !m.height || !(READABLE as readonly string[]).includes(m.format ?? '')) return null;
    // 머리 부분만 맞고 내용이 깨진 파일도 거른다(작게 한 번 풀어 본다)
    await sharp(data, { failOn: 'error' }).resize(8, 8, { fit: 'inside' }).raw().toBuffer();
    const turned = (m.orientation ?? 1) >= 5;
    return { format: m.format as ImageInfo['format'], width: turned ? m.height : m.width, height: turned ? m.width : m.height };
  } catch {
    return null;
  }
}

/** PDF에 넣을 수 없는 형식(WebP)을 JPEG로 바꾼다 */
export async function toJpeg(data: Buffer): Promise<Buffer> {
  const sharp = await lib();
  return sharp(data, { failOn: 'error' }).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}

/** 화면용으로 줄인 WebP(가로 width까지, 원본보다 키우지 않는다). 사진 방향(EXIF)은 바로 세우고 촬영 정보는 남기지 않는다 */
export async function shrinkImage(data: Buffer, width: number): Promise<Buffer> {
  const sharp = await lib();
  return sharp(data, { failOn: 'error' }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}

// 맛보기 이미지 가로 크기. 화면에서 읽기에는 충분하고, 원본을 대신하기에는 작다
const PREVIEW_WIDTH = 1200;
// 모자이크 한 칸 크기(맛보기 가로 기준 픽셀). 음표 · 필기를 알아볼 수 없을 만큼
const MOSAIC_BLOCK = 22;

/**
 * 맛보기 이미지: 쪽의 위쪽 clearRatio(0~1)만 선명하게 두고 그 아래는 모자이크로 바꾼 JPEG.
 * 워터마크를 전체에 깐다. 원본은 구매 전에는 내보내지 않고 이 이미지만 내보낸다.
 */
export async function buildNotePreview(data: Buffer, clearRatio: number): Promise<{ data: Buffer; width: number; height: number }> {
  const sharp = await lib();
  const ratio = Math.min(0.9, Math.max(0.05, clearRatio));
  // 사진 방향(EXIF)을 바로 세우고, 투명한 곳은 흰 종이로
  const base = await sharp(data, { failOn: 'error' })
    .rotate()
    .resize({ width: PREVIEW_WIDTH, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;
  const clearH = Math.max(1, Math.min(height - 1, Math.round(height * ratio)));
  const small = await sharp(base.data)
    .resize({ width: Math.max(4, Math.round(width / MOSAIC_BLOCK)), height: Math.max(4, Math.round(height / MOSAIC_BLOCK)), fit: 'fill' })
    .png()
    .toBuffer();
  const mosaic = await sharp(small).resize({ width, height, fit: 'fill', kernel: 'nearest' }).png().toBuffer();
  const top = await sharp(base.data).extract({ left: 0, top: 0, width, height: clearH }).png().toBuffer();
  const out = await sharp(mosaic)
    .composite([
      { input: top, left: 0, top: 0 },
      { input: WATERMARK_PNG, tile: true, gravity: 'northwest' },
    ])
    .jpeg({ quality: 82 })
    .toBuffer();
  return { data: out, width, height };
}
