// 관리자 공지 — 써 두고(작성 중) 발송하면 받는 사람의 알림함에 「공지」로 들어간다. 앱 푸시는 예약 작업(/jobs/push)이 알림함을 읽어 보낸다.
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { idParam, readBody } from '../../lib/http.js';

/** 대상 → 받는 사람 조건. 선생님 = 승인된 선생님, 학생 = 그 밖의 회원. 정지 · 탈퇴한 회원에게는 보내지 않는다 */
const IS_TEACHER = `exists (select 1 from expert_profiles p where p.user_id = u.id and p.status = 'approved')`;
const TARGETS = {
  all: 'true',
  teachers: IS_TEACHER,
  students: `not ${IS_TEACHER} and not exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin')`,
} as const;

const noticeBody = z
  .object({ target: z.enum(['all', 'students', 'teachers']), title: z.string().trim().min(1).max(100), body: z.string().trim().min(1).max(2000) })
  .strict();

const COLS = `n.id, n.target, n.title, n.body, n.created_at::text as "createdAt", n.sent_at::text as "sentAt", n.sent_count as "sentCount",
  (select coalesce(u.display_name, u.email) from users u where u.id = n.created_by) as author`;
type Notice = { id: string; target: keyof typeof TARGETS; title: string; body: string; createdAt: string; sentAt: string | null; sentCount: number; author: string | null };

/** 이미 보낸 공지는 고치거나 지우거나 다시 보내지 못한다 */
const sentOrMissing = () => new ApiError(409, 'notice.not_draft', '작성 중인 공지가 아니에요. 이미 보냈거나 지운 공지예요.');

export function registerAdminNoticeRoutes(app: App, deps: AppDeps) {
  app.get('/admin/notices', async (c) =>
    c.json({ notices: (await deps.db.query<Notice>(`select ${COLS} from notices n order by n.sent_at desc nulls first, n.created_at desc limit 200`)).rows }),
  );

  app.post('/admin/notices', async (c) => {
    const b = await readBody(c, noticeBody);
    const adminId = c.get('user').id;
    const notice = await deps.db.transaction(async (tx) => {
      const { rows } = await tx.query<Notice>(
        `with n as (insert into notices (target, title, body, created_by) values ($1, $2, $3, $4) returning *) select ${COLS} from n`,
        [b.target, b.title, b.body, adminId],
      );
      await audit(tx, { actorId: adminId, action: 'notice.create', targetType: 'notice', targetId: rows[0]!.id, detail: { target: b.target, title: b.title } });
      return rows[0]!;
    });
    return c.json({ notice }, 201);
  });

  app.patch('/admin/notices/:id', async (c) => {
    const id = idParam(c, '공지가 없어요.');
    const b = await readBody(c, noticeBody);
    const adminId = c.get('user').id;
    const notice = await deps.db.transaction(async (tx) => {
      const { rows } = await tx.query<Notice>(
        `with n as (update notices set target = $2, title = $3, body = $4 where id = $1 and sent_at is null returning *) select ${COLS} from n`,
        [id, b.target, b.title, b.body],
      );
      if (!rows[0]) throw sentOrMissing();
      await audit(tx, { actorId: adminId, action: 'notice.update', targetType: 'notice', targetId: id, detail: { target: b.target, title: b.title } });
      return rows[0];
    });
    return c.json({ notice });
  });

  app.delete('/admin/notices/:id', async (c) => {
    const id = idParam(c, '공지가 없어요.');
    const adminId = c.get('user').id;
    await deps.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ title: string }>('delete from notices where id = $1 and sent_at is null returning title', [id]);
      if (!rows[0]) throw sentOrMissing();
      await audit(tx, { actorId: adminId, action: 'notice.delete', targetType: 'notice', targetId: id, detail: { title: rows[0].title } });
    });
    return c.json({ ok: true });
  });

  // 발송: 보낸 표시를 먼저 남겨(작성 중일 때만) 두 번 눌러도 한 번만 나간다
  app.post('/admin/notices/:id/send', async (c) => {
    const id = idParam(c, '공지가 없어요.');
    const adminId = c.get('user').id;
    const notice = await deps.db.transaction(async (tx) => {
      const n = (
        await tx.query<{ target: keyof typeof TARGETS }>('update notices set sent_at = now(), sent_by = $2 where id = $1 and sent_at is null returning target', [id, adminId])
      ).rows[0];
      if (!n) throw sentOrMissing();
      const { rows } = await tx.query<Notice>(
        `with sent as (
           insert into notifications (user_id, kind, title, body)
           select u.id, 'notice', x.title, x.body from users u, notices x
            where x.id = $1 and u.status = 'active' and (${TARGETS[n.target]})
           returning 1),
         n as (update notices set sent_count = (select count(*) from sent) where id = $1 returning *)
         select ${COLS} from n`,
        [id],
      );
      await audit(tx, { actorId: adminId, action: 'notice.send', targetType: 'notice', targetId: id, detail: { target: n.target, title: rows[0]!.title, sentCount: rows[0]!.sentCount } });
      return rows[0]!;
    });
    return c.json({ notice });
  });
}
