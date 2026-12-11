import { beforeAll, describe, expect, it } from 'vitest';
import { youtubeIdOf } from '../src/lib/youtube.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

let w: World;
beforeAll(async () => {
  w = await makeWorld();
});

describe('youtubeIdOf', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?feature=x', 'dQw4w9WgXcQ'],
    ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('%s', (url, id) => expect(youtubeIdOf(url)).toBe(id));

  it.each(['https://vimeo.com/1', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://youtu.be/short', 'nope'])(
    'rejects %s',
    (url) => expect(youtubeIdOf(url)).toBeNull(),
  );
});

describe('youtube submissions', () => {
  it('accepts a YouTube link for a video order and shows it to the teacher', async () => {
    const order = await w.orderReady('u-yt', 'video');
    const bad = await w.call('POST', `/orders/${order}/submissions`, 'u-yt', { youtubeUrl: 'https://vimeo.com/123' });
    expect((await w.json(bad)).error.code).toBe('submission.youtube_invalid');
    const both = await w.call('POST', `/orders/${order}/submissions`, 'u-yt', {
      youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
      mediaId: '00000000-0000-4000-8000-000000000000',
    });
    expect((await w.json(both)).error.code).toBe('submission.source_required');

    const res = await w.call('POST', `/orders/${order}/submissions`, 'u-yt', {
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s',
      note: '2분부터 봐 주세요',
    });
    expect(res.status).toBe(201);
    const sub = (await w.json(res)).submission;
    expect(sub.youtube).toEqual({ id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(sub.media).toMatchObject({ id: null, fileType: 'video', expired: false });

    // 선생님은 수락한 뒤에 링크를 보고 시간 코멘트를 남길 수 있다
    expect((await w.json(await w.call('GET', `/orders/${order}/submissions`, 'w-expert'))).submissions).toEqual([]);
    expect((await w.call('POST', `/orders/${order}/review/start`, 'w-expert')).status).toBe(200);
    const list = await w.json(await w.call('GET', `/orders/${order}/submissions`, 'w-expert'));
    expect(list.submissions[0].youtube.id).toBe('dQw4w9WgXcQ');
    const c = await w.call('POST', `/submissions/${sub.id}/comments`, 'w-expert', { targetType: 'time', atMs: 125_000, body: '여기 템포' });
    expect(c.status).toBe(201);
  });

  it('refuses YouTube links for non-video services', async () => {
    const order = await w.orderReady('u-yt2', 'audio');
    const res = await w.call('POST', `/orders/${order}/submissions`, 'u-yt2', { youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' });
    expect((await w.json(res)).error.code).toBe('submission.media_type_mismatch');
  });
});
