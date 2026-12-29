import type { SqlExecutor } from './db/migrate.js';

/**
 * 운영 기록(audit_logs)을 남기는 유일한 길. 같은 트랜잭션 안에서 남겨, 작업이 되돌려지면 기록도 남지 않는다.
 * actorId가 없으면 서버가 스스로 한 일, targetId가 없으면 대상이 여럿이거나 id가 없는 일이다.
 */
export async function audit(
  tx: SqlExecutor,
  entry: { actorId: string | null; action: string; targetType: string; targetId?: string | null; detail?: unknown },
) {
  await tx.query(
    'insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, $2, $3, $4, $5)',
    [entry.actorId, entry.action, entry.targetType, entry.targetId ?? null, JSON.stringify(entry.detail ?? {})],
  );
}
