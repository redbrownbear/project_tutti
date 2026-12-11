import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Box } from './mosaic.js';
import { expandBox, FaceTracker, pixelate } from './mosaic.js';

/** 얼굴 검출기. 실제로는 YuNet, 테스트에서는 가짜로 바꿔 끼운다. */
export type FaceDetector = { detect(rgb: Buffer, w: number, h: number): Promise<Box[]> };

export type ProbeResult = {
  width: number;
  height: number;
  fps: number;
  durationMs: number | null;
  audioCodec: string | null;
};

const MAX_LONG = 1920;
const MAX_SHORT = 1080;

/** ffprobe로 화면 크기(회전 반영) · 프레임 속도 · 길이 · 소리 형식을 읽는다. */
export async function probe(input: string): Promise<ProbeResult> {
  const out = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', ...httpOpts(input), input]);
  const info = JSON.parse(out) as {
    streams: {
      codec_type: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      tags?: Record<string, string>;
      side_data_list?: { rotation?: number }[];
    }[];
    format?: { duration?: string };
  };
  const v = info.streams.find((s) => s.codec_type === 'video');
  if (!v?.width || !v.height) throw new Error('영상 트랙이 없어요.');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  const rotation = Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0);
  const turned = Math.abs(rotation) % 180 === 90;
  const fps = rate(v.avg_frame_rate) ?? rate(v.r_frame_rate) ?? 30;
  const dur = Number(info.format?.duration);
  return {
    width: turned ? v.height : v.width,
    height: turned ? v.width : v.height,
    fps: Math.min(60, Math.max(1, Math.round(fps))),
    durationMs: Number.isFinite(dur) ? Math.round(dur * 1000) : null,
    audioCodec: a?.codec_name ?? null,
  };
}

/** 4K 등은 1080p 안으로 줄인다(처리 시간 · 파일 크기). 인코더를 위해 짝수로. maxShort로 더 작게(압축용 720 등). */
export function outputSize(w: number, h: number, maxShort = MAX_SHORT): { width: number; height: number } {
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const maxLong = Math.round((MAX_LONG * maxShort) / MAX_SHORT);
  const k = Math.min(1, maxLong / long, maxShort / short);
  const even = (n: number) => Math.max(2, Math.floor((n * k) / 2) * 2);
  return { width: even(w), height: even(h) };
}

/**
 * 영상의 얼굴을 모자이크한 mp4를 만든다. 소리는 다시 압축하지 않고 그대로 옮긴다(aac · mp3 · alac).
 * 검출은 초당 약 6번, 놓친 프레임은 마지막 위치를 잠시 유지한다.
 */
