/**
 * IMSLP(저작권이 끝난 악보를 모아 둔 외부 사이트)에서 곡과 악보(판본)를 찾는다.
 * 공개 검색 API와 곡 페이지만 읽는다. PDF는 IMSLP가 자동 내려받기를 막아 둬서(robots.txt) 가져오지 않고, 고른 판본의 주소만 남긴다.
 */
import { ApiError } from './errors.js';

const ORIGIN = 'https://imslp.org';
const TIMEOUT_MS = 10_000;
const CACHE_MS = 24 * 3600_000;
const CACHE_MAX = 200;
const MAX_FILES = 150;

/** scores = 곡 페이지에 있는 PDF 수(편곡 · 파트보 포함) */
export type ImslpWork = { page: string; title: string; composer: string; scores: number };
export type ImslpFile = {
  id: number;
  /** 악보 이름(IMSLP 글자 그대로): Complete Score 등 */
  name: string;
  /** 편곡 묶음 이름(For Orchestra 등). 원곡 악보면 null */
  arrangement: string | null;
  sizeText: string | null;
  pages: number | null;
  edition: string | null;
  copyright: string | null;
  downloads: number;
  /** 곡 페이지의 소제목(Complete · Selections 등). 편곡이면 편곡 묶음 이름 */
  group: string | null;
  editor: string | null;
  notes: string | null;
  /** 곡 페이지에 있는 첫 장 그림 주소. 우리 서버는 받지 않고 보는 사람 브라우저가 연다 */
  thumb: string | null;
  /** IMSLP 이용자 별점(10점 만점을 5점으로) · 평가 수. 평가가 없으면 null */
  rating: number | null;
  ratings: number;
  /** IMSLP가 저작권 확인 중이라 내려받기를 막아 둔 파일 */
  locked: boolean;
};
/** 제출물에 남기는 값(submissions.score_imslp) */
export type ImslpScore = Omit<ImslpFile, 'downloads' | 'group' | 'editor' | 'notes' | 'thumb' | 'rating' | 'ratings' | 'locked'> & { page: string };

type Fetcher = (url: string) => Promise<string>;
const defaultFetcher: Fetcher = async (url) => {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; score-search/1.0)', 'accept-language': 'en' },
  });
  if (!res.ok) throw new Error(`imslp ${res.status}`);
  return res.text();
};
let fetcher: Fetcher | null = defaultFetcher;
/** 테스트에서 바꿔 끼운다 */
export function setImslpFetcher(f: Fetcher | null) {
  fetcher = f;
  cache.clear();
}

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
  let value: T;
  try {
    value = await load();
  } catch (err) {
    console.warn('imslp failed', key, err instanceof Error ? err.message : err);
    throw new ApiError(503, 'imslp.unavailable', '지금은 IMSLP에서 찾을 수 없어요. 잠시 뒤 다시 해 보거나 악보 파일을 올려 주세요.');
  }
  cache.delete(key);
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return value;
}
async function read(url: string): Promise<string> {
  if (!fetcher) throw new Error('imslp off');
  return fetcher(url);
}

