import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { blurFaces, compressVideo, outputSize } from '../src/worker/faceBlur.js';
import type { WorkerDeps } from '../src/worker/jobs.js';
import { processNextJob } from '../src/worker/jobs.js';
import { expandBox, FaceTracker, pixelate } from '../src/worker/mosaic.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('mosaic', () => {
  it('fills each block with its average colour and leaves the rest', () => {
    const w = 4;
    const h = 2;
    const img = Buffer.alloc(w * h * 3);
    // 왼쪽 2x2 블록: 0과 200이 섞임 → 평균 100
    img[0] = 0;
    img[3] = 200;
    img[(w + 0) * 3] = 0;
    img[(w + 1) * 3] = 200;
    img[(w + 3) * 3] = 77; // 상자 밖
    pixelate(img, w, h, { x: 0, y: 0, w: 2, h: 2 }, 2);
    expect([img[0], img[3], img[w * 3], img[(w + 1) * 3]]).toEqual([100, 100, 100, 100]);
    expect(img[(w + 3) * 3]).toBe(77);
  });

  it('expands boxes but keeps them inside the frame', () => {
    expect(expandBox({ x: 0, y: 0, w: 10, h: 10 }, 12, 12)).toEqual({ x: 0, y: 0, w: 12, h: 12 });
  });

  it('keeps a face for a while after detection misses it', () => {
    const t = new FaceTracker(3);
    t.update(0, [{ x: 0, y: 0, w: 10, h: 10 }]);
    t.update(2, []);
    expect(t.active(3)).toHaveLength(1);
    t.update(5, []);
    expect(t.active(5)).toHaveLength(0);
  });

  it('caps output at 1080p and keeps sizes even', () => {
    expect(outputSize(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(outputSize(2160, 3840)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize(1281, 721)).toEqual({ width: 1280, height: 720 });
  });
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('blurFaces with ffmpeg', () => {
  it('pixelates detected areas and keeps the audio', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'blur-'));
    const input = join(dir, 'in.mp4');
    const output = join(dir, 'out.mp4');
    // 흰 화면 가운데 검은 네모(얼굴 대신) + 소리 2초
    execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=white:s=320x240:d=2,drawbox=x=120:y=80:w=80:h=80:color=black:t=fill,drawbox=x=120:y=80:w=40:h=40:color=red:t=fill',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-r', '15', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', input,
    ]);
    const box = { x: 120, y: 80, w: 80, h: 80 };
    const r = await blurFaces(input, output, { detect: async () => [box] });
    expect(r).toMatchObject({ width: 320, height: 240, frames: 30 });
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', output]).toString());
    expect(probe.streams.map((s: any) => s.codec_type).sort()).toEqual(['audio', 'video']);
    // 상자 안의 빨강/검정 경계가 평균색으로 뭉개졌는지: 한 화소를 읽어 본다
    const px = execFileSync('ffmpeg', ['-v', 'error', '-i', output, '-frames:v', '1', '-vf', 'format=rgb24,crop=2:2:150:90', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    expect(px[0]).toBeLessThan(230); // 원래는 순수 빨강(255,0,0)
    expect(px[0]).toBeGreaterThan(120); // 빨강 · 검정이 섞인 블록 평균
  });
});

