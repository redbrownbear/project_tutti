import { createHash } from 'node:crypto';
import type { Db } from '../../lib/db/types.js';
import { kstDate } from '../../lib/kst.js';
import { findDates, htmlToText, pickCandidate } from './extract.js';

/** 페이지 받기. 테스트는 가짜를 넘긴다. */
export type FetchPage = (url: string) => Promise<{ status: number; body: string }>;

const UA = 'LessonLinkBot/1.0 (+https://lesson-link.co)';
const MAX_BYTES = 2_000_000;

export const defaultFetchPage: FetchPage = async (url) => {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, body: buf.subarray(0, MAX_BYTES).toString('utf8') };
};

/** robots.txt에서 모든 로봇(*) 또는 우리 로봇에게 막힌 경로인지. 못 읽으면 허용으로 본다(표준 관례). */
export function robotsAllows(robots: string, path: string): boolean {
  let applies = false;
  let any = false;
  const rules: { allow: boolean; prefix: string }[] = [];
  for (const raw of robots.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === 'user-agent') {
      if (any) {
        // 새 묶음 시작
        any = false;
        applies = false;
      }
      if (value === '*' || value.toLowerCase().startsWith('lessonlinkbot')) applies = true;
    } else if (key === 'allow' || key === 'disallow') {
      any = true;
      if (applies && value) rules.push({ allow: key === 'allow', prefix: value.replace(/\*$/, '') });
    }
  }
  // 가장 긴 규칙이 이긴다
  const hit = rules.filter((r) => path.startsWith(r.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  return !hit || hit.allow;
}

type SourceRow = { id: string; name: string; url: string; last_hash: string | null };

export type CollectResult = { checked: number; unchanged: number; blocked: number; errors: number; candidates: number };

/**
 * 공식 페이지를 하나씩 읽는다(사이트마다 하루 한 번, 사이 1초). 본문이 바뀐 페이지에서만 후보를 만든다.
 * 이미 같은 시작일 후보 · 일정이 있으면 새로 만들지 않는다.
 */
export async function collectCompetitions(
  db: Db,
  fetchPage: FetchPage = defaultFetchPage,
  opts: { today?: string; pauseMs?: number; force?: boolean } = {},
): Promise<CollectResult> {
  const today = opts.today ?? kstDate(Date.now());
  const { rows } = await db.query<SourceRow>(
    `select id, name, url, last_hash from competition_sources
      where is_active and (last_checked_at is null or last_checked_at < now() - interval '20 hours' or $1)
      order by last_checked_at nulls first limit 100`,
    [opts.force === true],
  );
  const result: CollectResult = { checked: 0, unchanged: 0, blocked: 0, errors: 0, candidates: 0 };
  const robotsCache = new Map<string, string>();
  for (const src of rows) {
    result.checked++;
    const mark = (status: string, error: string | null, hash?: string) =>
      db.query(
        `update competition_sources set last_checked_at = now(), last_status = $2, last_error = $3, last_hash = coalesce($4, last_hash) where id = $1`,
        [src.id, status, error, hash ?? null],
      );
    try {
      const u = new URL(src.url);
      if (!robotsCache.has(u.origin)) {
        const r = await fetchPage(`${u.origin}/robots.txt`).catch(() => ({ status: 0, body: '' }));
        robotsCache.set(u.origin, r.status === 200 ? r.body : '');
      }
      if (!robotsAllows(robotsCache.get(u.origin)!, u.pathname + u.search)) {
        result.blocked++;
        await mark('blocked', 'robots.txt가 막아 둔 주소예요.');
        continue;
      }
      const page = await fetchPage(src.url);
      if (page.status !== 200) throw new Error(`HTTP ${page.status}`);
      const text = htmlToText(page.body);
      const hash = createHash('sha256').update(text).digest('hex');
      if (hash === src.last_hash && !opts.force) {
        result.unchanged++;
        await mark('unchanged', null);
        continue;
      }
      const cand = pickCandidate(findDates(text), today, src.name);
      if (cand) {
        const inserted = await db.query(
          `insert into schedule_candidates (source_id, title, starts_on, ends_on, apply_ends_on, url, snippet)
           select $1, $2, $3, $4, $5, $6, $7
            where not exists (select 1 from schedules where source_id = $1 and starts_on = $3)
           on conflict (source_id, starts_on) do nothing
           returning id`,
          [src.id, src.name.includes(cand.startsOn.slice(0, 4)) ? src.name : `${src.name} ${cand.startsOn.slice(0, 4)}`, cand.startsOn, cand.endsOn, cand.applyEndsOn, src.url, cand.snippet],
        );
        result.candidates += inserted.rows.length;
      }
      await mark('ok', cand ? null : '앞으로의 날짜를 찾지 못했어요.', hash);
    } catch (err) {
      result.errors++;
      await mark('error', (err instanceof Error ? err.message : String(err)).slice(0, 500));
    }
    if (opts.pauseMs !== 0) await new Promise((r) => setTimeout(r, opts.pauseMs ?? 1000));
  }
  return result;
}