// ── 검색어: IMSLP는 영문 제목만 찾으므로 자주 쓰는 한국어 이름을 바꾼다 ──
const WORDS: [string, string][] = [
  // 별명 → 작품 번호
  ['월광', 'Sonata Op.27 No.2'], ['비창', 'Sonata Op.13'], ['열정', 'Sonata Op.57'], ['템페스트', 'Sonata Op.31 No.2'], ['발트슈타인', 'Sonata Op.53'],
  ['고별', 'Sonata Op.81a'], ['함머클라비어', 'Sonata Op.106'], ['엘리제를 위하여', 'Für Elise'], ['흑건', 'Etudes Op.10'], ['혁명', 'Etudes Op.10'],
  ['이별의 곡', 'Etudes Op.10'], ['추격', 'Etudes Op.10'], ['겨울바람', 'Etudes Op.25'], ['에올리안 하프', 'Etudes Op.25'], ['즉흥환상곡', 'Fantaisie-impromptu'],
  ['영웅 폴로네이즈', 'Polonaise Op.53'], ['강아지 왈츠', 'Waltzes Op.64'], ['라 캄파넬라', 'Grandes études de Paganini'], ['라캄파넬라', 'Grandes études de Paganini'],
  ['사랑의 꿈', 'Liebesträume'], ['달빛', 'Suite bergamasque'], ['어린이 정경', 'Kinderszenen'], ['트로이메라이', 'Kinderszenen'], ['크라이슬레리아나', 'Kreisleriana'],
  ['사육제', 'Carnaval'], ['물의 유희', "Jeux d'eau"], ['밤의 가스파르', 'Gaspard de la nuit'], ['전람회의 그림', 'Pictures at an Exhibition'], ['사계', 'seasons'],
  ['치고이너바이젠', 'Zigeunerweisen'], ['찌고이네르바이젠', 'Zigeunerweisen'], ['평균율', 'Wohltemperierte Klavier'], ['골드베르크', 'Goldberg'], ['샤콘느', 'Partita No.2 BWV 1004'],
  ['G선상의 아리아', 'Orchestral Suite No.3'], ['작은 별 변주곡', 'Ah, vous dirai-je maman'], ['터키 행진곡', 'Sonata K.331'], ['겨울 나그네', 'Winterreise'], ['겨울나그네', 'Winterreise'],
  ['시인의 사랑', 'Dichterliebe'], ['아름다운 물방앗간의 아가씨', 'schöne Müllerin'], ['마왕', 'Erlkönig'], ['송어', 'Forelle'], ['백조의 노래', 'Schwanengesang'],
  // 작곡가
  ['요한 세바스찬 바흐', 'Bach'], ['바흐', 'Bach'], ['헨델', 'Handel'], ['비발디', 'Vivaldi'], ['스카를라티', 'Scarlatti'], ['텔레만', 'Telemann'], ['하이든', 'Haydn'], ['모차르트', 'Mozart'],
  ['모짜르트', 'Mozart'], ['베토벤', 'Beethoven'], ['클레멘티', 'Clementi'], ['체르니', 'Czerny'], ['쿨라우', 'Kuhlau'], ['하농', 'Hanon'], ['부르크뮐러', 'Burgmüller'], ['슈베르트', 'Schubert'],
  ['멘델스존', 'Mendelssohn'], ['쇼팽', 'Chopin'], ['슈만', 'Schumann'], ['리스트', 'Liszt'], ['브람스', 'Brahms'], ['차이콥스키', 'Tchaikovsky'], ['차이코프스키', 'Tchaikovsky'],
  ['라흐마니노프', 'Rachmaninoff'], ['스크랴빈', 'Scriabin'], ['스크리아빈', 'Scriabin'], ['프로코피예프', 'Prokofiev'], ['프로코피에프', 'Prokofiev'], ['무소륵스키', 'Mussorgsky'],
  ['드뷔시', 'Debussy'], ['라벨', 'Ravel'], ['포레', 'Fauré'], ['사티', 'Satie'], ['생상스', 'Saint-Saëns'], ['생상', 'Saint-Saëns'], ['프랑크', 'Franck'], ['비제', 'Bizet'], ['구노', 'Gounod'],
  ['드보르작', 'Dvořák'], ['드보르자크', 'Dvořák'], ['그리그', 'Grieg'], ['시벨리우스', 'Sibelius'], ['엘가', 'Elgar'], ['브루흐', 'Bruch'], ['비에니아프스키', 'Wieniawski'], ['비에냐프스키', 'Wieniawski'],
  ['비외탕', 'Vieuxtemps'], ['사라사테', 'Sarasate'], ['파가니니', 'Paganini'], ['크라이슬러', 'Kreisler'], ['랄로', 'Lalo'], ['포퍼', 'Popper'], ['슈타미츠', 'Stamitz'], ['호프마이스터', 'Hoffmeister'],
  ['베버', 'Weber'], ['로시니', 'Rossini'], ['벨리니', 'Bellini'], ['도니제티', 'Donizetti'], ['베르디', 'Verdi'], ['푸치니', 'Puccini'], ['알베니스', 'Albéniz'], ['그라나도스', 'Granados'], ['타레가', 'Tárrega'],
  ['볼프', 'Wolf'], ['슈트라우스', 'Strauss'], ['글룩', 'Gluck'], ['바르톡', 'Bartók'], ['버르토크', 'Bartók'], ['크로이처', 'Kreutzer'], ['로데', 'Rode'],
  // 형식 · 악기
  ['무반주', ''], ['피아노', 'Piano'], ['바이올린', 'Violin'], ['비올라', 'Viola'], ['첼로', 'Cello'], ['플루트', 'Flute'], ['클라리넷', 'Clarinet'], ['오보에', 'Oboe'], ['바순', 'Bassoon'], ['호른', 'Horn'],
  ['트럼펫', 'Trumpet'], ['하프', 'Harp'], ['기타', 'Guitar'], ['소나티네', 'Sonatina'], ['소나타', 'Sonata'], ['협주곡', 'Concerto'], ['콘체르토', 'Concerto'], ['교향곡', 'Symphony'], ['모음곡', 'Suite'],
  ['발라드', 'Ballade'], ['녹턴', 'Nocturne'], ['야상곡', 'Nocturne'], ['연습곡', 'Etude'], ['에튀드', 'Etude'], ['왈츠', 'Waltz'], ['마주르카', 'Mazurka'], ['폴로네이즈', 'Polonaise'], ['전주곡', 'Prelude'],
  ['프렐류드', 'Prelude'], ['스케르초', 'Scherzo'], ['즉흥곡', 'Impromptu'], ['환상곡', 'Fantasia'], ['랩소디', 'Rhapsody'], ['광시곡', 'Rhapsody'], ['변주곡', 'Variations'], ['론도', 'Rondo'], ['미뉴에트', 'Minuet'],
  ['파르티타', 'Partita'], ['인벤션', 'Invention'], ['신포니아', 'Sinfonia'], ['푸가', 'Fugue'], ['토카타', 'Toccata'], ['카프리스', 'Caprice'], ['무언가', 'Lieder ohne Worte'], ['로망스', 'Romance'], ['세레나데', 'Serenade'],
];
WORDS.sort((a, b) => b[0].length - a[0].length);
const EN_NICK: [RegExp, string][] = [
  [/\bmoonlight\b/gi, 'Op.27 No.2'], [/\bpath[eé]tique\b/gi, 'Op.13'], [/\bappassionata\b/gi, 'Op.57'], [/\btempest\b/gi, 'Op.31 No.2'], [/\bwaldstein\b/gi, 'Op.53'], [/\b(la )?campanella\b/gi, 'Grandes études de Paganini'],
];
/** IMSLP 제목은 묶음 곡을 복수로 적는다(Nocturnes, Op.9) */
const PLURAL = /\b(Nocturne|Etude|Prelude|Mazurka|Polonaise|Impromptu|Ballade|Invention|Caprice|Sonatina|Sonata)\b/gi;

