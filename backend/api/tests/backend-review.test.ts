// 서버 점검(2026-12-29)에서 바꾼 것: 조회 묶기 · 기간 계산 · 예약 작업 단계 나누기 · 한 요청에 로그인 확인 한 번.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isYmd } from '../src/lib/kst.js';
import { periodRange } from '../src/modules/admin/sales.js';
import { getExpertCards } from '../src/modules/experts/search.js';
import { runOrderJobs } from '../src/modules/jobs/service.js';
import type { Db } from '../src/lib/db/types.js';
import { createApp } from '../src/app.js';
import { fakeVerify, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('한국 시간 날짜 · 기간', () => {
  it('달력에 없는 날짜는 받지 않는다', () => {
    expect(['2026-12-29', '2028-02-29'].map(isYmd)).toEqual([true, true]);
    expect(['2026-02-31', '2027-02-29', '2026-13-01', '2026-1-1', '', '2026-12-29 '].map(isYmd)).toEqual([false, false, false, false, false, false]);
  });

  it('한 해 · 한 달을 한국 자정 기준 [시작, 끝)으로 바꾼다', () => {
    expect(periodRange({ year: null, month: null })).toEqual([null, null]);
    expect(periodRange({ year: 2026, month: null })).toEqual(['2025-12-31T15:00:00.000Z', '2026-12-31T15:00:00.000Z']);
    expect(periodRange({ year: 2026, month: 2 })).toEqual(['2026-01-31T15:00:00.000Z', '2026-02-28T15:00:00.000Z']);
    expect(periodRange({ year: 2026, month: 12 })).toEqual(['2026-11-30T15:00:00.000Z', '2026-12-31T15:00:00.000Z']);
  });
});

describe('서버 점검에서 바꾼 조회', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ jobsToken: 'j' });
  });

  it('통계: 한국 자정에 날짜가 바뀌고, 자료가 없는 날도 0으로 나온다', async () => {
    const id = await w.userId('stat-user');
    await w.db.query(`update users set created_at = '2024-03-09T14:59:59Z' where id = $1`, [id]); // 한국 3월 9일 23:59:59
    const late = await w.userId('stat-late');
    await w.db.query(`update users set created_at = '2024-03-09T15:00:00Z' where id = $1`, [late]); // 한국 3월 10일 0시
    const { days } = await w.json(await w.call('GET', '/admin/stats?from=2024-03-08&to=2024-03-10', 'w-admin'));
    expect(days.map((d: { day: string; signups: number }) => [d.day, d.signups])).toEqual([['2024-03-08', 0], ['2024-03-09', 1], ['2024-03-10', 1]]);
    expect(days[0]).toEqual({ day: '2024-03-08', orders: 0, paidKrw: 0, refundedKrw: 0, signups: 0, completed: 0 });
  });

  it('통계: 1년이 넘는 기간 · 없는 날짜 · 뒤집힌 기간은 조회하지 않고 400', async () => {
    const status = async (q: string) => (await w.call('GET', `/admin/stats?${q}`, 'w-admin')).status;
    expect(await status('from=2024-01-01&to=2024-12-31')).toBe(200); // 366일
    expect(await status('from=2024-01-01&to=2025-01-01')).toBe(400);
    expect(await status('from=1900-01-01&to=2026-12-29')).toBe(400);
    expect(await status('from=2026-02-31&to=2026-03-01')).toBe(400);
    expect(await status('from=2026-03-02&to=2026-03-01')).toBe(400);
  });

  it('처음 접수한 때(submitted_at)는 한 번만 적고, 자료를 다시 올려도 그대로 둔다', async () => {
    const orderId = await w.orderReady('buyer1');
    const at = async () => (await w.db.query<{ t: string | null }>(`select submitted_at::text as t from orders where id = $1`, [orderId])).rows[0]!.t;
    expect(await at()).toBeNull();
    const submit = async (fileName: string) =>
      (await w.call('POST', `/orders/${orderId}/submissions`, 'buyer1', { mediaId: await w.upload('buyer1', { fileName }) })).status;
    expect(await submit('one.mp3')).toBe(201);
    const first = await at();
    expect(first).not.toBeNull();
    // 상태 기록에 남은 첫 접수 시각과 같다(선생님 회신 시간이 이 값으로 계산된다)
    const history = await w.db.query<{ same: boolean }>(
      `select (o.submitted_at = (select min(h.created_at) from order_status_history h where h.order_id = o.id and h.to_status = 'submitted')) as same from orders o where o.id = $1`,
      [orderId],
    );
    expect(history.rows[0]!.same).toBe(true);
    await w.db.query(`update orders set status = 'revision_requested' where id = $1`, [orderId]);
    expect(await submit('two.mp3')).toBe(201);
    expect(await at()).toBe(first);
  });

  it('선생님 여러 명을 한 번에 읽는다: 공개된 선생님만, 찜 목록은 최근에 찜한 순서', async () => {
    const extra: string[] = [];
    for (const uid of ['t-a', 't-b', 't-hidden']) {
      const { profile } = await w.json(await w.call('POST', '/experts/profile', uid, { displayName: uid, lessonModes: ['comment'] }));
      if (uid !== 't-hidden') await w.db.query(`update expert_profiles set status = 'approved' where user_id = $1`, [profile.id]);
      extra.push(profile.id);
    }
    const [a, b, hidden] = extra as [string, string, string];
    let queries = 0;
    const counting = { exec: w.db.exec.bind(w.db), query: <T>(s: string, p?: unknown[]) => (queries++, w.db.query<T>(s, p)) } as unknown as Db;
    const found = await getExpertCards(counting, [a, hidden, b, w.expertId]);
    expect([...found.keys()].sort()).toEqual([a, b, w.expertId].sort());
    // 정책값(새로 합류 기준) 한 번 + 선생님 한 번. 사람 수만큼 늘지 않는다
    expect(queries).toBe(2);

    const buyer = await w.userId('fav-buyer');
    for (const [i, id] of [b, w.expertId, hidden, a].entries()) {
      await w.db.query(`insert into favorites (user_id, expert_id, created_at) values ($1, $2, now() - make_interval(mins => $3))`, [buyer, id, 10 - i]);
    }
    const fav = await w.json(await w.call('GET', '/me/favorites', 'fav-buyer'));
    expect(fav.experts.map((e: { id: string }) => e.id)).toEqual([a, w.expertId, b]);
  });

  it('한 요청에서 로그인 확인은 한 번만 하고, 관리자 주소는 회원용 확인으로 대신하지 않는다', async () => {
    let verified = 0;
    const app = createApp({ verifyIdToken: (t) => (verified++, fakeVerify(t)), db: w.db, storage: w.storage });
    const get = (path: string, uid: string) => app.request(path, { headers: { authorization: `Bearer ok:${uid}` } });
    expect((await get('/orders', 'buyer1')).status).toBe(200);
    expect(verified).toBe(1);
    verified = 0;
    expect((await get('/settlements', 'w-expert')).status).toBe(200);
    expect(verified).toBe(1);
    expect((await get('/admin/users', 'buyer1')).status).toBe(403);
    expect((await get('/orders', 'w-admin')).status).toBe(403); // 관리자 계정은 일반 주소에 들어오지 못한다
    expect((await app.request('/orders')).status).toBe(401);
  });
});

