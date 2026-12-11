/**
 * 유튜브 주소에서 영상 id(11자)를 꺼낸다. watch?v= · youtu.be/ · shorts/ · embed/ · live/ 를 받는다.
 * 다른 주소면 null.
 */
export function youtubeIdOf(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = /^\/(shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
      id = m?.[2] ?? null;
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

type LengthFetcher = (id: string) => Promise<number | null>;

/** 유튜브 영상 페이지에서 실제 길이(초)를 읽는다. 못 읽으면 null(호출한 쪽이 적은 값을 쓴다). */
const defaultLengthFetcher: LengthFetcher = async (id) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      signal: ctl.signal,
      headers: { 'accept-language': 'ko-KR,ko;q=0.9', 'user-agent': 'Mozilla/5.0 (compatible; LessonLinkBot/1.0)' },
    });
    if (!res.ok) return null;
    const m = /"lengthSeconds":"(\d+)"/.exec(await res.text());
    const n = m ? Number(m[1]) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

let lengthFetcher: LengthFetcher | null = process.env.VITEST ? null : defaultLengthFetcher;

/** 테스트에서 바꿔 끼운다(null이면 읽지 않음) */
export function setYoutubeLengthFetcher(f: LengthFetcher | null) {
  lengthFetcher = f;
}

export async function youtubeLengthSec(id: string): Promise<number | null> {
  return lengthFetcher ? lengthFetcher(id) : null;
}
