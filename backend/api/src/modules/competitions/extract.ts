/**
 * 공식 페이지 글에서 날짜를 찾아 대회 일정 후보를 만든다(순수 함수 — 테스트에서 바로 부른다).
 * 형식이 제각각이라 완벽하지 않다. 그래서 바로 올리지 않고 관리자가 확인한다.
 */

export type FoundDate = { start: string; end: string | null; context: string; apply: boolean; youth?: boolean };
export type Candidate = { startsOn: string; endsOn: string | null; applyEndsOn: string | null; snippet: string };

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DASH = '\\s*(?:-|–|—|~|to|until|부터|～)\\s*';
// 접수 · 마감 · 신청: 이 말이 날짜 가까이에 있으면 접수 기간으로 본다
const APPLY = /(접수|마감|신청|원서|모집|application|apply|deadline|registration|entries|submission|due\b)/i;
// 청소년 · 주니어 대회 글: 본 대회 페이지에 같이 실려 있으면 섞이지 않게 뺀다(QA M-9)
const YOUTH = /(for young|young (?:pianists|artists|musicians|violinists)|junior|youth|청소년|주니어|학생부)/i;

/** HTML → 읽을 수 있는 글(스크립트 · 스타일 제거, 태그는 줄바꿈). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .trim();
}

/** 단어 중간에서 자르지 않는다(QA M-9: '읽은 글'이 단어 중간에서 잘리던 것) */
function wordSlice(text: string, from: number, to: number): string {
  let a = from;
  let b = Math.min(text.length, to);
  if (a > 0 && /\S/.test(text[a - 1]!)) while (a < b && /\S/.test(text[a]!)) a++;
  if (b < text.length && /\S/.test(text[b]!)) while (b > a && /\S/.test(text[b - 1]!)) b--;
  return text.slice(a, b).replace(/\s+/g, ' ').trim();
}

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

