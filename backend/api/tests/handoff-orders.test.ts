import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 12-31 전달 문서: 주문 흐름 · 개인정보 · 기록(QA-008 · 010 · 020 · 037 · 065 · 067 · 094 · 095 · 098) */
const E = 'w-expert';
const A = 'w-admin';
const S = 'ho-student';

describe('전달 문서 — 주문 · 개인정보', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ jobsToken: 'j' });
  });
  const post = (path: string, uid: string, body: object = {}) => w.call('POST', path, uid, body);
  const titles = async (userId: string) =>
    (await w.db.query<any>('select title from notifications where user_id = $1 order by created_at', [userId])).rows.map((r: any) => r.title as string);
  const jobs = async () => w.json(await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': 'j' }));
  const status = async (id: string) => (await w.db.query<any>('select status from orders where id = $1', [id])).rows[0].status;
  const overdue = (id: string) => w.db.query(`update orders set due_at = now() - interval '1 minute' where id = $1`, [id]);
  async function submitted(extra: object = {}) {
    const id = await w.orderReady(S);
    const res = await post(`/orders/${id}/submissions`, S, { mediaId: await w.upload(S), ...extra });
    expect(res.status).toBe(201);
    return { id, sub: (await w.json(res)).submission.id as string };
  }
  async function accepted(extra: object = {}) {
    const o = await submitted(extra);
    expect((await post(`/orders/${o.id}/review/start`, E)).status).toBe(200);
    return o;
  }
  async function delivered(extra: object = {}) {
    const o = await accepted(extra);
    const c = await post(`/submissions/${o.sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await post(`/orders/${o.id}/review/finish`, E)).status).toBe(200);
    return { ...o, comment: (await w.json(c)).comment.id as string };
  }

  it('마감이 지난 주문은 수락 · 자료 요청 · 미루기 · 보내기를 할 수 없고 자동 환불된다(QA-008)', async () => {
    const late = await submitted();
    await overdue(late.id);
    const res = await post(`/orders/${late.id}/review/start`, E);
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('order.deadline_passed');

    const o = await accepted();
    await post(`/submissions/${o.sub}/comments`, E, { targetType: 'general', body: '좋아요' });
    await overdue(o.id);
    expect((await w.json(await w.call('GET', `/orders/${o.id}`, E))).order.deadlineExtendHours).toBeNull();
    for (const [path, body] of [['revision-request', { reason: '다시요' }], ['extend-deadline', {}], ['review/finish', {}]] as const) {
      const r = await post(`/orders/${o.id}/${path}`, E, body);
      expect([path, r.status]).toEqual([path, 409]);
      expect((await w.json(r)).error.code).toBe('order.deadline_passed');
    }
    expect((await jobs()).overdueRefunded).toBe(2);
    expect(await status(o.id)).not.toBe('completed');
  });

  it('자료 기한이 지나면 다시 올릴 수 없다(QA-008)', async () => {
    const o = await accepted();
    await post(`/orders/${o.id}/revision-request`, E, { reason: '다시요' });
    await w.db.query(`update order_status_history set created_at = now() - interval '30 days' where order_id = $1 and to_status = 'revision_requested'`, [o.id]);
    const res = await post(`/orders/${o.id}/submissions`, S, { mediaId: await w.upload(S) });
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('order.material_deadline_passed');
    // 기한 정책이 없으면 막지 않는다
    await w.db.query(`delete from app_settings where key = 'material_fix_reply_days'`);
    expect((await post(`/orders/${o.id}/submissions`, S, { mediaId: await w.upload(S) })).status).toBe(201);
  });

  it('학생이 자료를 다시 올리면 선생님에게 알린다(QA-010)', async () => {
    const o = await accepted();
    await post(`/orders/${o.id}/revision-request`, E, { reason: '다시요' });
    await w.db.query('delete from notifications');
    expect((await post(`/orders/${o.id}/submissions`, S, { mediaId: await w.upload(S) })).status).toBe(201);
    expect(await status(o.id)).toBe('in_review');
    const n = await w.db.query<any>('select title, event from notifications where user_id = $1', [w.expertId]);
    expect(n.rows).toEqual([{ title: '학생이 보완한 자료를 다시 보냈어요', event: 'order_resubmitted' }]);
  });

  it('선생님에게 가는 리뷰 작성자 이름은 가린다 · 익명 신청이면 첫 글자도 주지 않는다(QA-037)', async () => {
    const review = async (anonymous: boolean) => {
      const o = await delivered({ anonymous });
      await w.db.query(`update users set display_name = '홍길동' where firebase_uid = $1`, [S]);
      await post(`/orders/${o.id}/complete`, S);
      expect((await post(`/orders/${o.id}/review`, S, { stars: 5 })).status).toBe(201);
      const author = async (uid: string) => (await w.json(await w.call('GET', `/orders/${o.id}`, uid))).order.review.author;
      return [await author(S), await author(E), (await w.json(await w.call('GET', `/experts/${w.expertId}/reviews`))).reviews.find((r: any) => r.orderId === o.id).author];
    };
    expect(await review(false)).toEqual(['홍길동', '홍**', '홍**']);
    expect(await review(true)).toEqual(['홍길동', '수강생', '수강생']);
  });

  it('공개 경력에는 서류 종류만 나온다(QA-065)', async () => {
    const f = await w.upload(E, { purpose: 'verification', fileName: '김코치_재직증명서.pdf', mimeType: 'application/pdf' });
    await w.db.query(`insert into expert_documents (expert_id, kind, title, file_id, status) values ($1, 'employment', '김코치_재직증명서.pdf', $2, 'verified')`, [w.expertId, f]);
    const r = await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`));
    expect(r.credentials).toEqual([{ kind: 'employment' }]);
    expect(JSON.stringify(r)).not.toContain('재직증명서');
  });

  it('코멘트를 모두 지운 채 다시 보낼 수 없다(QA-095)', async () => {
    const o = await delivered();
    expect((await post(`/orders/${o.id}/fix-request`, S, { reasonCode: 'answer' })).status).toBe(201);
    expect((await w.call('DELETE', `/comments/${o.comment}`, E)).status).toBeLessThan(300);
    const res = await post(`/orders/${o.id}/fix-request/resend`, E);
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('review.no_comments');
  });

  it('보완하는 동안 학생은 받은 코멘트를 그대로 보고, 다시 보내면 한꺼번에 바뀐다 · 보내지 않으면 되돌아간다(QA-011)', async () => {
    const seen = async (uid: string, sub: string) =>
      (await w.json(await w.call('GET', `/submissions/${sub}/comments`, uid))).comments.map((c: any) => c.body).sort();
    const headline = async (uid: string, id: string) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order.feedback?.headline ?? null;
    const o = await accepted();
    const page = await w.upload(E, { purpose: 'feedback_page', fileName: 'p.png', mimeType: 'image/png' });
    await post(`/submissions/${o.sub}/comments`, E, { targetType: 'general', body: '처음' });
    const old = (await w.json(await post(`/submissions/${o.sub}/comments`, E, { targetType: 'general', attachmentFileId: page, pageNo: 1, body: '쪽' }))).comment.id;
    const first = (await w.json(await w.call('GET', `/submissions/${o.sub}/comments`, E))).comments.find((c: any) => c.body === '처음').id;
    expect((await w.call('PUT', `/orders/${o.id}/feedback`, E, { headline: '좋아요' })).status).toBe(200);
    expect((await post(`/orders/${o.id}/review/finish`, E)).status).toBe(200);

    /** 글을 고치고, 1쪽을 새 이미지로 바꾸고, 한 줄을 더한다 */
    const edit = async () => {
      const next = await w.upload(E, { purpose: 'feedback_page', fileName: 'p2.png', mimeType: 'image/png' });
      expect((await w.call('PATCH', `/comments/${first}`, E, { body: '고침' })).status).toBe(200);
      const live = (await w.json(await w.call('GET', `/submissions/${o.sub}/comments`, E))).comments.find((c: any) => c.pageNo === 1).id;
      await w.call('DELETE', `/comments/${live}`, E);
      expect((await post(`/submissions/${o.sub}/comments`, E, { targetType: 'general', attachmentFileId: next, pageNo: 1, body: '새 쪽' })).status).toBe(201);
      await w.call('PUT', `/orders/${o.id}/feedback`, E, { headline: '더 좋아요' });
      return next;
    };
    await w.db.query(`delete from app_settings where key = 'comment_fix_request_max'`);
    const ask = async () => expect((await post(`/orders/${o.id}/fix-request`, S, { reasonCode: 'answer' })).status).toBe(201);
    const access = async (uid: string, id: string) => (await w.call('GET', `/media/${id}/access`, uid)).status;

    await ask();
    const draft = await edit();
    expect(await seen(E, o.sub)).toEqual(['고침', '새 쪽']);
    expect(await seen(S, o.sub)).toEqual(['쪽', '처음']);
    expect([await headline(E, o.id), await headline(S, o.id)]).toEqual(['더 좋아요', '좋아요']);
    // 받은 쪽은 계속 열리고, 고치는 중인 쪽은 선생님만 연다
    expect([await access(S, page), await access(S, draft), await access(E, draft)]).toEqual([200, 404, 200]);

    // 답장만 보내면 고치던 내용은 버린다
    expect((await post(`/orders/${o.id}/fix-request/reply`, E, { body: '이대로가 맞아요' })).status).toBe(200);
    for (const uid of [S, E]) expect(await seen(uid, o.sub)).toEqual(['쪽', '처음']);
    expect([await headline(E, o.id), await headline(S, o.id)]).toEqual(['좋아요', '좋아요']);
    expect((await w.db.query<any>('select deleted_at from comments where id = $1', [old])).rows[0].deleted_at).toBeNull();

    // 다시 보내면 고친 내용이 보인다
    await ask();
    const sent = await edit();
    expect((await post(`/orders/${o.id}/fix-request/resend`, E)).status).toBe(200);
    expect(await seen(S, o.sub)).toEqual(['고침', '새 쪽']);
    expect(await headline(S, o.id)).toBe('더 좋아요');
    expect([await access(S, page), await access(S, sent)]).toEqual([404, 200]);

    // 답 기한이 지나 운영팀으로 넘어가면 고치던 내용은 버린다
    await ask();
    await w.call('PATCH', `/comments/${first}`, E, { body: '또 고침' });
    await w.db.query(`update comment_fix_requests set respond_by = now() - interval '1 minute' where status = 'waiting'`);
    expect(await seen(S, o.sub)).toEqual(['고침', '새 쪽']);
    expect((await jobs()).fixEscalated ?? 1).toBeGreaterThan(0);
    for (const uid of [S, E]) expect(await seen(uid, o.sub)).toEqual(['고침', '새 쪽']);
    expect((await w.db.query('select 1 from comment_fix_snapshots')).rows).toHaveLength(0);
  });

  it('환불하면 열린 보완 요청과 신고도 닫힌다(QA-067)', async () => {
    const a = await delivered();
    await post(`/orders/${a.id}/fix-request`, S, { reasonCode: 'answer' });
    await post(`/orders/${a.id}/report-issue`, S, { reason: '이상해요' });
    const b = await delivered();
    await post(`/orders/${b.id}/fix-request`, S, { reasonCode: 'answer' });
    await w.db.query(`update comment_fix_requests set respond_by = now() - interval '1 minute' where order_id = $1`, [b.id]);
    await post(`/orders/${b.id}/fix-request/escalate`, S, {});
    for (const id of [a.id, b.id]) expect((await post(`/admin/orders/${id}/refund`, A, { reason: '분쟁' })).status).toBe(200);
    expect((await w.db.query<any>('select status from comment_fix_requests')).rows.map((r: any) => r.status)).toEqual(['closed', 'closed']);
    expect((await w.db.query<any>('select status, resolution_action from reports')).rows).toEqual([
      { status: 'resolved', resolution_action: '환불' },
      { status: 'resolved', resolution_action: '환불' },
    ]);
  });

  it('선생님 자격 해제 · 이용 정지 때 사유와 함께 알린다(QA-020)', async () => {
    await w.db.query('delete from notifications');
    await post(`/admin/users/${w.expertId}/suspend`, A, { reason: '규정 위반' });
    await post(`/admin/users/${w.expertId}/activate`, A);
    await post(`/admin/experts/${w.expertId}/revoke`, A, { reason: '서류 확인 불가' });
    const n = (await w.db.query<any>('select title, body from notifications where user_id = $1 order by created_at', [w.expertId])).rows;
    expect(n.map((r: any) => r.body)).toEqual([expect.stringContaining('규정 위반'), expect.anything(), expect.stringContaining('서류 확인 불가')]);
    // 선생님이 아닌 회원에게는 보내지 않는다
    const s = await w.userId(S);
    await post(`/admin/users/${s}/suspend`, A, { reason: 'x' });
    expect(await titles(s)).toEqual([]);
  });

  it('널 문자가 든 글 · 검색어로 500이 나지 않는다(QA-094)', async () => {
    const res = await w.call('PATCH', '/me', S, { displayName: '홍\u0000길동', goals: ['입\u0000시'] });
    expect(res.status).toBe(200);
    expect((await w.json(res)).profile).toMatchObject({ displayName: '홍길동', student: { goals: ['입시'] } });
    for (const [path, uid] of [['/admin/users?q=a%00b', A], ['/admin/orders?q=%00', A], ['/market/notes?q=a%00', S], ['/experts/search?q=a%00', S]] as const) {
      expect([path, (await w.call('GET', path, uid)).status]).not.toEqual([path, 500]);
    }
  });

  it('FAQ · 학교 · 일정을 바꾸면 운영 기록이 남는다(QA-098)', async () => {
    const adminId = w.adminId;
    const faq = (await w.json(await post('/admin/faqs', A, { category: '결제', question: 'q', answer: 'a', sortOrder: 0, isActive: true }))).faq.id;
    await w.call('PATCH', `/admin/faqs/${faq}`, A, { answer: 'b' });
    await w.call('DELETE', `/admin/faqs/${faq}`, A);
    const school = (await w.json(await post('/admin/schools', A, { name: '시험대학교' }))).school.id;
    await w.call('PATCH', `/admin/schools/${school}`, A, { shortName: '시험대' });
    const sch = (await w.json(await post('/admin/schedules', A, { kind: 'competition', title: '콩쿠르', startsOn: '2027-03-01' }))).id;
    await w.call('PATCH', `/admin/schedules/${sch}`, A, { title: '콩쿠르2' });
    await w.call('DELETE', `/admin/schedules/${sch}`, A);
    const rows = (await w.db.query<any>(`select action, actor_id, target_id from audit_logs where action ~ '^(faq|school|schedule)\\.' order by id`)).rows;
    expect(rows).toEqual([
      ...['create', 'update', 'delete'].map((a) => ({ action: `faq.${a}`, actor_id: adminId, target_id: faq })),
      ...['create', 'update'].map((a) => ({ action: `school.${a}`, actor_id: adminId, target_id: school })),
      ...['create', 'update', 'delete'].map((a) => ({ action: `schedule.${a}`, actor_id: adminId, target_id: sch })),
    ]);
  });
});
