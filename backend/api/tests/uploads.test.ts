import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { fakeVerify, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { freshDb } from './helpers.js';

let w: World;

beforeAll(async () => {
  w = await makeWorld();
});

async function presign(uid: string, body: Record<string, unknown>) {
  return w.call('POST', '/uploads/presign', uid, {
    purpose: 'submission',
    fileName: 'a.mp3',
    mimeType: 'audio/mpeg',
    sizeBytes: 1000,
    ...body,
  });
}

async function pathOf(mediaId: string) {
  return (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [mediaId]))
    .rows[0]!.storage_path;
}

describe('presign', () => {
  it('needs login', async () => {
    expect((await w.call('POST', '/uploads/presign', undefined, {})).status).toBe(401);
  });

  it('gives an upload URL with the size limit and records a pending file', async () => {
    const res = await presign('u-a', {});
    expect(res.status).toBe(201);
    const body = await w.json(res);
    expect(body.fileType).toBe('audio');
    expect(body.upload).toMatchObject({ method: 'PUT', expiresInSec: 900 });
    expect(body.upload.headers['x-goog-content-length-range']).toBe('0,50000000');
    const row = (await w.db.query<any>('select * from media_files where id = $1', [body.mediaId])).rows[0];
    expect(row).toMatchObject({ status: 'pending_upload', file_type: 'audio', mime_type: 'audio/mpeg' });
    expect(row.storage_path).toMatch(new RegExp(`^uploads/[0-9a-f-]+/${body.mediaId}\\.mp3$`));
  });

  it('rejects types and extensions that are not allowed', async () => {
    expect((await presign('u-a', { mimeType: 'application/x-msdownload', fileName: 'a.exe' })).status).toBe(400);
    // MIME은 맞아도 확장자가 다르면 거부
    const res = await presign('u-a', { fileName: 'a.exe' });
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('upload.unsupported_type');
    expect((await presign('u-a', { fileName: 'noext' })).status).toBe(400);
  });

  it('rejects files over the configured size', async () => {
    const res = await presign('u-a', { sizeBytes: 50_000_001 });
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('upload.too_large');
  });

  it('allows only audio for voice feedback', async () => {
    expect((await presign('u-a', { purpose: 'voice_feedback', fileName: 'a.jpg', mimeType: 'image/jpeg' })).status).toBe(
      400,
    );
    expect((await presign('u-a', { purpose: 'voice_feedback' })).status).toBe(201);
  });

  it('rejects unknown purposes and odd input', async () => {
    expect((await presign('u-a', { purpose: 'profile' })).status).toBe(400);
    expect((await presign('u-a', { sizeBytes: 0 })).status).toBe(400);
    expect((await presign('u-a', { extra: 1 })).status).toBe(400);
  });

  it('limits unfinished uploads per hour', async () => {
    for (let i = 0; i < 30; i++) await presign('u-spam', {});
    const res = await presign('u-spam', {});
    expect(res.status).toBe(429);
  });

  it('refuses while limits are not configured', async () => {
    const bare = await makeWorld({ limits: false });
    const res = await bare.call('POST', '/uploads/presign', 'x', {
      purpose: 'submission',
      fileName: 'a.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 1,
    });
    expect(res.status).toBe(503);
    expect((await bare.json(res)).error.code).toBe('upload.limits_not_set');
  });

  it('returns 503 when no storage is configured', async () => {
    const app = createApp({ verifyIdToken: fakeVerify, db: await freshDb() });
    const res = await app.request('/uploads/presign', {
      method: 'POST',
      headers: { Authorization: 'Bearer ok:x', 'content-type': 'application/json' },
      body: JSON.stringify({ purpose: 'submission', fileName: 'a.mp3', mimeType: 'audio/mpeg', sizeBytes: 1 }),
    });
    expect(res.status).toBe(503);
  });
});