export async function blurFaces(
  input: string,
  output: string,
  detector: FaceDetector,
  opts: { onProgress?: (ratio: number) => void; detectPerSec?: number } = {},
): Promise<{ width: number; height: number; durationMs: number | null; frames: number; facesSeen: number }> {
  const info = await probe(input);
  const { width, height } = outputSize(info.width, info.height);
  const fps = info.fps;
  const frameBytes = width * height * 3;
  const every = Math.max(1, Math.round(fps / (opts.detectPerSec ?? 6)));
  const tracker = new FaceTracker(every * 3);
  const totalFrames = info.durationMs ? Math.round((info.durationMs / 1000) * fps) : null;

  const decoder = spawn(
    'ffmpeg',
    ['-v', 'error', ...httpOpts(input), '-i', input, '-an', '-vf', `fps=${fps},scale=${width}:${height}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const copyAudio = info.audioCodec !== null && ['aac', 'mp3', 'alac'].includes(info.audioCodec);
  const audioArgs = info.audioCodec === null ? ['-an'] : copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '256k'];
  const encoder = spawn(
    'ffmpeg',
    [
      '-v', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-framerate', String(fps), '-i', 'pipe:0',
      ...httpOpts(input), '-i', input,
      '-map', '0:v:0', '-map', '1:a:0?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      ...audioArgs,
      '-movflags', '+faststart',
      output,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  );
  const errs = { dec: '', enc: '' };
  decoder.stderr.on('data', (d) => (errs.dec = (errs.dec + d).slice(-2000)));
  encoder.stderr.on('data', (d) => (errs.enc = (errs.enc + d).slice(-2000)));
  const decExit = once(decoder, 'close');
  const encExit = once(encoder, 'close');
  encoder.stdin.on('error', () => {}); // 인코더가 먼저 죽으면 아래 종료 코드로 알린다

  let frame = 0;
  let facesSeen = 0;
  let pending: Buffer[] = [];
  let pendingLen = 0;
  let lastReport = 0;
  for await (const chunk of decoder.stdout as AsyncIterable<Buffer>) {
    pending.push(chunk);
    pendingLen += chunk.length;
    while (pendingLen >= frameBytes) {
      const all = pending.length === 1 ? pending[0]! : Buffer.concat(pending, pendingLen);
      const img = Buffer.from(all.subarray(0, frameBytes)); // 다음 프레임과 메모리를 나누지 않게 복사
      const rest = all.subarray(frameBytes);
      pending = rest.length ? [rest] : [];
      pendingLen = rest.length;

      if (frame % every === 0) {
        const found = await detector.detect(img, width, height);
        facesSeen += found.length;
        tracker.update(frame, found);
      }
      for (const b of tracker.active(frame)) pixelate(img, width, height, expandBox(b, width, height));
      if (!encoder.stdin.write(img)) await once(encoder.stdin, 'drain');
      frame++;
      if (opts.onProgress && totalFrames && frame - lastReport >= fps * 10) {
        lastReport = frame;
        opts.onProgress(Math.min(0.99, frame / totalFrames));
      }
    }
  }
  encoder.stdin.end();
  const [decCode] = await decExit;
  const [encCode] = await encExit;
  if (decCode !== 0) throw new Error(`영상을 읽지 못했어요: ${errs.dec.trim()}`);
  if (encCode !== 0) throw new Error(`영상을 만들지 못했어요: ${errs.enc.trim()}`);
  if (frame === 0) throw new Error('영상 프레임이 없어요.');
  return { width, height, durationMs: info.durationMs, frames: frame, facesSeen };
}

/**
 * 영상 압축(2026-12-11 사용자 요청): 짧은 변 maxShort(예: 720) 안으로 줄이고 H.264(crf 26) · AAC 128k mp4로 다시 만든다.
 * 더 작아지지 않으면 호출하는 쪽이 원본을 그대로 둔다.
 */
export async function compressVideo(
  input: string,
  output: string,
  maxShort: number,
  opts: { onProgress?: (ratio: number) => void } = {},
): Promise<{ width: number; height: number; durationMs: number | null }> {
  const info = await probe(input);
  const { width, height } = outputSize(info.width, info.height, maxShort);
  const audioArgs = info.audioCodec === null ? ['-an'] : ['-c:a', 'aac', '-b:a', '128k'];
  const p = spawn(
    'ffmpeg',
    [
      '-v', 'error', '-y', '-progress', 'pipe:1', '-nostats',
      ...httpOpts(input), '-i', input,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', `scale=${width}:${height}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p',
      ...audioArgs,
      '-movflags', '+faststart',
      output,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let err = '';
  p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
  p.stdout.on('data', (d: Buffer) => {
    const m = /out_time_us=(\d+)/.exec(String(d));
    if (m && info.durationMs && opts.onProgress) opts.onProgress(Math.min(0.99, Number(m[1]) / 1000 / info.durationMs));
  });
  const [code] = await once(p, 'close');
  if (code !== 0) throw new Error(`영상을 압축하지 못했어요: ${err.trim()}`);
  return { width, height, durationMs: info.durationMs };
}

function rate(v: string | undefined): number | null {
  const m = /^(\d+)\/(\d+)$/.exec(v ?? '');
  if (!m) return null;
  const d = Number(m[2]);
  return d > 0 ? Number(m[1]) / d : null;
}

// 저장소 주소로 읽을 때 끊기면 다시 잇는다
function httpOpts(input: string): string[] {
  return /^https?:/.test(input) ? ['-reconnect', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '30'] : [];
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} 실패: ${err.trim().slice(-500)}`))));
  });
}
