import type { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { createMemoryStorage } from '../src/lib/storage.js';
import type { TextDeps } from '../src/modules/texts/service.js';
import type { PushSender } from '../src/modules/push/service.js';
import { transitionOrder } from '../src/modules/orders/orderStates.js';
import type { PaymentDeps } from '../src/modules/payments/service.js';
import type { BankPayoutDeps } from '../src/modules/payouts/bank.js';
import type { PaypleHubDeps } from '../src/modules/payouts/payple-service.js';
import type { PayoutDeps } from '../src/modules/payouts/toss.js';
import { TossError } from '../src/modules/payments/toss.js';
import type { TossClient, TossPayment } from '../src/modules/payments/toss.js';
import { freshDb } from './helpers.js';
import type { LiveKitConfig } from '../src/modules/video/livekit.js';

export const fakeVerify: VerifyIdToken = async (token) => {
  const m = /^ok:(.+)$/.exec(token);
  if (!m?.[1]) throw new Error('invalid token');
  return { uid: m[1], email: null };
};

/** 테스트용 업로드 상한. 실제 값은 정책이 정해지면 운영 설정으로 넣는다. */
export const TEST_UPLOAD_LIMITS = {
  audio: { maxBytes: 50_000_000, mimeTypes: ['audio/mpeg', 'audio/mp4', 'audio/aac'], extensions: ['mp3', 'm4a', 'aac'] },
  video: { maxBytes: 500_000_000, mimeTypes: ['video/mp4', 'video/quicktime'], extensions: ['mp4', 'mov'] },
  image: { maxBytes: 20_000_000, mimeTypes: ['image/jpeg', 'image/png'], extensions: ['jpg', 'jpeg', 'png'] },
  document: { maxBytes: 20_000_000, mimeTypes: ['application/pdf'], extensions: ['pdf'] },
};

export type World = Awaited<ReturnType<typeof makeWorld>>;

/**
 * 승인된 전문가 · 판매 중인 서비스(유형별) · 관리자가 있는 앱.
 * 주문은 결제가 아직 없어서 상태 전이표를 직접 거쳐 제출 대기로 옮긴다.
 */
export async function makeWorld(opts: { limits?: boolean; corsOrigins?: string[]; payments?: PaymentDeps; payouts?: PayoutDeps; paypleHub?: PaypleHubDeps; bankPayout?: BankPayoutDeps; jobsToken?: string; push?: PushSender; texts?: TextDeps; liveKit?: LiveKitConfig } = {}) {
  const db: PGlite = await freshDb();
  // 원천징수 세율은 날짜에 따라 바뀐다(0100: 2027-01-01부터 2% + 0.2%). 테스트는 실행하는 날과 상관없도록 3% + 0.3% 하나로 고정한다
  await db.query(`delete from tax_rules where income_type = 'business'`);
  await db.query(`insert into tax_rules (income_type, income_rate_bp, local_rate_bp, note) values ('business', 300, 30, '테스트 고정값')`);
  const storage = createMemoryStorage();
  const app = createApp({ verifyIdToken: fakeVerify, db, storage, corsOrigins: opts.corsOrigins, payments: opts.payments, payouts: opts.payouts, paypleHub: opts.paypleHub, bankPayout: opts.bankPayout, jobsToken: opts.jobsToken, push: opts.push, texts: opts.texts, liveKit: opts.liveKit });
  // 마이그레이션이 영상 상한(0021)을 넣어 두므로 테스트 값으로 덮어쓴다
  if (opts.limits !== false) {
    await db.query(
      `insert into app_settings (key, value) values ('upload_limits', $1)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify(TEST_UPLOAD_LIMITS)],
    );
  } else {
    await db.query(`delete from app_settings where key = 'upload_limits'`);
  }

  // 거래는 닫힌 채로 시작한다(0082). 거래를 보는 테스트가 대부분이라 여기서 연다 — 막힘은 trade-closed.test.ts
  await db.query(`update app_settings set value = 'true' where key = 'trade_open'`);
  // 고객정보는 이미 받기 시작한 상태로(시행일 전은 customer-required.test에서 따로 본다)
  await db.query(`update app_settings set value = '"2026-01-01T00:00:00+09:00"' where key = 'customer_info_from'`);
  // 정산 계좌 등록도 닫힌 채로 시작한다(0083). 막힘은 payout-account-closed.test.ts
  await db.query(`update app_settings set value = 'true' where key = 'payout_account_open'`);
  // 마이그레이션(0081)이 자체 정산을 켜 두므로, 지급대행을 보는 테스트에서는 끈다
  if (!opts.bankPayout) await db.query(`update app_settings set value = 'false' where key = 'self_settlement_enabled'`);

  async function call(method: string, path: string, uid?: string, body?: unknown, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { ...extra };
    if (uid) headers.Authorization = `Bearer ok:${uid}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    return app.request(path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  }
  async function json<T = Record<string, any>>(res: Response): Promise<T> {
    return (await res.json()) as T;
  }
  async function userId(uid: string): Promise<string> {
    return (await json<{ id: string }>(await call('GET', '/auth/me', uid))).id;
  }

  const cat = async (slug: string) =>
    (await db.query<{ id: string }>('select id from categories where slug = $1', [slug])).rows[0]!.id;
  const vocal = await cat('music-voice');
  const comic = await cat('music-piano'); // 이미지 · 문서
  const adminId = await userId('w-admin');
  await db.query(`insert into user_roles (user_id, role) values ($1, 'admin')`, [adminId]);
  const profile = await json<{ profile: { id: string } }>(
    await call('POST', '/experts/profile', 'w-expert', { displayName: '김코치', headline: '보컬 · 웹툰 코치', categoryIds: [vocal, comic], lessonGoals: ['major', 'hobby'], lessonModes: ['comment'] }),
  );
  const expertId = profile.profile.id;
  await call('POST', '/experts/profile/submit', 'w-expert');
  await call('POST', `/admin/experts/${expertId}/approve`, 'w-admin', {});
  const services: Record<string, string> = {};
  for (const mediaType of ['audio', 'video', 'image', 'document'] as const) {
    const res = await call('POST', '/expert-services', 'w-expert', {
      categoryId: mediaType === 'audio' || mediaType === 'video' ? vocal : comic,
      title: `${mediaType} 피드백`,
      mediaType,
      priceKrw: 30000,
    });
    if (res.status !== 201) throw new Error(`service ${mediaType} ${res.status} ${await res.text()}`);
    services[mediaType] = (await json<{ service: { id: string } }>(res)).service.id;
  }

  /** 구매자의 주문을 만들고 결제 확인 · 제출 대기까지 옮긴다. */
  async function orderReady(buyer: string, mediaType: keyof typeof services = 'audio'): Promise<string> {
    const res = await call('POST', '/orders', buyer, { serviceId: services[mediaType] });
    const orderId = (await json<{ order: { id: string } }>(res)).order.id;
    await db.transaction(async (tx) => {
      await transitionOrder(tx, orderId, 'paid', { actor: 'system', userId: null });
      await transitionOrder(tx, orderId, 'waiting_submission', { actor: 'system', userId: null });
    });
    return orderId;
  }

  /** presign → 저장소에 올린 것처럼 → complete. 업로드된 media id. */
  async function upload(
    uid: string,
    /** data: 저장소에 넣을 실제 내용. 악보 쪽(note_page)은 서버가 내용을 읽으므로 주지 않으면 악보 모양 그림을 넣는다 */
    file: { purpose?: string; fileName?: string; mimeType?: string; sizeBytes?: number; pageCount?: number; data?: Buffer } = {},
  ): Promise<string> {
    const body = {
      purpose: file.purpose ?? 'submission',
      fileName: file.fileName ?? 'take1.mp3',
      mimeType: file.mimeType ?? 'audio/mpeg',
      sizeBytes: file.sizeBytes ?? 1000,
      ...(file.pageCount ? { pageCount: file.pageCount } : {}),
    };
    const pres = await call('POST', '/uploads/presign', uid, body);
    if (pres.status !== 201) throw new Error(`presign ${pres.status} ${await pres.text()}`);
    const { mediaId } = await json<{ mediaId: string }>(pres);
    const path = (await db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [mediaId]))
      .rows[0]!.storage_path;
    const data = file.data ?? (body.purpose === 'note_page' || body.purpose === 'feedback_page' ? await sampleScore(body.mimeType) : undefined);
    storage.put(path, body.sizeBytes, body.mimeType, data);
    const done = await call('POST', '/uploads/complete', uid, { mediaId });
    if (done.status !== 200) throw new Error(`complete ${done.status} ${await done.text()}`);
    return mediaId;
  }

  // 준비하면서 쌓인 알림(선생님 승인 등)은 비우고 시작한다
  await db.query('delete from notifications');
  return { db, app, storage, call, json, userId, expertId, adminId, services, orderReady, upload };
}

const samples = new Map<string, Buffer>();
/** 악보 모양 그림(오선 6단, 600×800). 위아래가 다르게 생겨 맛보기(위쪽만 선명)를 확인할 수 있다 */
export async function sampleScore(mimeType = 'image/png'): Promise<Buffer> {
  const hit = samples.get(mimeType);
  if (hit) return hit;
  const { default: sharp } = await import('sharp');
  const lines = Array.from({ length: 6 }, (_, s) =>
    Array.from({ length: 5 }, (_, l) => `<path d="M30 ${90 + s * 115 + l * 9}H570" stroke="#111" stroke-width="1.5"/>`).join('') +
    Array.from({ length: 12 }, (_, n) => `<ellipse cx="${60 + n * 42}" cy="${95 + s * 115 + ((n * 7 + s * 3) % 5) * 9}" rx="7" ry="5" fill="#111"/>`).join(''),
  ).join('');
  const img = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#fff"/>${lines}</svg>`));
  const out = await (mimeType === 'image/jpeg' ? img.jpeg() : img.png()).toBuffer();
  samples.set(mimeType, out);
  return out;
}

/** 토스 흉내: 승인한 결제를 기억하고, 같은 멱등 키로 다시 오면 같은 결과를 준다 */
export function fakeToss() {
  const payments = new Map<string, TossPayment>();
  const calls: { op: string; key?: string }[] = [];
  let failNext: TossError | null = null;
  const toss: TossClient = {
    async confirm(input, key) {
      calls.push({ op: 'confirm', key });
      if (failNext) {
        const e = failNext;
        failNext = null;
        throw e;
      }
      const existing = payments.get(input.paymentKey);
      if (existing) return existing;
      const p: TossPayment = {
        paymentKey: input.paymentKey,
        orderId: input.orderId,
        status: 'DONE',
        totalAmount: input.amount,
        balanceAmount: input.amount,
        approvedAt: '2026-12-08T15:00:00+09:00',
      };
      payments.set(input.paymentKey, p);
      return p;
    },
    async get(paymentKey) {
      calls.push({ op: 'get' });
      const p = payments.get(paymentKey);
      if (!p) throw new TossError(404, 'NOT_FOUND_PAYMENT', '없음');
      return p;
    },
    async cancel(paymentKey, input, key) {
      calls.push({ op: 'cancel', key });
      const p = payments.get(paymentKey)!;
      const amt = input.cancelAmount ?? p.balanceAmount;
      const next: TossPayment = {
        ...p,
        balanceAmount: p.balanceAmount - amt,
        status: p.balanceAmount - amt === 0 ? 'CANCELED' : 'PARTIAL_CANCELED',
      };
      payments.set(paymentKey, next);
      return next;
    },
  };
  return {
    toss,
    payments,
    calls,
    failWith: (e: TossError) => {
      failNext = e;
    },
  };
}