describe('complete', () => {
  it('checks the stored object and sets expiry from the retention setting', async () => {
    const { mediaId } = await w.json(await presign('u-b', {}));
    // 아직 안 올렸으면
    expect((await w.call('POST', '/uploads/complete', 'u-b', { mediaId })).status).toBe(409);
    w.storage.put(await pathOf(mediaId), 900, 'audio/mpeg');
    const res = await w.call('POST', '/uploads/complete', 'u-b', { mediaId, durationMs: 61000 });
    expect(res.status).toBe(200);
    const { media } = await w.json(res);
    expect(media).toMatchObject({ status: 'uploaded', fileSize: 900, durationMs: 61000 });
    const row = (
      await w.db.query<{ days: number }>(
        `select round(extract(epoch from expires_at - uploaded_at) / 86400)::int as days from media_files where id = $1`,
        [mediaId],
      )
    ).rows[0]!;
    expect(row.days).toBe(7);
    // 두 번 불러도 그대로
    expect((await w.call('POST', '/uploads/complete', 'u-b', { mediaId })).status).toBe(200);
  });

  it('only the owner can complete', async () => {
    const { mediaId } = await w.json(await presign('u-b', {}));
    w.storage.put(await pathOf(mediaId), 900, 'audio/mpeg');
    expect((await w.call('POST', '/uploads/complete', 'u-other', { mediaId })).status).toBe(404);
  });

  it('deletes an object that differs from what was declared', async () => {
    const { mediaId } = await w.json(await presign('u-b', {}));
    const path = await pathOf(mediaId);
    w.storage.put(path, 900, 'image/png');
    const res = await w.call('POST', '/uploads/complete', 'u-b', { mediaId });
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('upload.invalid_file');
    expect(w.storage.objects.has(path)).toBe(false);
    const row = (await w.db.query<any>('select status, deleted_at from media_files where id = $1', [mediaId])).rows[0];
    expect(row.status).toBe('deleted');
    expect(row.deleted_at).not.toBeNull();
  });

  it('voice feedback does not expire while its retention is undecided', async () => {
    const id = await w.upload('u-v', { purpose: 'voice_feedback' });
    const row = (await w.db.query<any>('select expires_at from media_files where id = $1', [id])).rows[0];
    expect(row.expires_at).toBeNull();
  });
});

describe('media access', () => {
  it('owner gets a short-lived URL, strangers get 404', async () => {
    const id = await w.upload('u-c');
    const res = await w.call('GET', `/media/${id}/access`, 'u-c');
    expect(res.status).toBe(200);
    const body = await w.json(res);
    expect(body.url).toMatch(/^memory:\/\/download\/uploads\//);
    expect(body.expiresInSec).toBe(300);
    expect((await w.call('GET', `/media/${id}/access`, 'u-stranger')).status).toBe(404);
    expect((await w.call('GET', `/media/not-a-uuid/access`, 'u-c')).status).toBe(404);
  });

  it('blocks expired files even before they are deleted', async () => {
    const id = await w.upload('u-c');
    await w.db.query(`update media_files set expires_at = now() - interval '1 minute' where id = $1`, [id]);
    const res = await w.call('GET', `/media/${id}/access`, 'u-c');
    expect(res.status).toBe(410);
    expect((await w.json(res)).error.code).toBe('media.expired');
  });

  it('pending uploads cannot be viewed', async () => {
    const { mediaId } = await w.json(await presign('u-c', {}));
    expect((await w.call('GET', `/media/${mediaId}/access`, 'u-c')).status).toBe(409);
  });
});

describe('QA C-1: image · PDF · audio uploads', () => {
  it('migrations give image, document and audio limits next to video', async () => {
    const db = await freshDb();
    const v = (await db.query<{ value: any }>(`select value from app_settings where key = 'upload_limits'`)).rows[0]!.value;
    expect(Object.keys(v).sort()).toEqual(['audio', 'document', 'image', 'video']);
    expect(v.image.mimeTypes).toContain('image/png');
    expect(v.document.mimeTypes).toEqual(['application/pdf']);
    expect(v.audio.extensions).toContain('wav');
  });

  it('accepts png/pdf for verification, png for note pages, guesses type from extension', async () => {
    expect((await presign('u-c1', { purpose: 'verification', fileName: 'a.png', mimeType: 'image/png' })).status).toBe(201);
    expect((await presign('u-c1', { purpose: 'verification', fileName: 'a.pdf', mimeType: 'application/pdf' })).status).toBe(201);
    expect((await presign('u-c1', { purpose: 'note_page', fileName: 'a.png', mimeType: 'image/png' })).status).toBe(201);
    const res = await presign('u-c1', { purpose: 'verification', fileName: 'scan.PDF', mimeType: 'application/octet-stream' });
    expect(res.status).toBe(201);
    const row = (await w.db.query<any>('select mime_type from media_files where id = $1', [(await w.json(res)).mediaId])).rows[0];
    expect(row.mime_type).toBe('application/pdf');
  });

  it('says which formats are allowed when it refuses', async () => {
    const res = await presign('u-c1', { purpose: 'note_page', fileName: 'a.pdf', mimeType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.message).toContain('png');
  });
});
