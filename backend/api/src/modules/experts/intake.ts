import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';

/** 선생님 접수 설정. weeklyLimit이 null이면 한도 없음. 주는 한국 시간 월요일 0시부터 센다. */
export type Intake = { weeklyLimit: number | null; paused: boolean; thisWeekCount: number; accepting: boolean };

const WEEK_START = `date_trunc('week', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'`;

export async function getIntake(db: SqlExecutor, expertId: string): Promise<Intake | null> {
  const r = (
    await db.query<{ weekly_limit: number | null; intake_paused: boolean; n: number }>(
      `select p.weekly_limit, p.intake_paused,
              (select count(*)::int from orders o
                where o.expert_id = p.user_id and coalesce(o.service_snapshot->>'kind', 'crit') = 'crit'
                  and o.status not in ('cancelled', 'refunded') and o.created_at >= ${WEEK_START}) as n
         from expert_profiles p where p.user_id = $1`,
      [expertId],
    )
  ).rows[0];
  if (!r) return null;
  const full = r.weekly_limit !== null && r.n >= r.weekly_limit;
  return { weeklyLimit: r.weekly_limit, paused: r.intake_paused, thisWeekCount: r.n, accepting: !r.intake_paused && !full };
}

export async function setIntake(
  db: SqlExecutor,
  expertId: string,
  input: { weeklyLimit?: number | null | undefined; paused?: boolean | undefined },
) {
  const r = await db.query(
    `update expert_profiles set
        weekly_limit = case when $2::boolean then $3::int else weekly_limit end,
        intake_paused = coalesce($4::boolean, intake_paused)
      where user_id = $1 returning user_id`,
    [expertId, input.weeklyLimit !== undefined, input.weeklyLimit ?? null, input.paused ?? null],
  );
  if (!r.rows.length) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
  return (await getIntake(db, expertId))!;
}

/** 크리틱 주문 만들 때 확인. 선생님 행을 잠가 동시에 한도를 넘지 않게 한다. */
export async function assertAccepting(tx: SqlExecutor, expertId: string) {
  await tx.query('select 1 from expert_profiles where user_id = $1 for update', [expertId]);
  const i = await getIntake(tx, expertId);
  if (i?.paused) throw new ApiError(409, 'intake.paused', '선생님이 지금 접수를 잠시 멈췄어요.');
  if (i && !i.accepting) throw new ApiError(409, 'intake.full', '이번 주 접수가 마감됐어요. 다음 주에 신청해 주세요.');
}
