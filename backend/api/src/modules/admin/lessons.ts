// 관리자 레슨 예약 목록(admin v6 「취소 · 보완 · 마감」 · 「온라인 레슨」 중 레슨 부분):
// 예약 시간 · 방식 · 상태 · 3일 안 예약 확인 · 취소 사유(누가 · 왜) · 시간 변경 요청(열린 것 · 기록 수) · 미리 볼 자료 수.
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest } from '../../lib/http.js';

const FILTERS = ['all', 'upcoming', 'changes', 'cancelled'] as const;
type Filter = (typeof FILTERS)[number];

export function registerAdminLessonRoutes(app: App, deps: AppDeps) {
  app.get('/admin/lessons', async (c) => {
    const filter = (c.req.query('filter') ?? 'all') as Filter;
    if (!FILTERS.includes(filter)) throw new BadRequest('filter가 올바르지 않아요.');
    const where = {
      all: 'true',
      upcoming: `o.status in ('awaiting_confirmation', 'pending_payment', 'scheduled') and b.starts_at > now()`,
      changes: `exists (select 1 from lesson_change_requests r where r.order_id = o.id)`,
      cancelled: `(b.cancelled_by is not null or o.status in ('cancelled', 'refund_requested', 'refunded'))`,
    }[filter];
    const rows = (
      await deps.db.query<{
        id: string;
        title: string | null;
        status: string;
        amount_krw: string | number;
        mode: string;
        starts_at: string;
        late_ack_at: string | null;
        cancelled_by: string | null;
        cancel_reason_code: string | null;
        cancel_reason_text: string | null;
        buyer_id: string;
        buyer_name: string | null;
        expert_id: string;
        expert_name: string | null;
        change_count: number;
        open_by: string | null;
        open_to: string | null;
        open_message: string | null;
        open_respond_by: string | null;
        material_count: number;
      }>(
        `select o.id, o.service_snapshot->>'title' as title, o.status, o.amount_krw, b.mode, b.starts_at::text, b.late_ack_at::text,
                b.cancelled_by, b.cancel_reason_code, b.cancel_reason_text,
                o.buyer_id, bu.display_name as buyer_name, o.expert_id, eu.display_name as expert_name,
                (select count(*)::int from lesson_change_requests r where r.order_id = o.id) as change_count,
                r.requested_by as open_by, r.proposed_starts_at::text as open_to, r.message as open_message, r.respond_by::text as open_respond_by,
                (select count(*)::int from lesson_materials m where m.order_id = o.id) as material_count
           from lesson_bookings b
           join orders o on o.id = b.order_id
           join users bu on bu.id = o.buyer_id
           join users eu on eu.id = o.expert_id
           left join lesson_change_requests r on r.order_id = o.id and r.status = 'open'
          where ${where}
          order by b.starts_at desc limit 200`,
      )
    ).rows;
    return c.json({
      lessons: rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        amountKrw: Number(r.amount_krw),
        mode: r.mode,
        startsAt: r.starts_at,
        lateAckAt: r.late_ack_at,
        cancelledBy: r.cancelled_by,
        cancelReasonCode: r.cancel_reason_code,
        cancelReasonText: r.cancel_reason_text,
        buyer: { id: r.buyer_id, displayName: r.buyer_name },
        expert: { id: r.expert_id, displayName: r.expert_name },
        changeCount: r.change_count,
        openChange: r.open_by ? { requestedBy: r.open_by, proposedStartsAt: r.open_to, message: r.open_message, respondBy: r.open_respond_by } : null,
        materialCount: r.material_count,
      })),
    });
  });
}