describe('예약 작업', () => {
  it('주문 작업: 한 단계가 통째로 실패해도 다음 단계는 그대로 돈다', async () => {
    const w = await makeWorld({ jobsToken: 'j' });
    const orderId = await w.orderReady('buyer1');
    const media = await w.upload('buyer1');
    await w.call('POST', `/orders/${orderId}/submissions`, 'buyer1', { mediaId: media });
    await w.db.query(`update orders set status = 'feedback_completed', delivered_at = now() - interval '60 days' where id = $1`, [orderId]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    // 첫 단계(마감 초과 환불)의 조회만 실패하게
    const failing: Db = {
      exec: (sql) => w.db.exec(sql),
      query: <T>(sql: string, params?: unknown[]) => {
        if (sql.includes(`status in ('submitted', 'in_review') and due_at <= now() order by due_at`)) return Promise.reject(new Error('boom'));
        return w.db.query<T>(sql, params);
      },
      transaction: (fn) => w.db.transaction((tx) => fn(tx)) as never,
    };
    const r = await runOrderJobs(failing, undefined);
    expect(r).toMatchObject({ overdueRefunded: 0, autoConfirmed: 1, errors: 1 });
    expect((await w.db.query<{ status: string }>('select status from orders where id = $1', [orderId])).rows[0]!.status).toBe('completed');
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('파일 작업: 몇 개가 지워지지 않아도 나머지는 지우고, 실패한 파일마다 이유와 횟수를 남긴다', async () => {
    const w = await makeWorld({ jobsToken: 'j' });
    const ids: string[] = [];
    for (let i = 0; i < 13; i++) ids.push(await w.upload('buyer1', { fileName: `t${i}.mp3` })); // 한 번에 10개씩 지우므로 두 묶음
    await w.db.query(`update media_files set expires_at = now() - interval '1 hour' where id = any($1::uuid[])`, [ids]);
    const path = async (id: string) => (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [id])).rows[0]!.storage_path;
    const bad = [ids[0]!, ids[12]!];
    for (const id of bad) w.storage.failDeleteOf(await path(id));
    const run = async () => w.json(await w.call('POST', '/jobs/files', undefined, undefined, { 'x-jobs-token': 'j' }));
    expect(await run()).toMatchObject({ expired: 13, deleted: 11, deleteFailed: 2 });
    const left = await w.db.query<{ id: string; delete_attempts: number; last_delete_error: string }>(
      `select id, delete_attempts, last_delete_error from media_files where status = 'delete_failed' order by id`,
    );
    expect(left.rows).toEqual([...bad].sort().map((id) => ({ id, delete_attempts: 1, last_delete_error: 'delete failed' })));
    expect(await run()).toMatchObject({ expired: 0, deleted: 0, deleteFailed: 2 });
  });
});
