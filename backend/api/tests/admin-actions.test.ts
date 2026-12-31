// 어드민 시안 v8의 운영자 동작(0113): 분쟁 종료 뒤 자동 확정 · 노출 중지 · 마감 연장 · 정책 사유 · 수수료 시작일 · 영상 노출 · 메모 · 판매 다시 시작 · 서류 열람 기록 · 신고 결과 · 리뷰 숨김 사유 · 없는 학교
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const A = 'w-admin';
const E = 'w-expert';
const B = 'aa-buyer';
const JOBS = 'j';

describe('운영자 동작(어드민 v8)', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' }, jobsToken: JOBS });
  });
  const ok = async (method: string, path: string, body?: unknown, status = 200) => {
    const r = await w.call(method, path, A, body);
    expect(r.status, `${method} ${path}`).toBe(status);
    return w.json(r);
  };
  const jobs = async () => w.json(await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS }));
  const inbox = async (uid: string) => (await w.json(await w.call('GET', '/me/notifications', uid))).notifications as { title: string; body: string | null; link: string }[];
  const logs = async (action: string) => (await w.db.query<{ detail: any; target_id: string }>('select detail, target_id from audit_logs where action = $1 order by id', [action])).rows;
  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;

  async function paid(serviceId = w.services.audio): Promise<string> {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId }))).order.id as string;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    return id;
  }
  async function writing(): Promise<{ id: string; submissionId: string }> {
    const id = await paid();
    const { submission } = await w.json(await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B) }));
    expect((await w.call('POST', `/orders/${id}/review/start`, E)).status).toBe(200);
    return { id, submissionId: submission.id };
  }
  async function finish(o: { id: string; submissionId: string }) {
    await w.call('POST', `/submissions/${o.submissionId}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${o.id}/review/finish`, E)).status).toBe(200);
  }
  const delivered = async () => {
    const o = await writing();
    await finish(o);
    return o.id;
  };
  async function noteOnSale(): Promise<string> {
    const cat = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const id = (await w.json(await w.call('POST', '/notes', E, { categoryId: cat, title: '월광 소나타', composer: '베토벤', priceKrw: 15000, previewPages: [1], copyrightConfirmed: true }))).note.id;
    await w.call('PUT', `/notes/${id}/pages/1`, E, { fileId: await w.upload(E, { purpose: 'note_page', fileName: 'p.jpg', mimeType: 'image/jpeg' }) });
    expect((await w.call('POST', `/notes/${id}/submit`, E)).status).toBe(200);
    await ok('POST', `/admin/notes/${id}/approve`, {});
    return id;
  }

  it('분쟁: 처리 전에는 멈추고, 닫으면 닫은 때부터 7일을 다시 세어 자동 확정 · 정산된다', async () => {
    const id = await delivered();
    await w.db.query(`update orders set delivered_at = now() - interval '30 days' where id = $1`, [id]);
    await w.call('POST', `/orders/${id}/report-issue`, B, { reason: '2쪽 필기가 안 보여요' });
    const report = (await ok('GET', '/admin/reports?scope=dispute&group=active')).reports[0];
    await ok('POST', `/admin/reports/${report.id}/resolve`, { status: 'reviewing' });
    expect((await jobs()).autoConfirmed).toBe(0);
    expect(await inbox(B)).not.toContainEqual(expect.objectContaining({ title: '알려 주신 주문 문제를 확인했어요' }));

    // 결과 글이 없으면 닫지 못한다
    await ok('POST', `/admin/reports/${report.id}/resolve`, { status: 'dismissed' }, 400);
    await ok('POST', `/admin/reports/${report.id}/resolve`, { status: 'dismissed', action: '기각', note: '2쪽에 필기가 있는 것을 확인했어요.' });
    expect((await inbox(B))[0]).toMatchObject({ title: '알려 주신 주문 문제를 확인했어요', body: '2쪽에 필기가 있는 것을 확인했어요.', link: `#/orders/${id}` });
    expect((await order(id)).issueClosedAt).not.toBeNull();

    // 도착한 지 30일이지만 닫은 때부터 다시 센다. 그 전에는 정산도 없다
    expect((await jobs()).autoConfirmed).toBe(0);
    await w.db.query(`update reports set resolved_at = now() - interval '6 days' where id = $1`, [report.id]);
    expect((await jobs()).autoConfirmed).toBe(0);
    expect((await w.db.query('select 1 from settlements where order_id = $1', [id])).rows).toEqual([]);
    await w.db.query(`update reports set resolved_at = now() - interval '8 days' where id = $1`, [report.id]);
    expect((await jobs()).autoConfirmed).toBe(1);
    expect((await order(id)).status).toBe('completed');
    // 정산 금액 계산은 그대로: 30,000 − 10,000
    expect((await w.db.query('select gross_krw::int as g, fee_krw::int as f, net_krw::int as n from settlements where order_id = $1', [id])).rows).toEqual([{ g: 30000, f: 10000, n: 20000 }]);
  });

  it('분쟁: 신고 줄이 없으면 멈춘 채고, 보완 요청에서 넘어온 분쟁을 닫으면 그 요청도 끝난다', async () => {
    const lost = await delivered();
    await w.db.query(`update orders set delivered_at = now() - interval '30 days', issue_reported_at = now() - interval '29 days' where id = $1`, [lost]);
    const id = await delivered();
    await w.db.query(`update orders set delivered_at = now() - interval '30 days' where id = $1`, [id]);
    const rep = (await w.db.query<{ id: string }>(`insert into reports (reporter_id, target_type, target_id, reason) select buyer_id, 'order', id, '코멘트 보완 요청 · 학생 이견' from orders where id = $1 returning id`, [id])).rows[0]!.id;
    await w.db.query(
      `insert into comment_fix_requests (order_id, buyer_id, expert_id, reason_code, status, escalated_by, escalated_at, respond_by, report_id)
       select id, buyer_id, expert_id, 'position', 'escalated', 'buyer', now(), now() - interval '9 days', $2 from orders where id = $1`,
      [id, rep],
    );
    expect((await jobs()).autoConfirmed).toBe(0);
    await ok('POST', `/admin/reports/${rep}/resolve`, { status: 'resolved', note: '확인했어요' });
    expect((await w.db.query('select status, closed_note from comment_fix_requests where order_id = $1', [id])).rows).toEqual([{ status: 'closed', closed_note: '확인했어요' }]);
    expect((await jobs()).autoConfirmed).toBe(0);
    await w.db.query(`update reports set resolved_at = now() - interval '8 days'`);
    await w.db.query(`update comment_fix_requests set resolved_at = now() - interval '8 days'`);
    expect((await jobs()).autoConfirmed).toBe(1);
    expect((await order(id)).status).toBe('completed');
    expect((await order(lost)).status).toBe('feedback_completed');
  });

  it('노출 중지: 목록 · 검색 · 상세 · 새 주문 · 악보마켓에서 빠지고 진행 중 주문 · 산 악보는 그대로, 다시 켜면 돌아온다', async () => {
    const o = await writing();
    const note = await noteOnSale();
    const other = await noteOnSale();
    const np = (await w.json(await w.call('POST', `/notes/${other}/purchase`, B, { agreed: true }))).order;
    const pay = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: np.id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk_note', orderId: pay.providerOrderId, amount: pay.amountKrw });

    const seen = async () => ({
      list: (await w.json(await w.call('GET', '/experts'))).experts.length,
      search: (await w.json(await w.call('GET', `/experts?q=${encodeURIComponent('김코치')}`))).experts.length,
      detail: (await w.call('GET', `/experts/${w.expertId}`)).status,
      services: (await w.call('GET', `/experts/${w.expertId}/services`)).status,
      market: (await w.json(await w.call('GET', '/market/notes'))).notes.length,
      notes: (await w.json(await w.call('GET', '/notes'))).notes.length,
      note: (await w.call('GET', `/market/notes/${note}`)).status,
      pages: (await w.call('GET', `/notes/${note}/pages`, B)).status,
      bought: (await w.call('GET', `/notes/${other}/pages`, B)).status,
    });
    const before = await seen();
    expect(before).toEqual({ list: 1, search: 1, detail: 200, services: 200, market: 2, notes: 2, note: 200, pages: 200, bought: 200 });

    expect((await w.call('POST', `/admin/experts/${w.expertId}/hide`, B, { reason: 'x' })).status).toBe(403);
    await ok('POST', `/admin/experts/${w.expertId}/hide`, {}, 400);
    expect(await ok('POST', `/admin/experts/${w.expertId}/hide`, { reason: '분쟁 다수' })).toEqual({ hiddenAt: expect.any(String), hiddenReason: '분쟁 다수' });
    await ok('POST', `/admin/experts/${w.expertId}/hide`, { reason: '또' }, 409);
    expect(await seen()).toEqual({ list: 0, search: 0, detail: 404, services: 404, market: 0, notes: 0, note: 404, pages: 404, bought: 200 });
    expect((await w.call('POST', '/orders', 'aa-new', { serviceId: w.services.audio })).status).toBe(404);
    expect((await w.call('POST', `/notes/${note}/purchase`, 'aa-new', { agreed: true })).status).toBe(404);
    expect((await ok('GET', '/admin/experts?status=approved')).experts[0]).toMatchObject({ hiddenReason: '분쟁 다수' });
    expect((await inbox(E))[0]!.body).toContain('분쟁 다수');

    await finish(o);
    expect((await w.call('POST', `/orders/${o.id}/complete`, B)).status).toBe(200);

    await ok('POST', `/admin/experts/${w.expertId}/show`, {});
    await ok('POST', `/admin/experts/${w.expertId}/show`, {}, 409);
    expect(await seen()).toEqual(before);
    expect([(await logs('expert.hide')).length, (await logs('expert.show')).length]).toEqual([1, 1]);
  });

  it('마감 연장: 1~3일, 양쪽에 알리고 선생님이 미룰 수 있는 횟수는 그대로, 자동 환불은 새 마감을 따른다', async () => {
    const { id } = await writing();
    const before = await order(id);
    for (const days of [0, 4, 1.5]) await ok('POST', `/admin/orders/${id}/extend`, { days, reason: 'x' }, 400);
    await ok('POST', `/admin/orders/${id}/extend`, { days: 2 }, 400);
    const { order: o } = await ok('POST', `/admin/orders/${id}/extend`, { days: 2, reason: '학생과 합의. 이틀 더 드려요' });
    expect(Date.parse(o.dueAt) - Date.parse(before.dueAt)).toBe(2 * 86400_000);
    expect(o).toMatchObject({ opsExtendedDays: 2, deadlineExtendedAt: null });
    const after = await order(id, E);
    expect(after.deadlineExtensionCount).toBe(0);
    expect((await w.call('POST', `/orders/${id}/extend-deadline`, E)).status).toBe(200);
    for (const uid of [B, E]) expect((await inbox(uid)).some((n) => n.title.startsWith('운영팀이 코멘트 마감을 2일 미뤘어요'))).toBe(true);
    expect((await ok('GET', '/admin/orders?view=extended')).orders).toHaveLength(1);

    // 마감이 지났어도 새 마감이 앞이면 환불하지 않는다. 미뤄도 이미 지난 때면 막는다
    await w.db.query(`update orders set due_at = now() - interval '1 day 1 hour' where id = $1`, [id]);
    await ok('POST', `/admin/orders/${id}/extend`, { days: 1, reason: 'x' }, 409);
    await ok('POST', `/admin/orders/${id}/extend`, { days: 2, reason: '시스템 장애' });
    expect((await jobs()).overdueRefunded).toBe(0);
    // 자료를 기다려 멈춘 마감은 남은 시간에 더한다
    await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '악보를 다시 올려 주세요' });
    const left = async () => (await w.db.query<{ s: string }>('select deadline_remaining_s::text as s from orders where id = $1', [id])).rows[0]!.s;
    expect((await order(id)).status).toBe('revision_requested');
    const s = Number(await left());
    await ok('POST', `/admin/orders/${id}/extend`, { days: 1, reason: '보완 자료 늦게 도착' });
    expect(Number(await left())).toBe(s + 86400);
    const done = await delivered();
    await ok('POST', `/admin/orders/${done}/extend`, { days: 1, reason: 'x' }, 409);
    expect((await logs('order.extend'))[0]!.detail).toMatchObject({ days: 2, reason: '학생과 합의. 이틀 더 드려요' });
  });

  it('정책: 변경 사유가 없으면 저장하지 않고, 있으면 기록에 남긴다', async () => {
    await ok('PUT', '/admin/settings/order_auto_confirm_days', { value: 9 }, 400);
    await ok('PUT', '/admin/settings/order_auto_confirm_days', { value: 9, reason: ' ' }, 400);
    await ok('PUT', '/admin/settings/order_auto_confirm_days', { value: 9, reason: '연말 휴무' });
    expect((await logs('setting.update')).map((l) => l.detail)).toEqual([{ before: 7, after: 9, reason: '연말 휴무' }]);
  });

  it('수수료 시작일: 과거는 거절, 시작 전에는 이전 수수료, 이미 만든 정산 · 주문 금액은 그대로', async () => {
    const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
    const fee = (body: object, status = 201) => ok('POST', '/admin/fee-policies', { productType: 'crit', rateBp: 0, fixedKrw: 0, note: '테스트', ...body }, status);
    const first = await delivered();
    await w.call('POST', `/orders/${first}/complete`, B);
    const net = async (id: string) => (await w.db.query<{ n: number }>('select net_krw::int as n from settlements where order_id = $1', [id])).rows[0]?.n;
    expect(await net(first)).toBe(20000);

    await fee({ fixedKrw: 5000, note: ' ' }, 400);
    await fee({ fixedKrw: 5000, startsOn: day(-1) }, 400);
    await fee({ fixedKrw: 5000, startsOn: '2027-02-31' }, 400);
    await fee({ fixedKrw: 4000, startsOn: day(3) });
    const crit = (await fee({ fixedKrw: 5000, startsOn: day(5) })).policies.filter((p: any) => p.productType === 'crit');
    // 예정 수수료는 새 것으로 바뀌고(4,000원 줄은 없음), 지금 수수료는 시작일 0시(한국 시간)에 끝난다
    const starts = Date.parse(`${day(5)}T00:00:00+09:00`);
    expect(crit.map((p: any) => p.fixedKrw)).toEqual([5000, 10000]);
    expect([Date.parse(crit[0].effectiveFrom), Date.parse(crit[1].effectiveTo)]).toEqual([starts, starts]);

    // 시작 전에 확정되면 이전 수수료
    const second = await delivered();
    const waiting = await delivered();
    await w.call('POST', `/orders/${second}/complete`, B);
    expect(await net(second)).toBe(20000);

    // 시작한 뒤: 이미 만든 정산과 주문 금액은 그대로. 확정 전이던 주문은 결제한 때의 수수료를 쓴다
    const paidAfter = await delivered();
    await w.db.query(`update fee_policies set effective_from = effective_from - interval '30 days', effective_to = effective_to - interval '6 days' where fixed_krw = 10000 and product_type = 'crit'`);
    await w.db.query(`update fee_policies set effective_from = effective_from - interval '6 days' where fixed_krw = 5000`);
    await w.db.query(`update orders set paid_at = now() - interval '3 days' where id = $1`, [waiting]);
    const expected = async (id: string) => (await w.json(await w.call('GET', '/orders?role=expert', E))).orders.find((o: any) => o.id === id).expectedNetKrw;
    expect([await expected(waiting), await expected(paidAfter)]).toEqual([20000, 25000]);
    await jobs();
    expect([await net(first), await net(second)]).toEqual([20000, 20000]);
    expect((await order(waiting)).amountKrw).toBe(30000);
    await w.call('POST', `/orders/${waiting}/complete`, B);
    await w.call('POST', `/orders/${paidAfter}/complete`, B);
    expect([await net(waiting), await net(paidAfter)]).toEqual([20000, 25000]);

    // 오늘을 고르면 지금부터
    await fee({ fixedKrw: 7000, startsOn: day(0) });
    const third = await delivered();
    await w.call('POST', `/orders/${third}/complete`, B);
    expect(await net(third)).toBe(23000);
  });

  it('소개 영상: 공개 중인 것만 노출 중지 · 다시 공개', async () => {
    const m = (await w.json(await w.call('POST', '/experts/profile/media', E, { url: 'https://youtu.be/abcdEFG123', title: '쇼팽' }))).media;
    await ok('POST', `/admin/expert-media/${m.id}/hide`, { reason: '신고 확인' }, 409);
    await ok('POST', `/admin/expert-media/${m.id}/approve`, {});
    const pub = async () => (await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`))).media.length;
    const tab = async (s: string) => (await ok('GET', `/admin/expert-media?status=${s}`)).media.length;
    expect([await pub(), await tab('approved'), await tab('hidden')]).toEqual([1, 1, 0]);
    await ok('POST', `/admin/expert-media/${m.id}/hide`, {}, 400);
    expect((await ok('POST', `/admin/expert-media/${m.id}/hide`, { reason: '신고 확인' })).media).toMatchObject({ status: 'approved', hiddenReason: '신고 확인' });
    expect([await pub(), await tab('approved'), await tab('hidden')]).toEqual([0, 0, 1]);
    expect((await inbox(E))[0]).toMatchObject({ title: '소개 영상이 학생에게 보이지 않게 됐어요', body: '쇼팽 · 신고 확인' });
    await ok('POST', `/admin/expert-media/${m.id}/show`, {});
    expect([await pub(), await tab('approved'), await tab('hidden')]).toEqual([1, 1, 0]);
  });

  it('운영 메모: 관리자만 보고, 기록에는 글을 남기지 않고, 탈퇴하면 지운다', async () => {
    const id = await w.userId(B);
    expect((await w.call('PUT', `/admin/users/${id}/memo`, B, { memo: 'x' })).status).toBe(403);
    await ok('PUT', `/admin/users/${id}/memo`, { memo: '전화로 환불 문의' });
    expect((await ok('GET', `/admin/users/${id}`)).user.adminMemo).toBe('전화로 환불 문의');
    expect(JSON.stringify(await w.json(await w.call('GET', '/me', B)))).not.toContain('전화로 환불 문의');
    expect(JSON.stringify(await logs('user.memo'))).not.toContain('전화로');
    await ok('PUT', `/admin/users/${w.expertId}/memo`, { memo: '선생님 메모' });
    expect((await ok('GET', `/admin/experts/${w.expertId}/summary`)).adminMemo).toBe('선생님 메모');
    expect((await w.call('DELETE', '/me', B, {})).status).toBeLessThan(300);
    expect((await w.db.query('select admin_memo from users where id = $1', [id])).rows).toEqual([{ admin_memo: null }]);
  });

  it('악보: 판매 중지한 것만 다시 시작하고, 자격이 해제된 선생님 것은 막는다', async () => {
    const id = await noteOnSale();
    await ok('POST', `/admin/notes/${id}/resume`, {}, 409);
    await ok('POST', `/admin/notes/${id}/suspend`, { reason: '학생 신고' });
    expect((await w.call('GET', `/market/notes/${id}`)).status).toBe(404);
    expect((await ok('POST', `/admin/notes/${id}/resume`, {})).note).toMatchObject({ status: 'on_sale', reviewNote: null });
    expect((await w.call('GET', `/market/notes/${id}`)).status).toBe(200);
    expect((await inbox(E))[0]!.title).toBe('악보 판매를 다시 시작했어요');
    await ok('POST', `/admin/notes/${id}/suspend`, { reason: '학생 신고' });
    await ok('POST', `/admin/experts/${w.expertId}/revoke`, { reason: '본인 요청' });
    await ok('POST', `/admin/notes/${id}/resume`, {}, 409);
  });

  it('서류를 열면 누가 무슨 사유로 열었는지 남는다', async () => {
    const f = await w.upload(E, { purpose: 'verification', fileName: 'deg.png', mimeType: 'image/png' });
    const doc = (await w.json(await w.call('POST', '/experts/profile/documents', E, { kind: 'education', title: '졸업 증명서', fileId: f }))).document;
    expect((await w.call('GET', `/admin/expert-documents/${doc.id}/file`, B)).status).toBe(403);
    expect(await logs('expert_document.open')).toEqual([]);
    await ok('GET', `/admin/expert-documents/${doc.id}/file?reason=${encodeURIComponent('가입 · 인증 심사')}`);
    expect(await logs('expert_document.open')).toEqual([{ target_id: doc.id, detail: { reason: '가입 · 인증 심사' } }]);
  });

  it('신고 결과는 신고한 사람에게만, 조치 이름은 운영 기록으로', async () => {
    await w.call('POST', '/reports', B, { targetType: 'expert', targetId: w.expertId, reason: '부적절한 소개' });
    const r = (await ok('GET', '/admin/reports')).reports[0];
    await ok('POST', `/admin/reports/${r.id}/resolve`, { status: 'resolved', action: '선생님에게 경고' }, 400);
    await ok('POST', `/admin/reports/${r.id}/resolve`, { status: 'resolved', action: '선생님에게 경고', note: '확인하고 안내했어요.' });
    expect((await inbox(B))[0]).toMatchObject({ title: '신고하신 내용을 확인했어요', body: '확인하고 안내했어요.' });
    expect(await inbox(E)).toEqual([]);
    expect((await ok('GET', '/admin/reports?group=done')).reports[0]).toMatchObject({ resolutionAction: '선생님에게 경고', resolutionNote: '확인하고 안내했어요.' });
  });

  it('리뷰: 숨길 때 사유가 필요하고, 신고 내용이 같이 온다', async () => {
    const id = await delivered();
    await w.call('POST', `/orders/${id}/complete`, B);
    expect((await w.call('POST', `/orders/${id}/review`, B, { stars: 2, body: '별로' })).status).toBeLessThan(300);
    const rv = (await ok('GET', '/admin/reviews')).reviews[0];
    expect(rv.reports).toEqual([]);
    await w.call('POST', '/reports', 'aa-other', { targetType: 'review', targetId: rv.id, reason: '비방' });
    expect((await ok('GET', '/admin/reviews')).reviews[0].reports).toMatchObject([{ reason: '비방' }]);
    await ok('PATCH', `/admin/reviews/${rv.id}`, { isHidden: true }, 400);
    await ok('PATCH', `/admin/reviews/${rv.id}`, { isHidden: true, reason: '개인 정보 노출' });
    expect((await ok('GET', '/admin/reviews?hidden=1')).reviews[0].hiddenReason).toBe('개인 정보 노출');
    await ok('PATCH', `/admin/reviews/${rv.id}`, { isHidden: false });
    expect((await ok('GET', '/admin/reviews')).reviews[0].hiddenReason).toBeNull();
  });

  it('없는 학교: 추가하고 연결은 이름이 달라도 이어지고, 반려하면 그 선생님 것만 빠지고 알린다', async () => {
    const teach = (id: string, ...schools: string[]) =>
      w.db.query('update expert_profiles set career = $2 where user_id = $1', [id, JSON.stringify({ teaching: schools.map((school) => ({ school, role: 'lecturer' })) })]);
    await teach(w.expertId, '베를린 예술대', '없는 음악원');
    const names = async () => (await ok('GET', '/admin/schools/unlisted')).schools.map((s: any) => s.name).sort();
    await ok('POST', '/admin/schools', { name: '베를린 국립 예술대학교', linkName: '베를린 예술대' }, 201);
    expect(await names()).toEqual(['없는 음악원']);
    expect((await w.db.query<{ s: string }>(`select career->'teaching'->0->>'school' as s from expert_profiles where user_id = $1`, [w.expertId])).rows[0]!.s).toBe('베를린 국립 예술대학교');
    // 연결할 선생님이 없으면 학교도 만들지 않는다
    await ok('POST', '/admin/schools', { name: '어떤 학교', linkName: '아무도 안 적음' }, 409);
    expect((await w.db.query(`select 1 from schools where name = '어떤 학교'`)).rows).toEqual([]);

    await ok('POST', '/admin/schools/unlisted/reject', { name: '없는 음악원', reason: '기타' }, 400);
    expect(await ok('POST', '/admin/schools/unlisted/reject', { name: '없는 음악원', reason: '학교를 확인할 수 없음', note: '정식 이름을 알려 주세요.' })).toEqual({ rejected: 1 });
    expect(await names()).toEqual([]);
    expect((await ok('GET', '/admin/dashboard')).unlistedSchools).toBe(0);
    expect((await inbox(E))[0]).toMatchObject({ title: '적어 주신 학교를 목록에 넣지 못했어요: 없는 음악원', body: '학교를 확인할 수 없음. 정식 이름을 알려 주세요.' });
    await ok('POST', '/admin/schools/unlisted/reject', { name: '없는 음악원', reason: '기타', note: 'x' }, 409);
    // 다른 선생님이 같은 이름을 적으면 다시 확인할 것으로 나온다
    await w.call('POST', '/experts/profile', 'aa-teacher', { displayName: '이코치', headline: 'x', categoryIds: [(await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id] });
    const t2 = await w.userId('aa-teacher');
    await teach(t2, '없는 음악원');
    await w.db.query(`update expert_profiles set status = 'pending' where user_id = $1`, [t2]);
    expect(await names()).toEqual(['없는 음악원']);
  });

  it('주문 목록을 선생님 하나로 거른다', async () => {
    const id = await paid();
    expect((await ok('GET', `/admin/orders?expertId=${w.expertId}`)).orders.map((o: any) => o.id)).toEqual([id]);
    expect((await ok('GET', `/admin/orders?expertId=${await w.userId(B)}`)).orders).toEqual([]);
    await ok('GET', '/admin/orders?expertId=x', undefined, 400);
  });
});