/** 적은 말을 IMSLP 검색어로. 찾는 순서대로(없으면 다음 것으로 넓힌다). 바꿀 수 없는 말뿐이면 빈 목록 */
export function imslpQueries(raw: string): string[] {
  let q = raw.normalize('NFC');
  for (const [ko, en] of WORDS) q = q.replaceAll(ko, ` ${en} `);
  for (const [re, to] of EN_NICK) q = q.replace(re, to);
  q = q
    .replace(/작품\s*(?:번호)?\s*(\d+)/g, ' Op.$1 ')
    .replace(/(\d+)\s*번/g, ' No.$1 ')
    .replace(/\b(op|no|k|d|s|hob)\.?\s*(\d+)/gi, (_, a: string, n: string) => ` ${a[0]!.toUpperCase()}${a.slice(1).toLowerCase()}.${n}`)
    .replace(/\b(bwv|woo|rv|hwv)\.?\s*(\d+)/gi, (_, a: string, n: string) => ` ${a.toLowerCase() === 'woo' ? 'WoO' : a.toUpperCase()} ${n}`)
    // 바꾸지 못한 한글(조성 · 악장 등)과 검색 기호는 뺀다
    .replace(/\d+\s*악장/g, ' ')
    .replace(/[ㄱ-ㅎㅏ-ㅣ가-힣]+/g, ' ')
    .replace(/["*~|[\]{}<>()!:,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[A-Za-z]{2}/.test(q)) return [];
  const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
  const plural = squash(q.replace(PLURAL, '$1s').replace(/\bWaltz\b/gi, 'Waltzes'));
  const wide = squash(plural.replace(/\bNo\.\d+/g, ''));
  const single = squash(q.replace(/\bNo\.\d+/g, ''));
  // 번호 없이 곡 종류만 적었으면(쇼팽 녹턴) 묶음 곡부터 찾는다
  return [...new Set(/\d/.test(q) ? [q, plural, wide, single] : [plural, q])].filter((x) => /[A-Za-z]{2}/.test(x)).slice(0, 4);
}

/** "제목 (성, 이름)" → 제목 · 작곡가. 곡 페이지가 아니면 null */
function toWork(page: string, scores = 0): ImslpWork | null {
  const m = /^(.+) \(([^()]+,[^()]+)\)$/.exec(page);
  return m ? { page, title: m[1]!, composer: m[2]!.split(',').map((x) => x.trim()).reverse().join(' '), scores } : null;
}

export async function searchImslp(raw: string): Promise<{ query: string | null; works: ImslpWork[] }> {
  const queries = imslpQueries(raw);
  const kind = !/\d/.test(queries[0] ?? '');
  const found = new Map<string, ImslpWork>();
  for (const query of queries) {
    // 곡이 넉넉히 나오면 더 넓혀 찾지 않는다. 곡 종류만 적었으면 묶음 곡과 낱곡을 다 찾는다
    if (!kind && found.size >= 3) break;
    const works = await cached(`q:${query.toLowerCase()}`, async () => {
      const p = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: query, gsrlimit: '20', gsrnamespace: '0', redirects: '1', prop: 'images', imlimit: '500', format: 'json' });
      const d = JSON.parse(await read(`${ORIGIN}/api.php?${p}`)) as { query?: { pages?: Record<string, { title: string; images?: { title: string }[] }> } };
      const pages = Object.values(d.query?.pages ?? {});
      // 파일 이름은 한 번에 500개까지만 온다. 넘치면 수가 틀리므로 보여 주지 않는다
      const full = pages.reduce((n, x) => n + (x.images?.length ?? 0), 0) >= 500;
      return pages.map((x) => toWork(x.title, full ? 0 : x.images?.filter((f) => /\.pdf$/i.test(f.title)).length)).filter((x): x is ImslpWork => !!x);
    });
    if (kind) works.sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }));
    for (const x of works) found.set(x.page, found.get(x.page) ?? x);
  }
  // 적은 작곡가의 곡을 앞에(남의 편곡 · 변주곡은 뒤로)
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const said = new Set(fold(queries[0] ?? '').split(/[^a-z]+/).filter((x) => x.length > 2));
  const mine = (x: ImslpWork) => (fold(x.composer).split(/[^a-z]+/).some((n) => said.has(n)) ? 0 : 1);
  return { query: queries[0] ?? null, works: [...found.values()].sort((a, b) => mine(a) - mine(b)).slice(0, 20) };
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const text = (h: string) =>
  h
    .replace(/<span class="noanon">[\s\S]*?<\/span>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d?: string, x?: string, n?: string) => (d || x ? String.fromCodePoint(Math.min(d ? Number(d) : parseInt(x!, 16), 0x10ffff)) : (ENT[n!] ?? all)))
    .replace(/\s+/g, ' ')
    .replace(/ ([,.])(?= |$)/g, '$1')
    .trim();
