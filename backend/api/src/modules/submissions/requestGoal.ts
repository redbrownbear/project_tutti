// 내 목표 일정: 코멘트를 신청할 때 적은 콩쿠르 · 연주 · 오디션과 그 날짜(웹 v17 마이 홈 · 일정의 D-day 한 줄).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { KST_TODAY } from '../../lib/sql.js';

export type RequestGoal = { title: string; startsOn: string };

const iso = (y: number, m: number, d: number) => {
  const day = new Date(Date.UTC(y, m - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d ? day.toISOString().slice(0, 10) : null;
};

/** 학생이 적은 날짜 글 → YYYY-MM-DD. 해가 없으면 적은 날(base) 뒤로 처음 오는 그 날. 날짜로 읽을 수 없으면 null */
export function parseEventDate(text: string, base: string): string | null {
  const full = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(text);
  if (full) return iso(Number(full[1]), Number(full[2]), Number(full[3]));
  const short = /(?<!\d)(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?!\d)/.exec(text);
  if (!short) return null;
  const y = Number(base.slice(0, 4));
  const day = iso(y, Number(short[1]), Number(short[2]));
  return day && day < base ? iso(y + 1, Number(short[1]), Number(short[2])) : day;
}

/** 최근 신청 20건에서 아직 오지 않은 가장 가까운 목표. 없으면 null */
export async function requestGoal(db: SqlExecutor, userId: string): Promise<RequestGoal | null> {
  const { rows } = await db.query<{ name: string; date: string; base: string; today: string }>(
    `select s.request_info->>'eventName' as name, s.request_info->>'eventDate' as date,
            (s.created_at at time zone 'Asia/Seoul')::date::text as base, ${KST_TODAY}::text as today
       from submissions s join orders o on o.id = s.order_id
      where o.buyer_id = $1 and o.status not in ('cancelled', 'refunded', 'refund_requested')
        and s.request_info->>'eventName' <> '' and s.request_info->>'eventDate' <> ''
      order by s.created_at desc limit 20`,
    [userId],
  );
  return (
    rows
      .flatMap((r) => {
        const startsOn = parseEventDate(r.date, r.base);
        return startsOn && startsOn >= r.today ? [{ title: r.name, startsOn }] : [];
      })
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0] ?? null
  );
}
