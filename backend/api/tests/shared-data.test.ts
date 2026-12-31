import { describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';

const JOBS = 'jobs-secret';
const H = { 'x-jobs-token': JOBS };

describe('공용 데이터 옮기기(DEV → LIVE)', () => {
  it('분야 · FAQ · 정책 · 학교 · 일정을 옮기고, 분야 id는 slug로 맞춘다. 두 번 해도 같다', async () => {
    const dev = await makeWorld({ jobsToken: JOBS });
    const live = await makeWorld({ jobsToken: JOBS });
    const q = <T>(w: typeof dev, sql: string, p: unknown[] = []) => w.db.query<T & Record<string, unknown>>(sql, p).then((r) => r.rows);

    // DEV: 마이그레이션이 넣은 분야 id를 LIVE와 다르게 만든다(실제 두 환경처럼)
    const [parent] = await q<{ id: string; slug: string }>(dev, `select id, slug from categories where parent_id is null order by sort_order limit 1`);
    const [child] = await q<{ id: string }>(
      dev,
      `insert into categories (parent_id, slug, name, sort_order) values ($1, 'test_new_cat', '새 분야', 99) returning id`,
      [parent!.id],
    );
    await q(dev, `insert into categories (parent_id, slug, name) values ($1, 'test_leaf', '잎 분야')`, [child!.id]);
    await q(dev, `update categories set name = '이름 바꿈' where id = $1`, [parent!.id]);
    await q(dev, `insert into faqs (category, question, answer) values ('etc', '질문?', '답')`);
    await q(dev, `insert into app_settings (key, value) values ('test_shared', '{"a":[1,2]}') on conflict (key) do update set value = excluded.value`);
    await q(dev, `insert into schools (name, short_name) values ('테스트음대', '테음')`);
    await q(dev, `insert into schedules (category_id, kind, title, starts_on) values ($1, 'competition', '콩쿠르', '2027-01-02')`, [child!.id]);
    // 콩쿠르 출처를 가리키는 일정: 출처 id도 환경마다 다르다(LIVE에 같은 url 출처가 먼저 있음)
    const srcUrl = 'https://example.org/test-competition';
    await q(live, `insert into competition_sources (name, scope, url) values ('LIVE 출처', 'domestic', $1)`, [srcUrl]);
    const [devSrc] = await q<{ id: string }>(dev, `insert into competition_sources (name, scope, url) values ('DEV 출처', 'domestic', $1) returning id`, [srcUrl]);
    await q(dev, `insert into schedules (kind, title, starts_on, source_id) values ('competition', '출처 일정', '2027-02-03', $1)`, [devSrc!.id]);

    const exp = await dev.call('GET', '/jobs/shared-data', undefined, undefined, H);
    expect(exp.status).toBe(200);
    const data = await dev.json(exp);
    expect((await live.call('GET', '/jobs/shared-data')).status).toBe(401);

    const res = await live.json(await live.call('POST', '/jobs/shared-data', undefined, data, H));
    // 기본 FAQ 18개는 두 환경에 같은 id로 있어 겹치지 않는다
    expect(res.faqs).toEqual({ inserted: 1, updated: 18 });
    expect(res.schedules).toEqual({ inserted: 2, updated: 0 });
    const [ls] = await q<{ id: string; name: string }>(live, `select id, name from competition_sources where url = $1`, [srcUrl]);
    expect(ls!.name).toBe('DEV 출처');
    const [lsch] = await q<{ source_id: string }>(live, `select source_id from schedules where title = '출처 일정'`);
    expect(lsch!.source_id).toBe(ls!.id);

    const [lp] = await q<{ id: string; name: string }>(live, `select id, name from categories where slug = $1`, [parent!.slug]);
    expect(lp!.name).toBe('이름 바꿈');
    const [lc] = await q<{ id: string; parent_id: string }>(live, `select id, parent_id from categories where slug = 'test_new_cat'`);
    expect(lc!.parent_id).toBe(lp!.id);
    const [leaf] = await q<{ parent_id: string }>(live, `select parent_id from categories where slug = 'test_leaf'`);
    expect(leaf!.parent_id).toBe(lc!.id);
    const [sc] = await q<{ category_id: string }>(live, `select category_id from schedules where title = '콩쿠르'`);
    expect(sc!.category_id).toBe(lc!.id);
    const [st] = await q<{ value: unknown }>(live, `select value from app_settings where key = 'test_shared'`);
    expect(st!.value).toEqual({ a: [1, 2] });
    expect(await q(live, `select 1 from schools where name = '테스트음대'`)).toHaveLength(1);

    const again = await live.json(await live.call('POST', '/jobs/shared-data', undefined, data, H));
    expect(again.faqs).toEqual({ inserted: 0, updated: 19 });
    expect(await q(live, `select 1 from faqs`)).toHaveLength((await q(dev, `select 1 from faqs`)).length);
  }, 30_000);

  it('형식이 아니면 400', async () => {
    const w = await makeWorld({ jobsToken: JOBS });
    expect((await w.call('POST', '/jobs/shared-data', undefined, { nope: 1 }, H)).status).toBe(400);
  });
});
