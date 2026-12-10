// 레슨 일정(web v4 #16 #28): 선생님 주간 가능 시간(요일 × 시각, 매주 · 격주) · 쉬는 날 · 레슨 기간,
// "내 레슨"(외부 일정), 빈 시간(60분 칸) 계산과 예약 겹침 검사. 시각은 모두 한국 시간(KST, UTC+9 · 일광절약 없음) 기준.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';

/** 슬롯 칸 길이(분). 시안: 60분 칸 */
export const SLOT_MIN = 60;
/** 한 번에 볼 수 있는 날짜 범위(일) — 입력 오류 방지선 */
export const MAX_RANGE_DAYS = 62;
/** 예약 · 일정이 살아 있는 주문 상태(이 시간은 다른 예약을 막는다) */
export const ACTIVE_LESSON_STATUSES = ['awaiting_confirmation', 'pending_payment', 'scheduled'] as const;

const KST_MS = 9 * 3600_000;
const DAY_MS = 86_400_000;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 그 순간의 한국 날짜(YYYY-MM-DD) */
export function kstDate(t: number | Date): string {
  return new Date(+t + KST_MS).toISOString().slice(0, 10);
}
/** 한국 시각 → ISO(UTC) */
export function kstAt(date: string, hour: number, minute = 0): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d, hour, minute) - KST_MS);
}
/** 한국 시각의 시(0~23) · 분 */
export function kstHourMin(t: number | Date): { hour: number; minute: number } {
  const d = new Date(+t + KST_MS);
  return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
function dayNo(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}
function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
/** 월요일 시작 주 번호 */
function weekNo(date: string): number {
  return Math.floor((dayNo(date) + 3) / 7);
}
export function validDate(date: string): boolean {
  return DATE_RE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && addDays(date, 0) === date;
}

export type AvailabilitySlot = { weekday: number; hour: number; cycle: 'weekly' | 'biweekly' };
export type Availability = {
  slots: AvailabilitySlot[];
  offDays: string[];
  lessonFrom: string | null;
  lessonUntil: string | null;
  /** 격주 시간이 열리는 기준 주(그 주부터 2주마다) */
  biweeklyAnchor: string;
};

export async function readAvailability(db: SqlExecutor, expertId: string): Promise<Availability> {
  const s = (
    await db.query<{ lesson_from: string | null; lesson_until: string | null; biweekly_anchor: string }>(
      `select lesson_from::text, lesson_until::text, biweekly_anchor::text from expert_lesson_settings where expert_id = $1`,
      [expertId],
    )
  ).rows[0];
  const slots = (
    await db.query<AvailabilitySlot>(
      'select weekday, hour, cycle from expert_availability where expert_id = $1 order by weekday, hour',
      [expertId],
    )
  ).rows.map((r) => ({ weekday: Number(r.weekday), hour: Number(r.hour), cycle: r.cycle }));
  const off = (
    await db.query<{ day: string }>(
      `select day::text from expert_availability_off where expert_id = $1 and day >= (now() at time zone 'Asia/Seoul')::date - 1 order by day`,
      [expertId],
    )
  ).rows.map((r) => r.day);
  return {
    slots,
    offDays: off,
    lessonFrom: s?.lesson_from ?? null,
    lessonUntil: s?.lesson_until ?? null,
    biweeklyAnchor: s?.biweekly_anchor ?? kstDate(Date.now()),
  };
}

/** 가능 시간 전체를 바꾼다(선생님 본인). 이미 잡힌 예약은 그대로 둔다. */
export async function saveAvailability(
  db: SqlExecutor,
  expertId: string,
  input: { slots: AvailabilitySlot[]; offDays: string[]; lessonFrom: string | null; lessonUntil: string | null; biweeklyAnchor?: string | undefined },
): Promise<Availability> {
  for (const d of [...input.offDays, input.lessonFrom, input.lessonUntil, input.biweeklyAnchor]) {
    if (d != null && !validDate(d)) throw new ApiError(400, 'validation', '날짜가 올바르지 않아요.');
  }
  if (input.lessonFrom && input.lessonUntil && input.lessonFrom > input.lessonUntil) {
    throw new ApiError(400, 'validation', '레슨 기간의 시작이 끝보다 늦어요.');
  }
  const seen = new Set<string>();
  for (const s of input.slots) {
    const k = `${s.weekday}-${s.hour}`;
    if (seen.has(k)) throw new ApiError(400, 'validation', '같은 요일 · 시간이 두 번 들어 있어요.');
    seen.add(k);
  }
  await db.query(
    `insert into expert_lesson_settings (expert_id, lesson_from, lesson_until, biweekly_anchor)
     values ($1, $2, $3, coalesce($4::date, (now() at time zone 'Asia/Seoul')::date))
     on conflict (expert_id) do update set lesson_from = excluded.lesson_from, lesson_until = excluded.lesson_until,
       biweekly_anchor = coalesce($4::date, expert_lesson_settings.biweekly_anchor)`,
    [expertId, input.lessonFrom, input.lessonUntil, input.biweeklyAnchor ?? null],
  );
  await db.query('delete from expert_availability where expert_id = $1', [expertId]);
  for (const s of input.slots) {
    await db.query('insert into expert_availability (expert_id, weekday, hour, cycle) values ($1, $2, $3, $4)', [
      expertId,
      s.weekday,
      s.hour,
      s.cycle,
    ]);
  }
  await db.query(`delete from expert_availability_off where expert_id = $1`, [expertId]);
  for (const d of new Set(input.offDays)) {
    await db.query('insert into expert_availability_off (expert_id, day) values ($1, $2)', [expertId, d]);
  }
  return readAvailability(db, expertId);
}

type Interval = [number, number];

/** 선생님 시간을 막는 것들: 살아 있는 예약 + "내 레슨" */
async function busyIntervals(
  db: SqlExecutor,
  expertId: string,
  from: Date,
  to: Date,
  excludeOrderIds: string[] = [],
): Promise<Interval[]> {
  const rows = (
    await db.query<{ s: string; e: string }>(
      `select b.starts_at::text as s, (b.starts_at + make_interval(mins => b.duration_min))::text as e
         from lesson_bookings b join orders o on o.id = b.order_id
        where o.expert_id = $1 and o.status = any($4::text[]) and not (b.order_id = any($5::uuid[]))
          and b.starts_at < $3 and b.starts_at + make_interval(mins => b.duration_min) > $2
       union all
       select starts_at::text, ends_at::text from expert_busy_blocks
        where expert_id = $1 and starts_at < $3 and ends_at > $2`,
      [expertId, from.toISOString(), to.toISOString(), [...ACTIVE_LESSON_STATUSES], excludeOrderIds],
    )
  ).rows;
  return rows.map((r) => [Date.parse(r.s), Date.parse(r.e)]);
}

const overlaps = (iv: Interval[], s: number, e: number) => iv.some(([a, b]) => a < e && b > s);

/** 그날 가능 시간 칸의 시작 시각(시) — 기간 · 쉬는 날 · 매주/격주를 따진다 */
function hoursOn(av: Availability, date: string): number[] {
  if (av.lessonFrom && date < av.lessonFrom) return [];
  if (av.lessonUntil && date > av.lessonUntil) return [];
  if (av.offDays.includes(date)) return [];
  const wd = weekdayOf(date);
  const evenWeek = (((weekNo(date) - weekNo(av.biweeklyAnchor)) % 2) + 2) % 2 === 0;
  return av.slots.filter((s) => s.weekday === wd && (s.cycle === 'weekly' || evenWeek)).map((s) => s.hour);
}

export type DaySlots = { date: string; slots: { startsAt: string; time: string }[] };

/**
 * 빈 시간: 가능 시간 − 살아 있는 예약(확정 대기 · 결제 대기 · 확정) − "내 레슨". 지금 이후만.
 * 대면 · 온라인이 같은 칸을 같이 쓴다.
 */
export async function freeSlots(
  db: SqlExecutor,
  expertId: string,
  from: string,
  to: string,
  opts: { durationMin?: number; excludeOrderIds?: string[]; now?: number } = {},
): Promise<DaySlots[]> {
  const dur = (opts.durationMin ?? SLOT_MIN) * 60_000;
  const now = opts.now ?? Date.now();
  const av = await readAvailability(db, expertId);
  // 쉬는 날은 지난 것도 볼 수 있게 범위 안 것을 다시 읽는다
  av.offDays = (
    await db.query<{ day: string }>('select day::text from expert_availability_off where expert_id = $1 and day between $2 and $3', [
      expertId,
      from,
      to,
    ])
  ).rows.map((r) => r.day);
  const busy = await busyIntervals(db, expertId, kstAt(from, 0), new Date(kstAt(to, 0).getTime() + DAY_MS + dur), opts.excludeOrderIds);
  const out: DaySlots[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const slots = hoursOn(av, d)
      .sort((a, b) => a - b)
      .map((h) => kstAt(d, h))
      .filter((t) => t.getTime() > now && !overlaps(busy, t.getTime(), t.getTime() + dur))
      .map((t) => {
        const { hour } = kstHourMin(t);
        return { startsAt: t.toISOString(), time: `${String(hour).padStart(2, '0')}:00` };
      });
    out.push({ date: d, slots });
  }
  return out;
}

export async function hasAvailability(db: SqlExecutor, expertId: string): Promise<boolean> {
  return (await db.query('select 1 from expert_availability where expert_id = $1 limit 1', [expertId])).rows.length > 0;
}

/**
 * 이 시간에 레슨을 잡을 수 있는지(서버 검사). 겹침은 늘 검사하고,
 * requireAvailability면 선생님이 가능 시간을 정해 둔 경우 그 빈 칸 중 하나여야 한다(정하지 않은 선생님은 예전처럼 자유 입력).
 * 동시에 두 요청이 와도 하나만 통과하도록 부르는 쪽 트랜잭션에서 선생님 행을 잠근다.
 */
export async function assertBookable(
  tx: SqlExecutor,
  expertId: string,
  startsAt: string,
  durationMin: number,
  opts: { excludeOrderIds?: string[]; requireAvailability?: boolean } = {},
): Promise<void> {
  await tx.query('select id from users where id = $1 for update', [expertId]);
  const s = Date.parse(startsAt);
  const e = s + durationMin * 60_000;
  if (!(s > Date.now())) throw new ApiError(400, 'validation', '레슨 시간은 지금 이후여야 해요.');
  if (opts.requireAvailability && (await hasAvailability(tx, expertId))) {
    const date = kstDate(s);
    const day = (await freeSlots(tx, expertId, date, date, { durationMin, excludeOrderIds: opts.excludeOrderIds ?? [] }))[0];
    if (!day?.slots.some((x) => Date.parse(x.startsAt) === s)) {
      throw new ApiError(409, 'lesson.slot_unavailable', '그 시간은 예약할 수 없어요. 다른 시간을 골라 주세요.');
    }
    return;
  }
  const busy = await busyIntervals(tx, expertId, new Date(s), new Date(e), opts.excludeOrderIds ?? []);
  if (overlaps(busy, s, e)) throw new ApiError(409, 'lesson.slot_taken', '그 시간에는 이미 다른 레슨이 있어요.');
}

export type CalendarLesson = {
  orderId: string;
  startsAt: string;
  durationMin: number;
  mode: 'offline' | 'online';
  status: string;
  title: string | null;
  buyerName: string | null;
  openChangeRequest: boolean;
};
export type BusyBlock = { id: string; startsAt: string; endsAt: string; label: string | null };

/** 선생님 레슨 달력: 대면 · 온라인 예약(살아 있는 것 + 끝난 것)과 "내 레슨" */
export async function lessonCalendar(db: SqlExecutor, expertId: string, from: string, to: string) {
  const a = kstAt(from, 0).toISOString();
  const b = new Date(kstAt(to, 0).getTime() + DAY_MS).toISOString();
  const lessons = (
    await db.query<{
      order_id: string;
      starts_at: string;
      duration_min: number;
      mode: 'offline' | 'online';
      status: string;
      title: string | null;
      buyer_name: string | null;
      open_req: boolean;
    }>(
      `select b.order_id, b.starts_at::text, b.duration_min, b.mode, o.status, o.service_snapshot->>'title' as title,
              u.display_name as buyer_name,
              exists (select 1 from lesson_change_requests r where r.order_id = o.id and r.status = 'open') as open_req
         from lesson_bookings b join orders o on o.id = b.order_id join users u on u.id = o.buyer_id
        where o.expert_id = $1 and b.starts_at >= $2 and b.starts_at < $3
          and o.status in ('awaiting_confirmation', 'pending_payment', 'scheduled', 'completed')
        order by b.starts_at`,
      [expertId, a, b],
    )
  ).rows.map<CalendarLesson>((r) => ({
    orderId: r.order_id,
    startsAt: r.starts_at,
    durationMin: r.duration_min,
    mode: r.mode,
    status: r.status,
    title: r.title,
    buyerName: r.buyer_name,
    openChangeRequest: r.open_req,
  }));
  const blocks = await listBusyBlocks(db, expertId, a, b);
  return { timezone: 'Asia/Seoul', lessons, blocks };
}

export async function listBusyBlocks(db: SqlExecutor, expertId: string, fromIso: string, toIso: string): Promise<BusyBlock[]> {
  return (
    await db.query<{ id: string; starts_at: string; ends_at: string; label: string | null }>(
      `select id, starts_at::text, ends_at::text, label from expert_busy_blocks
        where expert_id = $1 and ends_at > $2 and starts_at < $3 order by starts_at`,
      [expertId, fromIso, toIso],
    )
  ).rows.map((r) => ({ id: r.id, startsAt: r.starts_at, endsAt: r.ends_at, label: r.label }));
}

/** "내 레슨" 넣기. 이미 잡힌 LessonLink 예약과 겹치면 막는다(그 예약은 달력에서 옮기거나 취소). */
export async function addBusyBlock(
  db: SqlExecutor,
  expertId: string,
  input: { startsAt: string; endsAt: string; label?: string | undefined },
): Promise<BusyBlock> {
  const s = Date.parse(input.startsAt);
  const e = Date.parse(input.endsAt);
  if (!(e > s)) throw new ApiError(400, 'validation', '끝나는 시간이 시작보다 늦어야 해요.');
  if (e - s > DAY_MS) throw new ApiError(400, 'validation', '내 레슨은 하루 안에서 넣어 주세요.');
  const clash = (
    await db.query(
      `select 1 from lesson_bookings b join orders o on o.id = b.order_id
        where o.expert_id = $1 and o.status = any($4::text[])
          and b.starts_at < $3 and b.starts_at + make_interval(mins => b.duration_min) > $2 limit 1`,
      [expertId, new Date(s).toISOString(), new Date(e).toISOString(), [...ACTIVE_LESSON_STATUSES]],
    )
  ).rows.length;
  if (clash) throw new ApiError(409, 'lesson.slot_taken', '그 시간에 LessonLink 레슨이 있어요.');
  const r = (
    await db.query<{ id: string; starts_at: string; ends_at: string; label: string | null }>(
      `insert into expert_busy_blocks (expert_id, starts_at, ends_at, label) values ($1, $2, $3, $4)
       returning id, starts_at::text, ends_at::text, label`,
      [expertId, new Date(s).toISOString(), new Date(e).toISOString(), input.label ?? null],
    )
  ).rows[0]!;
  return { id: r.id, startsAt: r.starts_at, endsAt: r.ends_at, label: r.label };
}

export async function deleteBusyBlock(db: SqlExecutor, expertId: string, id: string): Promise<void> {
  const r = await db.query('delete from expert_busy_blocks where id = $1 and expert_id = $2 returning id', [id, expertId]);
  if (!r.rows.length) throw new ApiError(404, 'not_found', '내 레슨이 없어요.');
}

export function checkRange(from: string | undefined, to: string | undefined): { from: string; to: string } {
  if (!from || !to || !validDate(from) || !validDate(to) || from > to) {
    throw new ApiError(400, 'validation', 'from · to 날짜(YYYY-MM-DD)가 필요해요.');
  }
  if (dayNo(to) - dayNo(from) >= MAX_RANGE_DAYS) throw new ApiError(400, 'validation', `한 번에 ${MAX_RANGE_DAYS}일까지 볼 수 있어요.`);
  return { from, to };
}

export { addDays, weekdayOf };
