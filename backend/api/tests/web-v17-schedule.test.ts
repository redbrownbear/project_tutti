import { beforeEach, describe, expect, it } from 'vitest';
import { kstAt, kstDate } from '../src/lib/kst.js';
import { sendScheduleAlarms } from '../src/modules/ops/scheduleAlarms.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 웹 v17 시안과 한 번 더 대조해 넣은 것(2026-12-30): 일정 마감 알림 · 작년 기준 · 영상 심사, 보완 요청 쪽 표시, 이메일 공개 */
describe('일정 마감 알림', () => {
  let w: World;
  const U = 'sched-user';
  const day = (n: number) => kstDate(Date.now() + n * 86_400_000);
  const noon = () => kstAt(day(0), 12);
  const add = async (b: object) => (await w.json(await w.call('POST', '/admin/schedules', 'w-admin', { kind: 'competition', title: '서울국제음악콩쿠르', startsOn: day(40), ...b }))).id as string;
  const alarms = async () => (await w.db.query<{ title: string; body: string; link: string }>(`select title, body, link from notifications where kind = 'notice' order by created_at, title`)).rows;
  beforeEach(async () => {
    w = await makeWorld();
    await w.call('GET', '/auth/me', U);
  });

  it('접수 마감 3일 전 · 하루 전에 한 번씩, 켠 사람에게만', async () => {
    const id = await add({ applyEndsOn: day(3) });
    await add({ title: '알림 안 켠 대회', applyEndsOn: day(3) });
    expect((await w.call('PUT', `/me/schedules/${id}`, U)).status).toBe(200);
    expect(await sendScheduleAlarms(w.db, noon())).toBe(1);
    expect(await sendScheduleAlarms(w.db, noon())).toBe(0);
    const [n] = await alarms();
    expect(n).toMatchObject({ title: '접수 마감이 3일 남았어요', link: '#/schedules' });
    expect(n!.body).toMatch(/^서울국제음악콩쿠르 · \d+월 \d+일$/);
    // 이틀이 지나 하루 전이 된 것처럼: 같은 마감일에서 다음 알림
    await w.db.query('update schedule_follows set alarm_due = $1, alarm_days = 3', [day(1)]);
    await w.db.query('update schedules set apply_ends_on = $2 where id = $1', [id, day(1)]);
    expect(await sendScheduleAlarms(w.db, noon())).toBe(1);
    expect((await alarms()).map((x) => x.title)).toContain('접수 마감이 하루 남았어요');
    // 마감일이 미뤄지면 다시 3일 전에
    await w.db.query('update schedules set apply_ends_on = $2 where id = $1', [id, day(3)]);
    expect(await sendScheduleAlarms(w.db, noon())).toBe(1);
  });

  it('밤에는 보내지 않고, 작년 기준 일정과 꺼 둔 일정은 빠진다. 접수 마감이 없으면 시작일로 센다', async () => {
    const est = await add({ title: '작년 기준', startsOn: day(3), isEstimate: true });
    const off = await add({ title: '끈 것', startsOn: day(3) });
    const on = await add({ title: '시작일', startsOn: day(3), videoScreening: true });
    for (const id of [est, off, on]) await w.call('PUT', `/me/schedules/${id}`, U);
    await w.call('DELETE', `/me/schedules/${off}`, U);
    expect(await sendScheduleAlarms(w.db, kstAt(day(0), 23))).toBe(0);
    expect(await sendScheduleAlarms(w.db, noon())).toBe(1);
    expect((await alarms())[0]).toMatchObject({ title: '일정이 3일 남았어요' });
    const pub = (await w.json(await w.call('GET', '/schedules'))).schedules;
    expect(pub.find((s: any) => s.id === est)).toMatchObject({ isEstimate: true, videoScreening: false });
    expect(pub.find((s: any) => s.id === on)).toMatchObject({ isEstimate: false, videoScreening: true });
    // 올해 날짜가 정해지면 알림도 간다
    expect((await w.call('PATCH', `/admin/schedules/${est}`, 'w-admin', { isEstimate: false })).status).toBe(200);
    expect(await sendScheduleAlarms(w.db, noon())).toBe(1);
  });
});

describe('도착한 코멘트', () => {
  const B = 'pg-buyer';
  const E = 'w-expert';

  it('보완을 요청할 때 쪽을 가리킬 수 있고, 공개를 켠 선생님 이메일은 코멘트를 받은 학생만 본다', async () => {
    const w = await makeWorld();
    await w.call('PUT', '/experts/profile/contact', E, { phone: '01011112222', email: 'kim@coach.kr', emailPublic: true });
    const id = await w.orderReady(B);
    const order = async (uid: string) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
    expect((await order(B)).expertEmail).toBeNull();
    const sub = (await w.json(await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B) }))).submission.id;
    await w.call('POST', `/orders/${id}/review/start`, E);
    await w.call('POST', `/submissions/${sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await order(B)).expertEmail).toBeNull();
    expect((await w.call('POST', `/orders/${id}/review/finish`, E)).status).toBe(200);
    expect((await order(B)).expertEmail).toBe('kim@coach.kr');
    expect((await order(E)).expertEmail).toBeNull();

    expect((await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'marking', pageNo: 0 })).status).toBe(400);
    expect((await w.call('POST', `/orders/${id}/fix-request`, B, { reasonCode: 'marking', pageNo: 3 })).status).toBe(201);
    expect((await order(E)).fixRequest).toMatchObject({ reasonCode: 'marking', pageNo: 3 });

    await w.db.query(`update expert_profiles set anon_status = 'approved' where user_id = $1`, [w.expertId]);
    expect((await order(B)).expertEmail).toBeNull();
    await w.db.query(`update expert_profiles set anon_status = 'none', contact_email_public = false where user_id = $1`, [w.expertId]);
    expect((await order(B)).expertEmail).toBeNull();
  });
});
