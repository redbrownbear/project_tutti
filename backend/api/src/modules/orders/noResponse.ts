import type { SqlExecutor } from '../../lib/db/migrate.js';
import { getSettings } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';

/**
 * 선생님 무응답 기록(2026-12-10 회의 결정). 공개 평점이 아니라 내부 기록으로만 쓴다.
 *  - accept: 접수 뒤 수락 기한(order_accept_hours) 안에 수락하지 않음
 *  - deliver: 수락 뒤 완료 마감(order_feedback_deadline_hours)까지 보내지 않음
 * 기준 횟수(정책값, 미정 → 시드 없음): expert_no_response_warn_count 에 닿으면 선생님에게 경고 알림,
 * expert_no_response_pause_count 에 닿으면 새 신청 받기를 멈춘다(휴면). 강등(노출 순서)은 내부 점수표가 생기면 붙인다.
 */
export async function recordNoResponse(db: SqlExecutor, orderId: string, stage: 'accept' | 'deliver'): Promise<void> {
  const r = (
    await db.query<{ expert_id: string }>(
      `insert into expert_no_responses (expert_id, order_id, stage)
       select expert_id, id, $2 from orders where id = $1
       on conflict (order_id, stage) do nothing
       returning expert_id`,
      [orderId, stage],
    )
  ).rows[0];
  if (!r) return;
  const n = (await db.query<{ n: number }>('select count(*)::int as n from expert_no_responses where expert_id = $1', [r.expert_id])).rows[0]!.n;
  const p = await getSettings(db, ['expert_no_response_warn_count', 'expert_no_response_pause_count']);
  const warn = p.expert_no_response_warn_count as number | null;
  const pause = p.expert_no_response_pause_count as number | null;
  if (typeof pause === 'number' && pause > 0 && n >= pause) {
    await db.query('update expert_profiles set intake_paused = true where user_id = $1', [r.expert_id]);
    await notify(db, r.expert_id, {
      kind: 'notice',
      title: '응답하지 않은 신청이 많아 새 신청 받기를 멈췄어요',
      body: '다시 받으려면 마이페이지 접수 설정에서 켜 주세요. 답하기 어려울 때는 미리 받기를 멈춰 두세요.',
      link: '#/pro/profile',
    });
  } else if (typeof warn === 'number' && warn > 0 && n === warn) {
    await notify(db, r.expert_id, {
      kind: 'notice',
      title: '기한 안에 응답하지 않은 신청이 있어요',
      body: '응답이 계속 늦으면 새 신청 받기가 멈출 수 있어요. 바쁠 때는 접수 설정에서 잠시 멈춰 두세요.',
      link: '#/pro/profile',
    });
  }
}

/** 선생님별 무응답 횟수(관리자 화면용) */
export async function noResponseCounts(db: SqlExecutor, expertIds: string[]): Promise<Map<string, number>> {
  if (!expertIds.length) return new Map();
  const { rows } = await db.query<{ expert_id: string; n: number }>(
    `select expert_id, count(*)::int as n from expert_no_responses where expert_id = any($1::uuid[]) group by expert_id`,
    [expertIds],
  );
  return new Map(rows.map((r) => [r.expert_id, r.n]));
}