const cell = (block: string, head: RegExp) => {
  for (const m of block.matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) if (head.test(text(m[1]!).replace(/\s+/g, ''))) return text(m[2]!).slice(0, 200) || null;
  return null;
};

/** 곡 페이지에서 PDF 악보만 페이지에 있는 순서대로 뽑는다(원곡 악보, 그다음 편곡) */
export function parseImslpFiles(html: string): ImslpFile[] {
  const out: ImslpFile[] = [];
  // 별점은 페이지 안 스크립트에 { 파일 번호: [평균(10점), "평가 수"] }로 들어 있다
  let stars: Record<string, [number, string]> = {};
  try {
    stars = JSON.parse(/IMSLPRatings=(\{[^{}]*\})/.exec(html)?.[1] ?? '{}');
  } catch {
    // 모양이 바뀌면 별점 없이 보여 준다
  }
  const tabs = html.split(/<div class="jq-ui-tabs[^"]*" id="/).slice(1);
  for (const tab of tabs) {
    const kind = tab.slice(0, tab.indexOf('"'));
    if (kind !== 'tabScore1' && kind !== 'tabArrTrans') continue;
    let heading: string | null = null;
    for (const block of tab.split('<div class="we">')) {
      if (block.includes('Special:ImagefromIndex/')) {
        const edition = cell(block, /^Pub/);
        const editor = cell(block, /^Editor/);
        const notes = cell(block, /^Misc/);
        const thumb = /<div class="we_thumb">[\s\S]*?<img[^>]*?src="((?:\/\/cdn\.imslp\.org)?\/images\/thumb\/[^"\s<>]+\.(?:jpe?g|png|gif))"/i.exec(block)?.[1];
        const copyright = cell(block, /^Copyright/)?.replace(/\s*\]$/, '') ?? null;
        for (const f of block.split(/<div id="IMSLP(?=\d)/).slice(1)) {
          const id = Number(/^\d+/.exec(f)![0]);
          if (!/title="File:[^"]+\.pdf"/i.test(f)) continue;
          const info = /^#\d+ - ([\d.]+) ?([KMG]B)(?:, (\d+) pp?\.)?/.exec(text(/>(#\d+<\/a>[\s\S]{0,200})/.exec(f)?.[1] ?? ''));
          out.push({
            id,
            name: text(/title="(?:Download this file|This file is currently blocked[^"]*)">([\s\S]*?)<\/a>/.exec(f)?.[1] ?? '').slice(0, 120) || 'Score',
            arrangement: kind === 'tabArrTrans' ? (heading ?? 'Arrangement') : null,
            sizeText: info ? `${info[1]}${info[2]}` : null,
            pages: info?.[3] ? Number(info[3]) : null,
            edition,
            copyright,
            downloads: Number(/number of downloads: (\d+)/.exec(f)?.[1] ?? 0),
            group: heading,
            editor,
            notes,
            thumb: thumb ? new URL(thumb, ORIGIN).href : null,
            rating: Number(stars[id]?.[0]) > 0 ? Math.min(5, Math.round(Number(stars[id]![0]) * 5) / 10) : null,
            ratings: Number(stars[id]?.[1]) || 0,
            locked: /we_file_dlarrow_blocked/.test(f),
          });
        }
      }
      // 이 묶음 뒤에 나온 소제목은 다음 묶음의 것
      const h = [...block.matchAll(/<h[45]>([\s\S]*?)<\/h[45]>/g)].at(-1);
      if (h) heading = text(h[1]!).slice(0, 120) || null;
    }
  }
  return out.sort((a, b) => Number(!!a.arrangement) - Number(!!b.arrangement)).slice(0, MAX_FILES);
}

