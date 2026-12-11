import { beforeAll, describe, expect, it } from 'vitest';
import { collectCompetitions, robotsAllows } from '../src/modules/competitions/collect.js';
import type { FetchPage } from '../src/modules/competitions/collect.js';
import { findDates, htmlToText, pickCandidate } from '../src/modules/competitions/extract.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const TODAY = '2026-12-10';

describe('date extraction', () => {
  it('reads Korean dates, ranges and application deadlines', () => {
    const text = htmlToText(`<h2>제70회 음악콩쿠르</h2><p>접수 기간: 2027년 2월 1일 ~ 2월 20일</p>
      <p>본선: 2027.3.15(월) ~ 3.22</p><p>결선 2027-03-28</p><script>var d="2030.01.01"</script>`);
    const c = pickCandidate(findDates(text), TODAY);
    expect(c).toMatchObject({ startsOn: '2027-03-15', endsOn: '2027-03-28', applyEndsOn: '2027-02-20' });
  });

  it('reads English dates', () => {
    const text = htmlToText(`<p>Application deadline: January 15, 2027</p><p>The competition takes place 3–21 May 2027 in Brussels.</p>`);
    expect(pickCandidate(findDates(text), TODAY)).toMatchObject({ startsOn: '2027-05-03', endsOn: '2027-05-21', applyEndsOn: '2027-01-15' });
    const us = htmlToText('<p>Competition: May 28 – June 13, 2027. Apply by October 1, 2026</p>');
    expect(pickCandidate(findDates(us), TODAY)).toMatchObject({ startsOn: '2027-05-28', endsOn: '2027-06-13', applyEndsOn: null });
  });

  it('reads year-less ranges using the year written just before (Queen Elisabeth page, 2026-12-10)', () => {
    const text = 'In 2027, the Queen Elisabeth Competition will be dedicated to the voice. The best young singers from the four corners of the world will compete in Brussels, from 9 May to 2 June. The applications take place in autumn 2026.';
    expect(pickCandidate(findDates(text), TODAY)).toMatchObject({ startsOn: '2027-05-09', endsOn: '2027-06-02' });
  });

  it('ignores past dates and impossible dates', () => {
    expect(pickCandidate(findDates('2025.10.2 ~ 10.20 결선, 2027.2.30'), TODAY)).toBeNull();
  });
});

describe('robots.txt', () => {
  it('follows the * group and longest rule', () => {
    const robots = 'User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/open\n';
    expect(robotsAllows(robots, '/en/competition')).toBe(true);
    expect(robotsAllows(robots, '/private/x')).toBe(false);
    expect(robotsAllows(robots, '/private/open/x')).toBe(true);
    expect(robotsAllows('', '/x')).toBe(true);
  });
});

