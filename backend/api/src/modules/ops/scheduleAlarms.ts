// 일정 마감 알림(웹 시안 v17 「마감 알림」): 켜 둔 사람에게 마감 3일 전 · 하루 전에 한 번씩 알림함에 넣는다.
// 마감일은 접수 마감, 없으면 시작일. 작년 날짜로 적은 일정(is_estimate)은 올해 날짜가 정해질 때까지 보내지 않는다.
import type { Db } from '../../lib/db/types.js';
import { kstHourMin } from '../../lib/kst.js';
import { KST_TODAY } from '../../lib/sql.js';

const DUE = 'coalesce(s.apply_ends_on, s.starts_on)';

/** 낮(9~21시)에만 보낸다. 몇 번을 불러도 같은 마감일의 같은 알림은 한 번만 간다. 보낸 수를 돌려준다 */
export async function sendScheduleAlarms(db: Db, now = new Date()): Promise<number> {
  const { hour } = kstHourMin(now);
  if (hour < 9 || hour >= 21) return 0;
  const { rows } = await db.query<{ n: number }>(
    `with pick as (
       select f.user_id, f.schedule_id, s.title, ${DUE} as due, ${DUE} - ${KST_TODAY} as days, s.apply_ends_on is not null as apply
         from schedule_follows f
         join schedules s on s.id = f.schedule_id
         join users u on u.id = f.user_id and u.status = 'active'
        where s.is_active and not s.is_estimate and ${DUE} - ${KST_TODAY} in (1, 3)
          and (f.alarm_due is distinct from ${DUE} or f.alarm_days > ${DUE} - ${KST_TODAY})
        for update of f skip locked
     ), mark as (
       update schedule_follows f set alarm_due = p.due, alarm_days = p.days
         from pick p where f.user_id = p.user_id and f.schedule_id = p.schedule_id
     ), sent as (
       insert into notifications (user_id, kind, title, body, link)
       select user_id, 'notice',
              (case when apply then '접수 마감이 ' else '일정이 ' end) || (case when days = 1 then '하루' else days || '일' end) || ' 남았어요',
              title || ' · ' || extract(month from due) || '월 ' || extract(day from due) || '일', '#/schedules'
         from pick returning 1
     )
     select count(*)::int as n from sent`,
  );
  return rows[0]?.n ?? 0;
}
