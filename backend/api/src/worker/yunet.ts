import { fileURLToPath } from 'node:url';
import type { Box } from './mosaic.js';
import { nms } from './mosaic.js';

/**
 * YuNet 얼굴 검출(OpenCV Zoo, 2023mar). 입력 1x3x640x640, BGR, 0~255 그대로.
 * 출력은 보폭(8·16·32)마다 cls · obj · bbox · kps. OpenCV FaceDetectorYN과 같은 방식으로 풀어 쓴다.
 * onnxruntime-node는 처리기 이미지에만 있는 선택 의존성이라 여기서만 불러온다.
 */
export const INPUT = 640;
const STRIDES = [8, 16, 32] as const;
const DEFAULT_MODEL = fileURLToPath(new URL('../../models/face_detection_yunet_2023mar.onnx', import.meta.url));

// API 서버 이미지에는 onnxruntime-node가 없어도 빌드되도록 쓰는 부분만 적어 둔다
type Tensor = { data: unknown };
type Session = { run(feeds: Record<string, Tensor>): Promise<Record<string, Tensor>> };
type Ort = {
  InferenceSession: { create(path: string, opts?: Record<string, unknown>): Promise<Session> };
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => Tensor;
};
const ORT_MODULE = 'onnxruntime-node';

export class YuNet {
  private constructor(
    private readonly ort: Ort,
    private readonly session: Session,
    private readonly scoreThreshold: number,
  ) {}

  static async load(opts: { modelPath?: string; scoreThreshold?: number } = {}) {
    const mod = (await import(ORT_MODULE)) as Ort & { default?: Ort };
    const ort = mod.default ?? mod;
    const session = await ort.InferenceSession.create(opts.modelPath ?? DEFAULT_MODEL, {
      intraOpNumThreads: 2,
      graphOptimizationLevel: 'all',
    });
    // 놓치는 것보다 더 가리는 편이 낫다 — OpenCV 기본(0.9)보다 낮게
    return new YuNet(ort, session, opts.scoreThreshold ?? 0.6);
  }

  /** RGB 프레임에서 얼굴 상자(원래 크기 좌표). 긴 변을 640에 맞추고 남는 곳은 0으로 채운다. */
  async detect(rgb: Buffer | Uint8Array, w: number, h: number): Promise<Box[]> {
    const scale = INPUT / Math.max(w, h);
    const input = toInput(rgb, w, h, scale);
    const out = await this.session.run({ input: new this.ort.Tensor('float32', input, [1, 3, INPUT, INPUT]) });
    const boxes: Box[] = [];
    for (const s of STRIDES) {
      const cls = out[`cls_${s}`]!.data as Float32Array;
      const obj = out[`obj_${s}`]!.data as Float32Array;
      const bbox = out[`bbox_${s}`]!.data as Float32Array;
      const cols = INPUT / s;
      const rows = INPUT / s;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const score = Math.sqrt(clamp01(cls[i]!) * clamp01(obj[i]!));
          if (score < this.scoreThreshold) continue;
          const cx = (c + bbox[i * 4]!) * s;
          const cy = (r + bbox[i * 4 + 1]!) * s;
          const bw = Math.exp(bbox[i * 4 + 2]!) * s;
          const bh = Math.exp(bbox[i * 4 + 3]!) * s;
          boxes.push({ x: (cx - bw / 2) / scale, y: (cy - bh / 2) / scale, w: bw / scale, h: bh / scale, score });
        }
      }
    }
    return nms(boxes, 0.3);
  }
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** RGB(w×h) → 640×640 BGR planar float. 가까운 화소로 줄인다(검출용이라 충분). */
export function toInput(rgb: Buffer | Uint8Array, w: number, h: number, scale: number): Float32Array {
  const plane = INPUT * INPUT;
  const out = new Float32Array(plane * 3);
  const dw = Math.min(INPUT, Math.round(w * scale));
  const dh = Math.min(INPUT, Math.round(h * scale));
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(h - 1, Math.floor(y / scale));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(w - 1, Math.floor(x / scale));
      const si = (sy * w + sx) * 3;
      const di = y * INPUT + x;
      out[di] = rgb[si + 2]!; // B
      out[plane + di] = rgb[si + 1]!; // G
      out[2 * plane + di] = rgb[si]!; // R
    }
  }
  return out;
}
