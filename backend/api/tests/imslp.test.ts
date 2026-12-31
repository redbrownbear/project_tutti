import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { imslpQueries, parseImslpFiles, setImslpFetcher } from '../src/lib/imslp.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

// 실제 곡 페이지(쇼팽 발라드 1번)를 줄인 것: 녹음 · 원곡 악보 · 편곡
const HTML = readFileSync(new URL('./data/imslp-ballade.html', import.meta.url), 'utf8');
const PAGE = 'Ballade No.1, Op.23 (Chopin, Frédéric)';

describe('IMSLP 검색어', () => {
  it.each([
    ['쇼팽 발라드 1번', 'Chopin Ballade No.1'],
    ['바흐 무반주 첼로 모음곡 1번 1악장', 'Bach Cello Suite No.1'],
    ['쇼팽 발라드 1번 사단조 작품번호 23', 'Chopin Ballade No.1 Op.23'],
    ['mozart k545', 'mozart K.545'],
    ['moonlight beethoven', 'Op.27 No.2 beethoven'],
  ])('%s', (raw, q) => expect(imslpQueries(raw)[0]).toBe(q));
  it('묶음 곡은 복수로 넓힌다', () => expect(imslpQueries('쇼팽 녹턴 2번 op 9')).toContain('Chopin Nocturnes Op.9'));
  it('번호 없이 적으면 묶음 곡부터, 낱곡도', () => expect(imslpQueries('쇼팽 녹턴')).toEqual(['Chopin Nocturnes', 'Chopin Nocturne']));
  it('바꿀 수 없는 말뿐이면 찾지 않는다', () => expect(imslpQueries('우리 학교 교가')).toEqual([]));
});

describe('IMSLP 판본', () => {
  it('PDF만, 페이지 순서대로, 편곡은 뒤에', () => {
    const f = parseImslpFiles(HTML);
    expect(f.slice(0, 2).map((x) => x.id)).toEqual([592517, 592488]);
    expect(f[1]).toEqual({
      id: 592488, name: 'Complete Score (color)', arrangement: null, sizeText: '12.29MB', pages: 17,
      edition: 'Leipzig: Breitkopf und Härtel, n.d. [1836]. Plate 5706.', copyright: 'Public Domain', downloads: 1140,
      group: null, editor: 'First edition (German)', notes: null,
      thumb: expect.stringMatching(/^https:\/\/(cdn\.)?imslp\.org\/images\/thumb\/\S+\.(png|jpg)$/), rating: null, ratings: 0, locked: false,
    });
    expect(f.some((x) => x.id === 514682)).toBe(false); // mp3
    const first = f.findIndex((x) => x.arrangement);
    expect(first).toBeGreaterThan(0);
    expect(f.slice(first).every((x) => x.arrangement)).toBe(true);
    expect(f.find((x) => x.id === 731152)?.arrangement).toBe('For Orchestra (Choe)');
  });
  it('별점과 막힌 파일', () => {
    const block = (id: number, title: string, arrow: string) => `<div class="we"><div id="IMSLP${id}"><a href="/wiki/Special:ImagefromIndex/${id}"><span title="${title}"><span class="${arrow}"></span>Score ${id}</a><a title="File:a.pdf">#${id}</a> - 1.00MB, 5 pp.</div></div>`;
    const f = parseImslpFiles(`<script>IMSLPRatings={"11":[6.5424,"153"]};</script><div class="jq-ui-tabs" id="tabScore1">${block(11, 'Download this file', 'we_file_dlarrow')}${block(12, 'This file is currently blocked pending copyright review', 'we_file_dlarrow_blocked')}`);
    expect(f.map((x) => [x.name, x.rating, x.ratings, x.locked])).toEqual([['Score 11', 3.3, 153, false], ['Score 12', null, 0, true]]);
  });
  it('모르는 페이지는 빈 목록', () => expect(parseImslpFiles('<html>captcha</html>')).toEqual([]));
});

describe('IMSLP 악보로 코멘트 신청', () => {
  let w: World;
  const B = 'im-buyer';
  const E = 'w-expert';
  let down = false;
  beforeAll(() => {
    setImslpFetcher(async (url) => {
      if (down) throw new Error('down');
      if (!url.includes('/api.php')) return HTML;
      const q = new URL(url).searchParams.get('gsrsearch') ?? '';
      return JSON.stringify(q.includes('Ballade') ? { query: { pages: { 2: { title: 'Fantasy on Ballade (Other, Man)' }, 1: { title: PAGE }, 3: { title: 'Category talk' } } } } : []);
    });
  });
  afterAll(() => setImslpFetcher(null));
  beforeEach(async () => {
    down = false;
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
  });
  const audio = () => w.upload(B, { fileName: 'p.mp3', mimeType: 'audio/mpeg' });
  async function paid() {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    expect((await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw })).status).toBe(200);
    return id as string;
  }

  it('곡 찾기 → 판본 → 제출, 선생님은 수락 뒤에 주소를 본다. 다시 올려도 이어진다', async () => {
    expect((await w.call('GET', '/imslp/works?q=x', undefined)).status).toBe(401);
    const works = (await w.json(await w.call('GET', `/imslp/works?q=${encodeURIComponent('쇼팽 발라드 1번')}`, B))).works;
    expect(works.map((x: { page: string }) => x.page)).toEqual([PAGE, 'Fantasy on Ballade (Other, Man)']);
    const files = (await w.json(await w.call('GET', `/imslp/scores?page=${encodeURIComponent(PAGE)}`, B))).files;
    const file = files.find((x: { id: number }) => x.id === 592488);
    expect(file.url).toBe('https://imslp.org/wiki/Special:ImagefromIndex/592488');

    const id = await paid();
    const r = await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await audio(), scoreImslp: { page: PAGE, fileId: 592488 } });
    expect(r.status).toBe(201);
    const list = async (uid: string) => (await w.json(await w.call('GET', `/orders/${id}/submissions`, uid))).submissions;
    expect(await list(E)).toEqual([]);
    expect((await w.call('POST', `/orders/${id}/review/start`, E)).status).toBe(200);
    expect((await list(E))[0]).toMatchObject({ score: null, scoreImslp: { page: PAGE, id: 592488, pages: 17, url: file.url } });

    expect((await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '소리가 작아요' })).status).toBe(200);
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await audio() })).status).toBe(201);
    expect((await list(E))[1]).toMatchObject({ scoreImslp: { id: 592488 }, carried: { media: false, score: true } });
  });

  it('없는 판본 · 파일과 함께 · 곡이 아닌 주소는 거절, IMSLP가 안 되면 503', async () => {
    const id = await paid();
    const send = async (body: object) => w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await audio(), ...body });
    expect((await send({ scoreImslp: { page: PAGE, fileId: 1 } })).status).toBe(400);
    expect((await send({ scoreImslp: { page: 'Main Page', fileId: 592488 } })).status).toBe(400);
    const pdf = await w.upload(B, { fileName: 's.pdf', mimeType: 'application/pdf' });
    expect((await send({ scoreMediaId: pdf, scoreImslp: { page: PAGE, fileId: 592488 } })).status).toBe(400);
    down = true;
    expect((await w.call('GET', '/imslp/works?q=Liszt', B)).status).toBe(503);
  });
});
