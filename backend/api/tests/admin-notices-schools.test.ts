// 어드민 v8 시안에 있던 나머지: 공지 · 출강 학교 인원과 목록에 없는 학교 · 교수진 주문 · 추천 보상 · 파일 번호 찾기
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const A = 'w-admin';
const E = 'w-expert';
const B = 'nb-buyer';

describe('어드민 v8 나머지 칸', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
    await w.call('PATCH', '/me', B, { displayName: '김하윤' });
  });
  const ok = async (method: string, path: string, body?: unknown, status = 200) => {
    const r = await w.call(method, path, A, body);
    expect(r.status, `${method} ${path}`).toBe(status);
    return w.json(r);
  };
  const inbox = async (uid: string) => ((await w.json(await w.call('GET', '/me/notifications', uid))).notifications as any[]).filter((n) => n.kind === 'notice');

  it('공지: 써 두기만 하면 안 나가고, 발송하면 대상에게만 한 번 간다', async () => {
    const draft = { target: 'students', title: '연말 고객센터 안내', body: '답변이 늦어질 수 있어요.' };
    for (const uid of [B, E]) expect((await w.call('POST', '/admin/notices', uid, draft)).status).toBe(403);
    const { notice } = await ok('POST', '/admin/notices', draft, 201);
    expect(notice).toMatchObject({ ...draft, sentAt: null, sentCount: 0 });
    expect(await inbox(B)).toEqual([]);
    expect((await ok('PATCH', `/admin/notices/${notice.id}`, { ...draft, title: '연말 운영 안내' })).notice.title).toBe('연말 운영 안내');

    // 정지된 회원에게는 보내지 않는다
    await w.call('PATCH', '/me', 'nb-off', { displayName: '정지' });
    await w.db.query(`update users set status = 'suspended' where firebase_uid = 'nb-off'`);
    const sent = (await ok('POST', `/admin/notices/${notice.id}/send`, {})).notice;
    expect(sent.sentAt).not.toBeNull();
    const got = await inbox(B);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ title: '연말 운영 안내', body: '답변이 늦어질 수 있어요.' });
    expect(await inbox(E)).toEqual([]);
    const people = (await w.db.query<{ n: number }>(`select count(*)::int as n from notifications where kind = 'notice' and title = '연말 운영 안내'`)).rows[0]!.n;
    expect(sent.sentCount).toBe(people);
    expect((await w.db.query(`select 1 from notifications n join users u on u.id = n.user_id where u.firebase_uid in ('nb-off', 'w-admin') and n.title = '연말 운영 안내'`)).rows).toEqual([]);

    // 보낸 공지는 다시 보내거나 고치거나 지우지 못한다
    await ok('POST', `/admin/notices/${notice.id}/send`, {}, 409);
    await ok('PATCH', `/admin/notices/${notice.id}`, draft, 409);
    await ok('DELETE', `/admin/notices/${notice.id}`, undefined, 409);
    expect(await inbox(B)).toHaveLength(1);

    const t = (await ok('POST', '/admin/notices', { target: 'teachers', title: '정산 안내', body: '수요일에 지급해요.' }, 201)).notice;
    expect((await ok('POST', `/admin/notices/${t.id}/send`, {})).notice.sentCount).toBe(1);
    expect((await inbox(E)).map((n) => n.title)).toEqual(['정산 안내']);
    const d = (await ok('POST', '/admin/notices', draft, 201)).notice;
    await ok('DELETE', `/admin/notices/${d.id}`);
    expect((await ok('GET', '/admin/notices')).notices.map((n: any) => n.title)).toEqual(['정산 안내', '연말 운영 안내']);
    expect((await w.db.query<{ action: string }>(`select action from audit_logs where target_type = 'notice' order by created_at, id`)).rows.map((r) => r.action).sort()).toEqual(
      ['notice.create', 'notice.create', 'notice.create', 'notice.delete', 'notice.send', 'notice.send', 'notice.update'],
    );
  });

  it('출강 학교: 교수 · 겸임 · 강사 수, 목록에 없는 학교는 더하거나 연결하면 빠진다', async () => {
    const add = async (name: string, shortName: string) => (await ok('POST', '/admin/schools', { name, shortName }, 201)).school.id as string;
    const seoul = await add('가온대학교', '가온대');
    await w.db.query(`update expert_profiles set career = $2 where user_id = $1`, [
      w.expertId,
      JSON.stringify({ degree: 'master', teaching: [{ school: '가온대', role: 'full' }, { school: '가온 대학교', role: 'adjunct' }, { school: '나래예고', role: 'arts_school' }, { school: '다솔음대', role: 'lecturer' }] }),
    ]);
    const school = async (id: string) => (await ok('GET', '/admin/schools')).schools.find((s: any) => s.id === id);
    expect(await school(seoul)).toMatchObject({ teachers: { total: 1, prof: 1, adj: 1, lec: 0 }, createdAt: expect.any(String) });
    const names = async () => (await ok('GET', '/admin/schools/unlisted')).schools.map((s: any) => s.name).sort();
    expect(await names()).toEqual(['나래예고', '다솔음대']);
    expect((await ok('GET', '/admin/schools/unlisted')).schools[0].teachers).toEqual([{ id: w.expertId, displayName: expect.anything(), role: expect.any(String), status: 'approved' }]);
    expect((await ok('GET', '/admin/dashboard')).unlistedSchools).toBe(2);

    const narae = await add('나래예술고등학교', '나래예고');
    expect(await names()).toEqual(['다솔음대']);
    expect((await school(narae)).teachers).toEqual({ total: 1, prof: 0, adj: 0, lec: 1 });

    expect(await ok('POST', `/admin/schools/${seoul}/link`, { name: '다솔음대' })).toEqual({ changed: 1 });
    expect(await names()).toEqual([]);
    const { career } = (await w.db.query<{ career: any }>('select career from expert_profiles where user_id = $1', [w.expertId])).rows[0]!;
    expect(career.degree).toBe('master');
    expect(career.teaching).toEqual([{ school: '가온대', role: 'full' }, { school: '가온 대학교', role: 'adjunct' }, { school: '나래예고', role: 'arts_school' }, { school: '가온대학교', role: 'lecturer' }]);
    await ok('POST', `/admin/schools/${seoul}/link`, { name: '다솔음대' }, 409);
    // 관리자만 본다. 학교 고르기(공개) 응답에는 인원이 없다
    for (const p of ['/admin/schools', '/admin/schools/unlisted']) expect((await w.call('GET', p, B)).status).toBe(403);
    expect((await w.json(await w.call('GET', '/schools?q=가온', E))).schools[0]).not.toHaveProperty('teachers');
  });

  it('주문: 교수진 선생님 · 일반 선생님으로 거른다', async () => {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id as string;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk', orderId: p.providerOrderId, amount: p.amountKrw });
    const ids = async (tier: string) => (await ok('GET', `/admin/orders?sort=due&q=${id}&tier=${tier}`)).orders.map((o: any) => o.id);
    await w.db.query(`update expert_profiles set professor_type = null, career = '{"teaching":[{"school":"가온대","role":"lecturer"}]}' where user_id = $1`, [w.expertId]);
    expect([await ids('professor'), await ids('regular')]).toEqual([[], [id]]);
    await w.db.query(`update expert_profiles set career = '{"teaching":[{"school":"가온대","role":"assoc"}]}' where user_id = $1`, [w.expertId]);
    expect([await ids('professor'), await ids('regular')]).toEqual([[id], []]);
    await ok('GET', '/admin/orders?tier=vip', undefined, 400);
  });

  it('정산 묶음에 추천 보상 합계가 있고, 취소된 보상은 뺀다', async () => {
    await w.db.query(`insert into fee_policies (rate_bp, fixed_krw) select 0, 10000 where not exists (select 1 from fee_policies)`);
    const settled = async (key: string, reward: number, status: string) => {
      const id = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id as string;
      const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
      await w.call('POST', '/payments/confirm', B, { paymentKey: key, orderId: p.providerOrderId, amount: p.amountKrw });
      await w.db.query(
        `insert into settlements (order_id, expert_id, fee_policy_id, gross_krw, fee_krw, net_krw, status, confirmed_at)
         select id, expert_id, (select id from fee_policies limit 1), 30000, 10000, 20000, 'pending', '2026-11-15T03:00:00Z' from orders where id = $1`,
        [id],
      );
      await w.db.query(
        `insert into referral_rewards (referrer_id, expert_id, order_id, gross_krw, fee_krw, reward_pct, amount_krw, status)
         select (select id from users where firebase_uid = $2), expert_id, id, 30000, 10000, 3, $3, $4 from orders where id = $1`,
        [id, B, reward, status],
      );
    };
    await settled('pk1', 900, 'pending');
    await settled('pk2', 700, 'cancelled');
    const b = (await ok('GET', '/admin/settlement-batches')).batches;
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ count: 2, grossKrw: 60000, feeKrw: 20000, rewardKrw: 900 });
  });

  it('파일: 파일 번호 · 주문번호 앞자리로 찾는다', async () => {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id as string;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk', orderId: p.providerOrderId, amount: p.amountKrw });
    const media = await w.upload(B);
    const score = await w.upload(B, { fileName: 's.pdf', mimeType: 'application/pdf' });
    const other = await w.upload(B);
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: media, scoreMediaId: score, pieceTitle: '녹턴', faceConfirmed: true })).status).toBe(201);
    const find = async (q: string) => (await ok('GET', `/admin/media?q=${encodeURIComponent(q)}`)).files.map((f: any) => f.id).sort();
    expect(await find(other.slice(0, 8).toUpperCase())).toEqual([other]);
    expect(await find(id.slice(0, 8).toUpperCase())).toEqual([media, score].sort());
    expect(await find(id)).toEqual([media, score].sort());
    expect(await find('녹턴')).toEqual([]);
    expect(await find('%')).toEqual([]);
  });
});