/** 글 속 날짜(와 기간)를 모두 찾는다. */
export function findDates(text: string): FoundDate[] {
  const out: FoundDate[] = [];
  const push = (idx: number, len: number, start: string | null, end: string | null) => {
    if (!start) return;
    if (end && end < start) end = null;
    const ctx = wordSlice(text, Math.max(0, idx - 80), idx + len + 40);
    // 접수 여부는 날짜 바로 앞을 본다. 'Applications due' 다음 줄에 날짜가 오는 경우도 있어 앞 줄까지(QA M-9)
    const lines = text.slice(Math.max(0, idx - 60), idx).split('\n');
    const cur = lines.pop() ?? '';
    const before = cur.trim() ? cur : `${lines.pop() ?? ''} ${cur}`;
    // 청소년 대회 글인지는 날짜가 있는 줄(과 바로 앞 줄 제목)만 본다
    const lineStart = text.lastIndexOf('\n', idx - 1) + 1;
    const prevStart = lineStart > 0 ? text.lastIndexOf('\n', lineStart - 2) + 1 : 0;
    const lineEnd = text.indexOf('\n', idx);
    const near = text.slice(cur.trim() ? lineStart : prevStart, lineEnd < 0 ? undefined : lineEnd);
    out.push({ start, end, context: ctx, apply: APPLY.test(before), youth: YOUTH.test(near) });
  };
  const used: [number, number][] = [];
  const free = (i: number, l: number) => !used.some(([a, b]) => i < b && i + l > a);
  const take = (re: RegExp, fn: (m: RegExpExecArray) => [string | null, string | null]) => {
    for (const m of text.matchAll(re)) {
      const i = m.index ?? 0;
      if (!free(i, m[0].length)) continue;
      const [s, e] = fn(m as RegExpExecArray);
      if (!s) continue;
      used.push([i, i + m[0].length]);
      push(i, m[0].length, s, e);
    }
  };
  const n = Number;
  // 2027.3.5 ~ 2027.3.20 / 2027-03-05 ~ 03-20 / 2027년 3월 5일 ~ 20일
  const Y = '(20\\d{2})\\s*[.\\-/년]\\s*(\\d{1,2})\\s*[.\\-/월]\\s*(\\d{1,2})\\s*일?(?:\\s*\\([^)]{1,3}\\))?';
  take(new RegExp(`${Y}${DASH}(?:(20\\d{2})\\s*[.\\-/년]\\s*)?(?:(\\d{1,2})\\s*[.\\-/월]\\s*)?(\\d{1,2})\\s*일?`, 'g'), (m) => {
    const s = iso(n(m[1]), n(m[2]), n(m[3]));
    const e = iso(n(m[4] ?? m[1]), n(m[5] ?? m[2]), n(m[6]));
    return [s, e];
  });
  take(new RegExp(Y, 'g'), (m) => [iso(n(m[1]), n(m[2]), n(m[3])), null]);
  // March 5–20, 2027 / March 5 – April 2, 2027
  take(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:${DASH}(?:${MON}\\.?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?)?,?\\s+(20\\d{2})`, 'gi'), (m) => {
    const y = n(m[5]);
    const m1 = MONTHS[m[1]!.toLowerCase()]!;
    const m2 = m[3] ? MONTHS[m[3].toLowerCase()]! : m1;
    return [iso(y, m1, n(m[2])), m[4] ? iso(y, m2, n(m[4])) : null];
  });
  // 5–20 March 2027 / 28 March – 6 April 2027 / 5 March 2027
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+${MON})?(?:${DASH}(\\d{1,2})(?:st|nd|rd|th)?)?\\s+${MON}\\.?,?\\s+(20\\d{2})`, 'gi'), (m) => {
    const y = n(m[5]);
    const mEnd = MONTHS[m[4]!.toLowerCase()]!;
    const mStart = m[2] ? MONTHS[m[2].toLowerCase()]! : mEnd;
    if (m[3]) return [iso(y, mStart, n(m[1])), iso(y, mEnd, n(m[3]))];
    return [iso(y, mEnd, n(m[1])), null];
  });
  // 연도 없이 적은 영어 날짜(from 9 May to 2 June): 바로 앞 300자 안의 연도를 쓴다
  const yearBefore = (i: number) => {
    const ys = [...text.slice(Math.max(0, i - 300), i).matchAll(/\b(20\d{2})\b/g)];
    return ys.length ? n(ys[ys.length - 1]![1]) : null;
  };
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}${DASH}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\b`, 'gi'), (m) => {
    const y = yearBefore(m.index ?? 0);
    if (!y) return [null, null];
    return [iso(y, MONTHS[m[2]!.toLowerCase()]!, n(m[1])), iso(y, MONTHS[m[4]!.toLowerCase()]!, n(m[3]))];
  });
  take(new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?${DASH}${MON}\\s+(\\d{1,2})\\b`, 'gi'), (m) => {
    const y = yearBefore(m.index ?? 0);
    if (!y) return [null, null];
    return [iso(y, MONTHS[m[1]!.toLowerCase()]!, n(m[2])), iso(y, MONTHS[m[3]!.toLowerCase()]!, n(m[4]))];
  });
  return out;
}

/**
 * 날짜들 → 후보 하나. 오늘 이후 3년 안의 날짜만 본다.
 * 대회 기간 = 접수가 아닌 가장 이른 날짜(기간이면 그 끝까지), 접수 마감 = 대회 시작 전 접수 날짜 중 가장 늦은 것.
 */
export function pickCandidate(dates: FoundDate[], today: string, sourceName = ''): Candidate | null {
  const limit = `${Number(today.slice(0, 4)) + 3}${today.slice(4)}`;
  const youthSource = YOUTH.test(sourceName);
  const future = dates.filter(
    (d) => (d.end ?? d.start) >= today && d.start <= limit && (youthSource || !d.youth),
  );
  const events = future.filter((d) => !d.apply).sort((a, b) => a.start.localeCompare(b.start));
  const first = events[0];
  if (!first) return null;
  // 같은 대회 안의 날짜(시작부터 60일 안)로 끝 날짜를 늘린다(예선 · 결선이 따로 적힌 경우)
  const within = new Date(Date.parse(first.start) + 60 * 86400_000).toISOString().slice(0, 10);
  let end = first.end;
  for (const d of events) {
    const e = d.end ?? d.start;
    if (d.start <= within && e > (end ?? first.start)) end = e;
  }
  const applies = future
    .filter((d) => d.apply)
    .map((d) => d.end ?? d.start)
    .filter((e) => e <= first.start)
    .sort();
  return {
    startsOn: first.start,
    endsOn: end,
    applyEndsOn: applies.at(-1) ?? null,
    snippet: first.context.length > 300 ? first.context.slice(0, 300).replace(/\s+\S*$/, '') + '…' : first.context,
  };
}