export const imslpPageUrl = (page: string) => `${ORIGIN}/wiki/${encodeURIComponent(page.replaceAll(' ', '_'))}`;
/** 사람이 눌러서 PDF를 받는 주소(IMSLP 안내 화면을 거친다) */
export const imslpFileUrl = (id: number) => `${ORIGIN}/wiki/Special:ImagefromIndex/${id}`;

export async function imslpFiles(page: string): Promise<ImslpFile[]> {
  if (!toWork(page)) throw new ApiError(400, 'validation', 'IMSLP 곡이 올바르지 않아요.');
  return cached(`p:${page}`, async () => parseImslpFiles(await read(imslpPageUrl(page))));
}

/** 제출할 때: 고른 악보가 그 곡에 정말 있는지 보고 남길 값을 만든다(화면이 보낸 이름은 믿지 않는다) */
export async function resolveImslpScore(page: string, fileId: number): Promise<ImslpScore> {
  const f = (await imslpFiles(page)).find((x) => x.id === fileId);
  if (!f) throw new ApiError(400, 'imslp.not_found', '고른 IMSLP 악보를 찾지 못했어요. 다시 골라 주세요.');
  const { id, name, arrangement, sizeText, pages, edition, copyright } = f;
  return { page, id, name, arrangement, sizeText, pages, edition, copyright };
}