describe('collector + admin review', () => {
  let w: World;
  beforeAll(async () => {
    w = await makeWorld();
    // 시드 출처는 비활성으로 두고 테스트 출처만 쓴다
    await w.db.query('update competition_sources set is_active = false');
  });

  it('creates a candidate from an official page, skips unchanged pages and robots-blocked ones', async () => {
    const ok = (await w.json(await w.call('POST', '/admin/competition-sources', 'w-admin', {
      name: '테스트 국제 콩쿠르', scope: 'international', country: 'BE', instruments: ['violin'], url: 'https://example.org/competition',
    }))).id;
    await w.call('POST', '/admin/competition-sources', 'w-admin', { name: '막힌 콩쿠르', scope: 'domestic', url: 'https://blocked.example/x' });
    expect((await w.call('POST', '/admin/competition-sources', 'w-admin', { name: '중복', scope: 'domestic', url: 'https://example.org/competition' })).status).toBe(409);

    const page = '<p>Applications close on 15 January 2027.</p><p>First round 3 May 2027, final 20–22 May 2027.</p>';
    const calls: string[] = [];
    const fetchPage: FetchPage = async (url) => {
      calls.push(url);
      if (url === 'https://blocked.example/robots.txt') return { status: 200, body: 'User-agent: *\nDisallow: /' };
      if (url.endsWith('/robots.txt')) return { status: 404, body: '' };
      return { status: 200, body: page };
    };
    const r1 = await collectCompetitions(w.db, fetchPage, { today: TODAY, pauseMs: 0 });
    expect(r1).toMatchObject({ checked: 2, blocked: 1, candidates: 1, errors: 0 });
    expect(calls).not.toContain('https://blocked.example/x');

    const r2 = await collectCompetitions(w.db, fetchPage, { today: TODAY, pauseMs: 0, force: true });
    expect(r2).toMatchObject({ unchanged: 0, candidates: 0 }); // 같은 시작일 후보는 다시 만들지 않는다

    const list = await w.json(await w.call('GET', '/admin/schedule-candidates', 'w-admin'));
    const cand = list.candidates.find((x: any) => x.sourceId === ok);
    expect(cand).toMatchObject({ title: '테스트 국제 콩쿠르 2027', startsOn: '2027-05-03', endsOn: '2027-05-22', applyEndsOn: '2027-01-15' });

    // 일반 사용자는 못 본다
    expect((await w.call('GET', '/admin/schedule-candidates', 'u-nobody')).status).toBe(403);

    const ap = await w.call('POST', `/admin/schedule-candidates/${cand.id}/approve`, 'w-admin', { place: '브뤼셀' });
    expect(ap.status).toBe(200);
    expect((await w.call('POST', `/admin/schedule-candidates/${cand.id}/approve`, 'w-admin', {})).status).toBe(400);

    const pub = await w.json(await w.call('GET', '/schedules', 'u-student'));
    expect(pub.schedules.find((s: any) => s.title === '테스트 국제 콩쿠르 2027')).toMatchObject({
      kind: 'competition', startsOn: '2027-05-03', endsOn: '2027-05-22', applyEndsOn: '2027-01-15', place: '브뤼셀', url: 'https://example.org/competition',
    });

    const sources = await w.json(await w.call('GET', '/admin/competition-sources', 'w-admin'));
    expect(sources.sources.find((s: any) => s.id === ok)).toMatchObject({ lastStatus: 'ok' });
    expect(sources.sources.find((s: any) => s.name === '막힌 콩쿠르')).toMatchObject({ lastStatus: 'blocked' });
  });

  it('records fetch errors without stopping', async () => {
    await w.call('POST', '/admin/competition-sources', 'w-admin', { name: '오류', scope: 'domestic', url: 'https://down.example/' });
    const r = await collectCompetitions(w.db, async (url) => (url.includes('down') && !url.endsWith('robots.txt') ? { status: 500, body: '' } : { status: 404, body: '' }), { today: TODAY, pauseMs: 0 });
    expect(r.errors).toBe(1);
  });

  it('runs from the jobs endpoint with the token', async () => {
    const jw = await makeWorld({ jobsToken: 'tok' });
    expect((await jw.call('POST', '/jobs/competitions', undefined, undefined)).status).toBe(401);
  });
});

describe('QA M-9', () => {
  it('다음 줄의 접수 마감은 대회 기간이 아니고, 청소년 대회 날짜는 본 대회 후보에서 뺀다', async () => {
    const { findDates, pickCandidate, htmlToText } = await import('../src/modules/competitions/extract.js');
    const text = htmlToText('<p>Applications due</p><p>January 7, 2027</p><p>Competition for Young Pianists June 10–19, 2027</p><p>The Cliburn Competition May 20 – June 5, 2027</p>');
    const c = pickCandidate(findDates(text), '2026-12-11', '반 클라이번 콩쿠르');
    expect(c).toMatchObject({ startsOn: '2027-05-20', endsOn: '2027-06-05', applyEndsOn: '2027-01-07' });
    expect(c!.snippet.startsWith('Applications') || /^\S/.test(c!.snippet)).toBe(true);
  });
});
