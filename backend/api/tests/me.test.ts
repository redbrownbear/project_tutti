import { beforeEach, describe, expect, it } from 'vitest';
import { transitionOrder } from '../src/modules/orders/orderStates.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('마이 페이지', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'test_ck_x' } });
  });

  async function paidOrder(buyer = 'buyer1', key = 'pk_1') {
    const orderId = (await w.json(await w.call('POST', '/orders', buyer, { serviceId: w.services.audio }))).order.id as string;
    const { providerOrderId } = (await w.json(await w.call('POST', '/payments/prepare', buyer, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', buyer, { paymentKey: key, orderId: providerOrderId, amount: 30000 });
    return orderId;
  }

  it('로그인이 필요하다', async () => {
    for (const p of ['/me', '/me/payments', '/me/favorites', '/me/notifications', '/me/files', '/me/inquiries']) {
      expect((await w.call('GET', p)).status).toBe(401);
    }
  });

  it('내 정보: 이메일을 직접 넣고 바꾸고 지울 수 있다', async () => {
    const r = await w.json(await w.call('PATCH', '/me', 'buyer1', { email: ' Me@Example.com ' }));
    expect(r.profile.email).toBe('me@example.com');
    expect((await w.call('PATCH', '/me', 'buyer1', { email: 'not-an-email' })).status).toBe(400);
    expect((await w.json(await w.call('PATCH', '/me', 'buyer1', { email: null }))).profile.email).toBeNull();
  });

  it('내 정보: 이름 · 분야 · 목표 · 수준 저장, 일부만 바꿔도 나머지는 그대로', async () => {
    const piano = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-piano'`)).rows[0]!.id;
    const r1 = await w.call('PATCH', '/me', 'buyer1', { displayName: '홍길동', categoryIds: [piano], goals: ['입시', '콩쿠르'], level: '전공' });
    expect(r1.status).toBe(200);
    expect((await w.json(r1)).profile).toMatchObject({ displayName: '홍길동', student: { categoryIds: [piano], goals: ['입시', '콩쿠르'], level: '전공' } });
    const r2 = await w.json(await w.call('PATCH', '/me', 'buyer1', { goals: ['취미'] }));
    expect(r2.profile.student).toMatchObject({ categoryIds: [piano], goals: ['취미'], level: '전공' });
    const r3 = await w.json(await w.call('PATCH', '/me', 'buyer1', { level: null }));
    expect(r3.profile.student.level).toBeNull();
    expect((await w.call('PATCH', '/me', 'buyer1', { categoryIds: ['00000000-0000-0000-0000-000000000000'] })).status).toBe(400);
    expect((await w.call('PATCH', '/me', 'buyer1', { role: 'admin' })).status).toBe(400);
    expect((await w.json(await w.call('GET', '/auth/me', 'buyer1'))).displayName).toBe('홍길동');
  });

  it('결제 내역: 내 결제만, 환불도 보인다', async () => {
    const a = await paidOrder('buyer1', 'pk_a');
    await paidOrder('buyer2', 'pk_b');
    await w.call('POST', '/orders', 'buyer1', { serviceId: w.services.video }); // 결제 전 — 안 보인다
    const { payments } = await w.json(await w.call('GET', '/me/payments', 'buyer1'));
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ orderId: a, amountKrw: 30000, status: 'done', orderTitle: 'audio 피드백', expertDisplayName: '김코치', kind: 'crit', noteId: null, pieceTitle: null });
    // 결제 수단 · 할부는 결제사가 돌려준 값만 보여 준다(카드 번호는 뒷자리 4개). 없으면 비어 있다
    await w.db.query(`update payments set raw = '{"PCD_PAY_CARDNAME":"신한","PCD_PAY_CARDNUM":"12345678****8821","PCD_PAY_CARDQUOTA":"00"}' where order_id = $1`, [a]);
    const p1 = (await w.json(await w.call('GET', '/me/payments', 'buyer1'))).payments[0];
    expect(p1).toMatchObject({ method: '신한 ****8821', installmentMonths: 0 });
    expect(JSON.stringify(p1)).not.toContain('12345678');
    await w.db.query(`update payments set raw = '{"method":"카드","card":{"number":"43301234****123*","installmentPlanMonths":3}}' where order_id = $1`, [a]);
    expect((await w.json(await w.call('GET', '/me/payments', 'buyer1'))).payments[0]).toMatchObject({ method: '카드 ****123*', installmentMonths: 3 });
  });

  it('고객정보: 저장 · 다시 읽기, 로그인 계정 이메일이 덮어쓰지 않는다, 옛 회원은 비어 있어도 된다', async () => {
    const old = (await w.json(await w.call('GET', '/me', 'buyer1'))).profile;
    expect(old.customer).toMatchObject({ joinedBy: null, birthDate: null, phone: null, complete: false });
    const c = { joinedBy: 'self', birthDate: '2001-02-03', phone: '010-1234-5678', email: ' Call@Example.com ' };
    const r = await w.json(await w.call('PATCH', '/me', 'buyer1', { customer: c, englishName: 'Kim', nickname: '피아노' }));
    expect(r.profile).toMatchObject({ englishName: 'Kim', nickname: '피아노', customer: { joinedBy: 'self', birthDate: '2001-02-03', phone: '01012345678', email: 'call@example.com', guardianName: null, complete: true } });
    await w.call('GET', '/auth/me', 'buyer1');
    expect((await w.json(await w.call('GET', '/me', 'buyer1'))).profile.customer.email).toBe('call@example.com');
    // 다른 칸만 바꿔도 고객정보는 그대로
    await w.call('PATCH', '/me', 'buyer1', { displayName: '홍길동', nickname: null });
    expect((await w.json(await w.call('GET', '/me', 'buyer1'))).profile).toMatchObject({ nickname: null, customer: { phone: '01012345678' } });
    // 필수 칸을 비우거나 잘못 적으면 저장하지 않는다
    for (const bad of [{ ...c, phone: '' }, { ...c, email: '' }, { ...c, birthDate: '2001-02-30' }, { ...c, birthDate: '2999-01-01' }, { ...c, joinedBy: 'guardian' }, { joinedBy: 'self' }]) {
      expect((await w.call('PATCH', '/me', 'buyer1', { customer: bad })).status).toBe(400);
    }
  });

  it('배우고 싶은 음악: 통째로 저장 · 비우기, 너무 많거나 길면 거절', async () => {
    const musicStyle = { music: ['재즈', '팝'], wants: ['반주'], other: '' };
    expect((await w.json(await w.call('PATCH', '/me', 'buyer1', { musicStyle }))).profile.student.musicStyle).toEqual(musicStyle);
    expect((await w.json(await w.call('PATCH', '/me', 'buyer1', { goals: ['hobby'] }))).profile.student.musicStyle).toEqual(musicStyle);
    expect((await w.call('PATCH', '/me', 'buyer1', { musicStyle: { ...musicStyle, music: Array.from({ length: 11 }, (_, i) => `m${i}`) } })).status).toBe(400);
    expect((await w.call('PATCH', '/me', 'buyer1', { musicStyle: { ...musicStyle, other: 'x'.repeat(31) } })).status).toBe(400);
    expect((await w.json(await w.call('PATCH', '/me', 'buyer1', { musicStyle: null }))).profile.student.musicStyle).toBeNull();
  });

  it('고객정보: 만 14세 미만은 보호자 가입 + 법정대리인 동의가 있어야 한다', async () => {
    const birthDate = `${new Date().getFullYear() - 10}-06-01`;
    const base = { birthDate, phone: '01012345678', email: 'p@example.com' };
    const code = async (customer: unknown) => (await w.json(await w.call('PATCH', '/me', 'buyer1', { customer }))).error?.code;
    expect(await code({ ...base, joinedBy: 'self' })).toBe('user.guardian_required');
    expect(await code({ ...base, joinedBy: 'guardian', guardianName: '김보호' })).toBe('user.guardian_consent_required');
    expect(await code({ ...base, joinedBy: 'guardian', guardianName: '김보호', guardianConsent: true })).toBeUndefined();
    // 한 번 동의했으면 다시 저장할 때 또 묻지 않는다
    expect(await code({ ...base, joinedBy: 'guardian', guardianName: '김보호', phone: '01099998888' })).toBeUndefined();
    const p = (await w.json(await w.call('GET', '/me', 'buyer1'))).profile;
    expect(p.customer).toMatchObject({ guardianName: '김보호', phone: '01099998888', complete: true });
    expect(p.customer.guardianConsentAt).not.toBeNull();
  });

  it('고객정보는 선생님 · 다른 회원에게 나가지 않고, 탈퇴하면 지운다', async () => {
    const [birthDate, phone, email] = ['1999-12-31', '01077776666', 'secret-contact@example.com'];
    const orderId = await paidOrder('buyer1', 'pk_priv');
    const saved = await w.call('PATCH', '/me', 'buyer1', { customer: { joinedBy: 'guardian', guardianName: '비밀보호자', birthDate, phone, email }, displayName: '학생' });
    expect(saved.status).toBe(200);
    const seen: string[] = [];
    for (const [uid, path] of [
      ['w-expert', `/orders/${orderId}`],
      ['w-expert', '/orders?role=expert'],
      ['w-expert', `/orders/${orderId}/submissions`],
      ['w-expert', '/me/notifications'],
      ['w-expert', '/chat/threads'],
      ['w-expert', '/me'],
      ['buyer2', '/me'],
      ['buyer2', `/orders/${orderId}`],
      [undefined, `/experts/${w.expertId}/reviews`],
    ] as const) {
      seen.push(await (await w.call('GET', path, uid)).text());
    }
    for (const v of [birthDate, phone, email, '비밀보호자']) expect(seen.join(' ')).not.toContain(v);
    expect((await w.call('GET', '/me')).status).toBe(401);
    // 탈퇴하면 이름 · 이메일과 함께 지운다
    await w.call('PATCH', '/me', 'gone1', { customer: { joinedBy: 'self', birthDate, phone, email }, nickname: '닉' });
    const id = await w.userId('gone1');
    expect((await w.call('DELETE', '/me', 'gone1', {})).status).toBe(200);
    const row = (
      await w.db.query<Record<string, unknown>>('select birth_date, birth_year, phone, contact_email, joined_by, guardian_name, english_name, nickname from users where id = $1', [id])
    ).rows[0]!;
    expect(Object.values(row).every((v) => v === null)).toBe(true);
  });

  it('찜: 추가 · 목록 · 해제, 없는 선생님 · 나 자신은 안 된다', async () => {
    expect((await w.call('PUT', `/me/favorites/${w.expertId}`, 'buyer1')).status).toBe(200);
    await w.call('PUT', `/me/favorites/${w.expertId}`, 'buyer1'); // 두 번 눌러도 하나
    const list = await w.json(await w.call('GET', '/me/favorites', 'buyer1'));
    expect(list.experts.map((e: any) => e.id)).toEqual([w.expertId]);
    expect((await w.json(await w.call('GET', '/me/favorites/ids', 'buyer1'))).ids).toEqual([w.expertId]);
    expect((await w.call('PUT', '/me/favorites/00000000-0000-0000-0000-000000000000', 'buyer1')).status).toBe(404);
    expect((await w.call('PUT', `/me/favorites/${w.expertId}`, 'w-expert')).status).toBe(400);
    await w.call('DELETE', `/me/favorites/${w.expertId}`, 'buyer1');
    expect((await w.json(await w.call('GET', '/me/favorites', 'buyer1'))).experts).toEqual([]);
  });

  it('알림함: 주문 상태가 바뀌면 쌓이고, 읽음 처리', async () => {
    const id = await paidOrder();
    const buyerId = await w.userId('buyer1');
    await w.db.transaction(async (tx) => {
      await transitionOrder(tx, id, 'submitted', { actor: 'buyer', userId: buyerId });
    });
    const n = await w.json(await w.call('GET', '/me/notifications', 'buyer1'));
    expect(n.notifications.map((x: any) => x.title)).toEqual([expect.stringMatching(/^[\d,]+원 결제가 완료됐어요$/)]);
    expect(n.notifications[0]).toMatchObject({ kind: 'pay', link: `#/orders/${id}`, body: 'audio 피드백', readAt: null });
    expect(n.unread).toBe(1);
    const e = await w.json(await w.call('GET', '/me/notifications', 'w-expert'));
    expect(e.notifications.map((x: any) => x.title)).toEqual(['새 코멘트 요청이 접수됐어요']);
    // 남의 알림은 읽음 처리되지 않는다
    expect((await w.json(await w.call('POST', '/me/notifications/read', 'w-expert', { ids: [n.notifications[0].id] }))).updated).toBe(0);
    expect((await w.json(await w.call('POST', '/me/notifications/read', 'buyer1', {}))).updated).toBe(1);
    expect((await w.json(await w.call('GET', '/me/notifications', 'buyer1'))).unread).toBe(0);
  });

  it('알림 설정: 기본값, 마케팅 동의 시각', async () => {
    const d = await w.json(await w.call('GET', '/me/notification-settings', 'buyer1'));
    expect(d.settings).toMatchObject({ browser: true, alimtalk: true, marketing: false, marketingAgreedAt: null });
    const on = await w.json(await w.call('PUT', '/me/notification-settings', 'buyer1', { marketing: true }));
    expect(on.settings.marketing).toBe(true);
    expect(on.settings.marketingAgreedAt).toBeTruthy();
    const again = await w.json(await w.call('PUT', '/me/notification-settings', 'buyer1', { browser: false }));
    expect(again.settings).toMatchObject({ browser: false, marketing: true, marketingAgreedAt: on.settings.marketingAgreedAt });
    const off = await w.json(await w.call('PUT', '/me/notification-settings', 'buyer1', { marketing: false }));
    expect(off.settings.marketingAgreedAt).toBeNull();
    expect((await w.call('PUT', '/me/notification-settings', 'buyer1', { sms: true })).status).toBe(400);
  });

  it('내 파일: 진행 중 주문의 파일은 못 지우고, 끝난 뒤에는 지운다', async () => {
    const id = await paidOrder();
    const fileId = await w.upload('buyer1');
    expect((await w.call('POST', `/orders/${id}/submissions`, 'buyer1', { mediaId: fileId })).status).toBe(201);
    const loose = await w.upload('buyer1', { fileName: 'take2.mp3' });
    const { files } = await w.json(await w.call('GET', '/me/files', 'buyer1'));
    expect(files.find((f: any) => f.id === fileId)).toMatchObject({ deletable: false, order: { id, status: 'submitted' } });
    expect(files.find((f: any) => f.id === loose)).toMatchObject({ deletable: true, order: null });
    expect((await w.call('DELETE', `/me/files/${fileId}`, 'buyer1')).status).toBe(409);
    expect((await w.call('DELETE', `/me/files/${loose}`, 'buyer2')).status).toBe(404);
    expect(await w.json(await w.call('DELETE', `/me/files/${loose}`, 'buyer1'))).toEqual({ status: 'deleted' });
    expect((await w.json(await w.call('GET', '/me/files', 'buyer1'))).files.map((f: any) => f.id)).toEqual([fileId]);
  });

  it('탈퇴: 진행 중 주문이 있으면 막고, 없으면 지운 뒤 다시 들어오면 새 회원', async () => {
    const id = await paidOrder();
    const before = await w.userId('buyer1');
    expect((await w.call('DELETE', '/me', 'buyer1', {})).status).toBe(409);
    await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', { reason: '테스트' });
    expect((await w.call('DELETE', '/me', 'buyer1', { reason: '안 써요' })).status).toBe(200);
    const row = (await w.db.query<any>('select status, email, display_name from users where id = $1', [before])).rows[0];
    expect(row).toMatchObject({ status: 'deleted', email: null, display_name: null });
    const after = await w.userId('buyer1');
    expect(after).not.toBe(before);
    // 관리자 계정은 일반 사이트 API에 들어오지 못한다(탈퇴도 여기서는 못 한다)
    expect((await w.call('DELETE', '/me', 'w-admin', {})).status).toBe(403);
  });

  it('탈퇴: 올린 파일은 바로 만료(접근 막힘), 원본은 파일 작업이 지운다', async () => {
    const f = await w.upload('buyer1');
    expect((await w.call('DELETE', '/me', 'buyer1', {})).status).toBe(200);
    const row = (await w.db.query<any>('select status, (expires_at <= now()) as expired from media_files where id = $1', [f])).rows[0];
    expect(row.expired).toBe(true);
    const { runFileJobs } = await import('../src/modules/jobs/files.js');
    const r = await runFileJobs(w.db as any, w.storage);
    expect(r).toMatchObject({ expired: 1, deleted: 1 });
    expect((await w.db.query<any>('select status from media_files where id = $1', [f])).rows[0].status).toBe('deleted');
  });

  it('탈퇴: 선생님은 받지 못한 정산금이 있으면 막힌다', async () => {
    const id = await paidOrder();
    // 끝난 주문 + 지급 전 정산 한 줄
    await w.db.query(`update orders set status = 'completed' where id = $1`, [id]);
    await w.db.query(
      `insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at)
       values ($1, $2, 30000, 10000, 20000, 'payable', now())`,
      [id, w.expertId],
    );
    const res = await w.call('DELETE', '/me', 'w-expert', {});
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('user.has_unpaid_settlements');
    await w.db.query(`update settlements set status = 'paid', paid_at = now() where order_id = $1`, [id]);
    expect((await w.call('DELETE', '/me', 'w-expert', {})).status).toBe(200);
  });

  it('1:1 문의 → 관리자 답변 → 알림', async () => {
    const id = await paidOrder();
    expect((await w.call('POST', '/me/inquiries', 'buyer1', { category: 'order', title: '마감', body: '언제 와요?', orderId: id })).status).toBe(201);
    expect((await w.call('POST', '/me/inquiries', 'buyer2', { category: 'order', title: 'x', body: 'y', orderId: id })).status).toBe(404);
    const open = await w.json(await w.call('GET', '/admin/inquiries', 'w-admin'));
    expect(open.inquiries).toHaveLength(1);
    const iq = open.inquiries[0];
    expect((await w.call('POST', `/admin/inquiries/${iq.id}/answer`, 'w-admin', { answer: '내일 와요' })).status).toBe(200);
    const mine = await w.json(await w.call('GET', '/me/inquiries', 'buyer1'));
    expect(mine.inquiries[0]).toMatchObject({ status: 'answered', answer: '내일 와요' });
    const n = await w.json(await w.call('GET', '/me/notifications', 'buyer1'));
    expect(n.notifications[0]).toMatchObject({ kind: 'notice', title: '1:1 문의에 답변이 달렸어요' });
  });

  it('건의하기는 1:1 문의에 분류 건의(suggestion)로 남고, 모르는 분류는 받지 않는다', async () => {
    const sent = await w.call('POST', '/me/inquiries', 'buyer1', { category: 'suggestion', title: '제 악기가 없어요', body: '제 악기가 없어요\n\n(보낸 화면: /find)' });
    expect(sent.status).toBe(201);
    expect((await w.json(sent)).inquiry).toMatchObject({ category: 'suggestion', status: 'open' });
    const admin = await w.json(await w.call('GET', '/admin/inquiries', 'w-admin'));
    expect(admin.inquiries.map((q: any) => q.category)).toContain('suggestion');
    expect((await w.call('POST', '/me/inquiries', 'buyer1', { category: 'idea', title: 'x', body: 'y' })).status).toBe(400);
  });

  it('신고 → 관리자 처리, FAQ는 로그인 없이', async () => {
    const r = await w.call('POST', '/reports', 'buyer1', { targetType: 'expert', targetId: w.expertId, reason: '부적절한 소개' });
    expect(r.status).toBe(201);
    const again = await w.json(await w.call('POST', '/reports', 'buyer1', { targetType: 'expert', targetId: w.expertId, reason: '또' }));
    expect(again.report.id).toBe((await w.json(r)).report.id);
    const list = await w.json(await w.call('GET', '/admin/reports', 'w-admin'));
    expect(list.reports).toHaveLength(1);
    expect((await w.call('POST', `/admin/reports/${list.reports[0].id}/resolve`, 'w-admin', { status: 'dismissed' })).status).toBe(400);
    expect((await w.call('POST', `/admin/reports/${list.reports[0].id}/resolve`, 'w-admin', { status: 'dismissed', note: '확인했어요' })).status).toBe(200);
    expect((await w.call('POST', `/admin/reports/${list.reports[0].id}/resolve`, 'w-admin', { status: 'resolved', note: '또' })).status).toBe(409);

    // 기본 FAQ 18개(0119): 정책값이 답에 들어가고, 정하지 않은 값은 숫자 없이 쓴다
    await w.db.query(`update app_settings set value = '48' where key = 'order_accept_hours'`);
    await w.db.query(`update app_settings set value = '120' where key = 'order_feedback_deadline_hours'`);
    const base = (await w.json(await w.call('GET', '/faqs'))).faqs;
    expect(base).toHaveLength(18);
    const answer = (q: string) => base.find((f: any) => f.question.startsWith(q)).answer;
    expect(answer('필기한 악보는')).toContain('결제 후 2일 안에 수락하고, 수락한 날부터 5일 안에');
    expect(answer('영상은 얼마나')).toContain('90분 · 1GB까지'); // 테스트 설정(fixtures)의 영상 상한은 1GB
    expect(answer('받은 코멘트에')).toContain('7일 안에 1번까지');
    expect(answer('주문이 들어오면')).toContain('주문마다 1번까지, 한 번에 24시간');
    expect(JSON.stringify(base)).not.toContain('{{');
    await w.db.query(`delete from app_settings where key in ('material_fix_reply_days', 'order_deadline_extension')`);
    const unset = (await w.json(await w.call('GET', '/faqs'))).faqs;
    expect(unset.find((f: any) => f.question.startsWith('선생님이 자료를')).answer).toContain('정해진 기한 안에 올리지 않으면');
    expect(JSON.stringify(unset)).not.toContain('{{');
    await w.db.query('delete from faqs');
    await w.call('POST', '/admin/faqs', 'w-admin', { category: '결제', question: '환불은?', answer: '작성 전까지 전액', sortOrder: 1, isActive: true });
    const hidden = await w.json(await w.call('POST', '/admin/faqs', 'w-admin', { category: '기타', question: '숨김', answer: 'x', sortOrder: 2, isActive: true }));
    await w.call('PATCH', `/admin/faqs/${hidden.faq.id}`, 'w-admin', { isActive: false });
    const faqs = await w.json(await w.call('GET', '/faqs'));
    expect(faqs.faqs.map((f: any) => f.question)).toEqual(['환불은?']);
  });
});

describe('가입 정보: 태어난 해 · 법정대리인 동의(웹 v4 #22)', () => {
  it('만 14세 미만일 수 있으면 동의가 있어야 하고 동의 시각을 남긴다', async () => {
    const w = await makeWorld();
    const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date()));
    const put = (body: unknown) => w.call('PUT', '/me/age', 'age1', body);
    expect((await put({ birthYear: year + 1 })).status).toBe(400);
    const no = await put({ birthYear: year - 13 });
    expect(no.status).toBe(400);
    expect((await w.json(no)).error.code).toBe('user.guardian_consent_required');
    expect((await put({ birthYear: year - 14 })).status).toBe(400);
    const ok = await w.json(await put({ birthYear: year - 13, guardianConsent: true }));
    expect(ok.age.guardianConsentAt).not.toBeNull();
    const me = await w.json(await w.call('GET', '/auth/me', 'age1'));
    expect(me).toMatchObject({ birthYear: year - 13 });
    expect(me.ageConfirmedAt).not.toBeNull();
    // 성인은 동의 없이, 동의 시각은 비운다
    const adult = await w.json(await put({ birthYear: year - 30 }));
    expect(adult.age).toMatchObject({ birthYear: year - 30, guardianConsentAt: null });
  });
});