describe('job runner', () => {
  let w: World;
  beforeAll(async () => {
    w = await makeWorld();
    // 2026-12-10 회의로 기본은 끔(0045). 처리기 코드는 남겨 두었으니 정책값을 켜고 확인한다
    await w.db.query(`update app_settings set value = 'true' where key = 'face_blur_auto_enabled'`);
  });

  async function queued(uid: string) {
    const pre = await w.json(
      await w.call('POST', '/uploads/presign', uid, { purpose: 'submission', fileName: 'p.mov', mimeType: 'video/quicktime', sizeBytes: 10, faceBlur: true }),
    );
    const path = (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [pre.mediaId])).rows[0]!.storage_path;
    w.storage.put(path, 10, 'video/quicktime');
    await w.call('POST', '/uploads/complete', uid, { mediaId: pre.mediaId, durationMs: 1000 });
    return { id: pre.mediaId as string, path };
  }

  function deps(over: Partial<WorkerDeps> = {}) {
    const deleted: string[] = [];
    const uploaded: string[] = [];
    const d: WorkerDeps = {
      db: w.db as any,
      inputUrl: async (p) => `https://signed/${p}`,
      upload: async (_local, p) => {
        uploaded.push(p);
        return 1234;
      },
      delete: async (p) => {
        deleted.push(p);
      },
      blur: async (_i, _o, onProgress) => {
        onProgress(0.5);
        return { width: 1280, height: 720, durationMs: 61_000 };
      },
      compress: async (_i, _o, _max, onProgress) => {
        onProgress(0.5);
        return { width: 1280, height: 720, durationMs: 61_000 };
      },
      tmpFile: () => '/tmp/x.mp4',
      removeTmp: async () => {},
      ...over,
    };
    return { d, deleted, uploaded };
  }

  it('replaces the original with the blurred file and notifies', async () => {
    const m = await queued('u-job');
    const { d, deleted, uploaded } = deps();
    expect(await processNextJob(d)).toBe(true);
    const row = (await w.db.query<any>('select * from media_files where id = $1', [m.id])).rows[0];
    expect(row).toMatchObject({ status: 'uploaded', mime_type: 'video/mp4', width: 1280, height: 720, duration_ms: 61000 });
    expect(Number(row.file_size)).toBe(1234);
    expect(row.storage_path).toMatch(/-face\.mp4$/);
    expect(uploaded).toEqual([row.storage_path]);
    expect(deleted).toEqual([m.path]);
    expect((await w.db.query<any>('select status from media_jobs where media_id = $1', [m.id])).rows[0].status).toBe('done');
    const n = (await w.db.query<any>(`select n.title from notifications n join users u on u.id = n.user_id where u.firebase_uid = 'u-job'`)).rows;
    expect(n.map((x: any) => x.title)).toContain('얼굴 가리기가 끝났어요');
    // 이제 제출할 수 있다
    const order = await w.orderReady('u-job', 'video');
    const sent = await w.call('POST', `/orders/${order}/submissions`, 'u-job', { mediaId: m.id, faceConfirmed: true });
    expect(sent.status).toBe(201);
    // 선생님 화면의 '얼굴을 가린 영상' 표시는 이 값으로 정한다(익명 신청과는 따로)
    expect((await w.json(sent)).submission.media.faceBlur).toBe(true);
    expect(await processNextJob(d)).toBe(false);
  });

  it('retries and finally marks the file failed', async () => {
    const m = await queued('u-fail');
    const { d, deleted } = deps({ blur: async () => Promise.reject(new Error('boom')) });
    for (let i = 0; i < 3; i++) expect(await processNextJob(d)).toBe(true);
    expect(await processNextJob(d)).toBe(false);
    const job = (await w.db.query<any>('select * from media_jobs where media_id = $1', [m.id])).rows[0];
    expect(job).toMatchObject({ status: 'failed', attempts: 3, last_error: 'boom' });
    expect((await w.db.query<any>('select status from media_files where id = $1', [m.id])).rows[0].status).toBe('process_failed');
    expect(deleted).toEqual([m.path]);
  });

  it('rejects videos over the length limit found by the worker', async () => {
    const m = await queued('u-long');
    const { d } = deps({ blur: async () => ({ width: 2, height: 2, durationMs: 5400_001 }) });
    await processNextJob(d);
    expect((await w.db.query<any>('select status from media_files where id = $1', [m.id])).rows[0].status).toBe('process_failed');
  });

  async function plainVideo(uid: string, size = 5000) {
    const pre = await w.json(
      await w.call('POST', '/uploads/presign', uid, { purpose: 'submission', fileName: 'p.mp4', mimeType: 'video/mp4', sizeBytes: size }),
    );
    const path = (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [pre.mediaId])).rows[0]!.storage_path;
    w.storage.put(path, size, 'video/mp4');
    const done = await w.json(await w.call('POST', '/uploads/complete', uid, { mediaId: pre.mediaId, durationMs: 61_000 }));
    expect(done.media.status).toBe('uploaded'); // 압축을 기다리지 않고 바로 쓸 수 있다
    return { id: pre.mediaId as string, path };
  }

  it('compress: a plain video upload queues compression; a smaller result replaces the original', async () => {
    const m = await plainVideo('u-cmp');
    const job = (await w.db.query<any>(`select kind, status from media_jobs where media_id = $1`, [m.id])).rows;
    expect(job).toEqual([{ kind: 'compress', status: 'queued' }]);
    const { d, deleted, uploaded } = deps({ upload: async (_l, p) => (uploaded.push(p), 1200) });
    expect(await processNextJob(d)).toBe(true);
    const row = (await w.db.query<any>('select * from media_files where id = $1', [m.id])).rows[0];
    expect(row).toMatchObject({ status: 'uploaded', mime_type: 'video/mp4', width: 1280, height: 720 });
    expect(Number(row.file_size)).toBe(1200);
    expect(row.storage_path).toMatch(/-c\.mp4$/);
    expect(deleted).toEqual([m.path]);
    expect(await processNextJob(d)).toBe(false);
  });

  it('compress: keeps the original when the result is not smaller, and on failure', async () => {
    const m = await plainVideo('u-cmp2', 1000);
    const { d, deleted } = deps({ upload: async () => 5000 });
    await processNextJob(d);
    const row = (await w.db.query<any>('select storage_path, file_size from media_files where id = $1', [m.id])).rows[0];
    expect(row.storage_path).toBe(m.path);
    expect(deleted).toEqual([`${m.path.replace(/\.[a-z0-9]+$/i, '')}-c.mp4`]);

    const f = await plainVideo('u-cmp3');
    const bad = deps({ compress: async () => Promise.reject(new Error('nope')) });
    for (let i = 0; i < 3; i++) await processNextJob(bad.d);
    expect((await w.db.query<any>('select status from media_jobs where media_id = $1', [f.id])).rows[0].status).toBe('failed');
    expect((await w.db.query<any>('select status, storage_path from media_files where id = $1', [f.id])).rows[0]).toMatchObject({ status: 'uploaded', storage_path: f.path });
  });

  it('compress: no policy value → nothing is queued', async () => {
    await w.db.query(`delete from app_settings where key = 'video_compress_max_short_px'`);
    const m = await plainVideo('u-cmp4');
    expect((await w.db.query<any>('select 1 from media_jobs where media_id = $1', [m.id])).rows).toEqual([]);
    await w.db.query(`insert into app_settings (key, value) values ('video_compress_max_short_px', '720')`);
  });
});

describe.skipIf(!hasFfmpeg)('compressVideo with ffmpeg', () => {
  it('scales 1080p down to 720p and keeps audio', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cmp-'));
    const input = join(dir, 'in.mp4');
    const output = join(dir, 'out.mp4');
    execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=1920x1080:d=1:r=15', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
      '-c:v', 'libx264', '-crf', '10', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', input,
    ]);
    const r = await compressVideo(input, output, 720);
    expect(r).toMatchObject({ width: 1280, height: 720 });
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', output]).toString());
    expect(probe.streams.map((s: any) => s.codec_type).sort()).toEqual(['audio', 'video']);
    expect(outputSize(1080, 1920, 720)).toEqual({ width: 720, height: 1280 });
  });
});
