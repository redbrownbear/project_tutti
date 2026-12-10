/** 얼굴 모자이크에 쓰는 순수 함수들(그림 버퍼는 RGB 24비트, 줄 순서). 테스트에서 바로 부른다. */

export type Box = { x: number; y: number; w: number; h: number; score?: number };

/** 상자를 비율만큼 넓히고 그림 안으로 자른다. 머리카락 · 귀까지 덮도록 위아래를 조금 더 넓힌다. */
export function expandBox(b: Box, imgW: number, imgH: number, ratio = 0.35): Box {
  const dx = b.w * ratio;
  const dy = b.h * ratio * 1.2;
  const x0 = Math.max(0, Math.floor(b.x - dx));
  const y0 = Math.max(0, Math.floor(b.y - dy));
  const x1 = Math.min(imgW, Math.ceil(b.x + b.w + dx));
  const y1 = Math.min(imgH, Math.ceil(b.y + b.h + dy));
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** 상자 안을 블록 평균색으로 칠한다(모자이크). 블록은 얼굴 크기에 맞춰 대략 8칸이 되게 한다. */
export function pixelate(rgb: Buffer | Uint8Array, imgW: number, imgH: number, box: Box, block?: number) {
  const size = Math.max(6, block ?? Math.round(Math.max(box.w, box.h) / 8));
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(imgW, Math.ceil(box.x + box.w));
  const y1 = Math.min(imgH, Math.ceil(box.y + box.h));
  for (let by = y0; by < y1; by += size) {
    const ey = Math.min(by + size, y1);
    for (let bx = x0; bx < x1; bx += size) {
      const ex = Math.min(bx + size, x1);
      let r = 0;
      let g = 0;
      let b = 0;
      const n = (ey - by) * (ex - bx);
      for (let y = by; y < ey; y++) {
        let i = (y * imgW + bx) * 3;
        for (let x = bx; x < ex; x++, i += 3) {
          r += rgb[i]!;
          g += rgb[i + 1]!;
          b += rgb[i + 2]!;
        }
      }
      r = Math.round(r / n);
      g = Math.round(g / n);
      b = Math.round(b / n);
      for (let y = by; y < ey; y++) {
        let i = (y * imgW + bx) * 3;
        for (let x = bx; x < ex; x++, i += 3) {
          rgb[i] = r;
          rgb[i + 1] = g;
          rgb[i + 2] = b;
        }
      }
    }
  }
}

export function iou(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** 점수 높은 순으로 겹치는 상자를 지운다. */
export function nms(boxes: Box[], threshold = 0.3): Box[] {
  const sorted = [...boxes].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const kept: Box[] = [];
  for (const b of sorted) if (kept.every((k) => iou(k, b) < threshold)) kept.push(b);
  return kept;
}

/**
 * 프레임마다 검출하지 않으므로, 마지막으로 본 얼굴을 잠시(hold 프레임) 유지한다.
 * 검출을 한 번 놓쳐도 얼굴이 드러나지 않게 하는 쪽(덜 가리기보다 더 가리기)을 고른다.
 */
export class FaceTracker {
  private tracks: { box: Box; seen: number }[] = [];
  constructor(private readonly hold: number) {}

  update(frame: number, detections: Box[]) {
    for (const d of detections) {
      const match = this.tracks.find((t) => iou(t.box, d) > 0.1);
      if (match) {
        match.box = d;
        match.seen = frame;
      } else this.tracks.push({ box: d, seen: frame });
    }
    this.tracks = this.tracks.filter((t) => frame - t.seen <= this.hold);
  }

  active(frame: number): Box[] {
    return this.tracks.filter((t) => frame - t.seen <= this.hold).map((t) => t.box);
  }
}
