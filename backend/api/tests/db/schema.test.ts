import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyMigrations, loadMigrations } from '../../src/lib/db/migrate.js';

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  const applied = await applyMigrations(db, await loadMigrations());
  expect(applied).toContain('0001_init.sql');
});

// 테스트마다 트랜잭션 하나 — 끝나면 되돌려 다음 테스트가 빈 표에서 시작한다
beforeEach(async () => {
  await db.exec('begin');
  return async () => {
    await db.exec('rollback');
  };
});

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<T>(sql, params);
  return rows[0] as T;
}

/**
 * 실패해야 하는 문장을 savepoint 안에서 실행한다. 실패한 문장이 바깥 트랜잭션을
 * 깨뜨리지 않게 savepoint로 되돌리고, 오류 메시지가 pattern과 맞는지 본다.
 */
async function rejects(sql: string, params: unknown[], pattern: RegExp) {
  await db.exec('savepoint t');
  let error: unknown;
  try {
    await db.query(sql, params);
  } catch (e) {
    error = e;
  }
  await db.exec('rollback to savepoint t');
  expect(error, `should fail: ${sql}`).toBeInstanceOf(Error);
  expect((error as Error).message).toMatch(pattern);
}

const CHECK = /check constraint/i;
const UNIQUE = /unique|duplicate key/i;

async function newUser(uid: string) {
  return one<{ id: string }>('insert into users (firebase_uid) values ($1) returning id', [uid]);
}

/** 사용자 · 전문가 · 서비스 · 주문 · 제출물까지 한 벌 만든다. */
async function seedOrder() {
  const buyer = await newUser('buyer-uid');
  const expert = await newUser('expert-uid');
  await db.query(`insert into expert_profiles (user_id, status) values ($1, 'approved')`, [expert.id]);
  const cat = await one<{ id: string }>(
    `insert into categories (slug, name, media_types) values ('vocal', '보컬', '{audio,video}') returning id`,
  );
  const svc = await one<{ id: string }>(
    `insert into expert_services (expert_id, category_id, title, media_type, price_krw)
     values ($1, $2, '보컬 피드백', 'audio', 30000) returning id`,
    [expert.id, cat.id],
  );
  const order = await one<{ id: string }>(
    `insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw)
     values ($1, $2, $3, '{"title":"보컬 피드백","price_krw":30000}', 30000) returning id`,
    [buyer.id, expert.id, svc.id],
  );
  const file = await one<{ id: string }>(
    `insert into media_files (owner_id, purpose, storage_path, file_type, mime_type, file_size)
     values ($1, 'submission', 'submissions/a.m4a', 'audio', 'audio/mp4', 1000) returning id`,
    [buyer.id],
  );
  const sub = await one<{ id: string }>(
    `insert into submissions (order_id, submitter_id, media_file_id, seq) values ($1, $2, $3, 1) returning id`,
    [order.id, buyer.id, file.id],
  );
  return { buyer, expert, svc, order, file, sub };
}

describe('migrations', () => {
  it('re-running applies nothing', async () => {
    expect(await applyMigrations(db, await loadMigrations())).toEqual([]);
  });
});

describe('0001_init schema', () => {
  it('seeds only approved policy values (file retention 7, crit · feedback values from the mock) and mock fee policies', async () => {
    const { rows } = await db.query<{ key: string; value: unknown }>('select key, value from app_settings order by key');
    expect(rows).toEqual([
      // 2026-12-22 선생님 지급 · 세금(0089): 송금 업체 · 세무사 확인 전이라 끔
      { key: 'bank_auto_transfer_enabled', value: false },
      // 0116 웹 시안 v17: 승인된 선생님이 고친 학력 · 경력은 확인한 뒤 공개
      { key: 'career_edit_review', value: true },
      // 2026-12-10 작업 지시(웹 v4 #20): 코멘트 보완 요청 도착 후 7일 · 선생님 답 3일 · 주문당 1번(0030)
      { key: 'comment_fix_reply_days', value: 3 },
      { key: 'comment_fix_request_days', value: 7 },
      { key: 'comment_fix_request_max', value: 1 },
      // 2026-12-10 결정(웹 v4): 홈 큐레이션 기준(0025)
      // 2026-12-11 사용자 결정: 코멘트 기본가에 4분 포함, 넘으면 선생님이 정한 1분당 금액(0049)
      { key: 'crit_included_minutes', value: 4 },
      // 2026-12-12 QA H-2: 코멘트 가격 1천 원 단위 · 상품 가격 1천~500만 원(0056, 임시값 — 확정 필요)
      { key: 'crit_price_unit_krw', value: 1000 },
      // 2026-12-15 사용자: 영상 먼저 올리는 흐름 유지(0069 → 0071), 영상 없이 결제하면 기본 금액
      { key: 'crit_upload_before_pay', value: true },
      { key: 'curation_loved_min_reviews', value: 100 },
      { key: 'curation_new_expert', value: { maxDays: 90, maxComments: 40 } },
      { key: 'customer_info_from', value: '2027-01-07T00:00:00+09:00' }, // 0118 처리방침 시행일
      // 2026-12-27 시안: 고객정보가 있어야 코멘트 신청 · 악보 구매(0102)
      { key: 'customer_info_required', value: true },
      // 2026-12-11 사용자 결정: 무응답 3번 경고 · 5번 휴면(0048)
      { key: 'expert_no_response_pause_count', value: 5 },
      { key: 'expert_no_response_warn_count', value: 3 },
      // 2026-12-11에 다시 켰다가(0050) 2026-12-22 사용자 결정으로 끔 — 학생이 직접 가린 영상을 올린다(웹 v16, 0088)
      { key: 'face_blur_auto_enabled', value: false },
      { key: 'feedback_headline_max_chars', value: 40 },
      { key: 'feedback_rating', value: { max: 10, step: 0.5 } },
      { key: 'file_retention_days', value: 7 },
      // 2026-12-10 결정(웹 v4): 취미 코멘트 가격(0026) · 레슨 가격 단위(0028/0040)
      { key: 'hobby_comment_price', value: { ratio: 0.4, minKrw: 20000, roundKrw: 10000, optionsKrw: [20000, 30000, 40000, 50000] } },
      // 2026-12-12 회의(0058): 레슨 먼저 결제 → 선생님 수락, 3일 안에 답이 없으면 환불
      { key: 'lesson_accept_hours', value: 72 },
      // web v4 · 앱 v12(0040): 무료 취소 3일, 화상 레슨 5분 전 열림
      { key: 'lesson_free_cancel_hours', value: 72 },
      { key: 'lesson_pay_first', value: true },
      { key: 'lesson_price_unit_krw', value: 1000 },
      // 2026-12-10 사용자 결정: 녹화 유지 · 관리자가 끌 수 있음(0042)
      { key: 'lesson_recording_enabled', value: true },
      { key: 'lesson_room_open_before_min', value: 5 },
      { key: 'lesson_room_test_mode', value: true },
      // 결제 대기 레슨이 칸을 잡아 두는 시간 임시값(0065)
      { key: 'lesson_unpaid_hold_minutes', value: 30 },
      // 앱 v14 악보마켓 임시값(0064): HOT 상위 5 · NEW 14일
      { key: 'market_hot_count', value: 5 },
      { key: 'market_new_days', value: 14 },
      // 2026-12-20 웹 v15: 자료 보완 요청 3일 무응답 → 코멘트 없이 정산(0076, 가정)
      { key: 'material_fix_reply_days', value: 3 },
      // 2026-12-10 회의: 원본 내려받기 약 5번(0045)
      { key: 'media_download_limit', value: 5 },
      // 2026-12-10 결정: 영상 · 녹음 90분, 영상 3GB(0021)
      { key: 'media_max_duration_sec', value: 5400 },
      // 웹 v16 악보마켓 맛보기: 구절별로 첫 쪽을 위에서 선명하게 두는 비율(0085, 시안 임시값)
      { key: 'note_preview_clear_ratio', value: { 4: 0.3, 6: 0.36, 8: 0.42 } },
      // 웹 v16 악보마켓 가격 범위 5,000~50,000원(0086, 시안 임시값)
      { key: 'note_price_range', value: { min: 5000, max: 50000 } },
      // 2026-12-10 결정(웹 v4): 악보 가격 단위(0027)
      { key: 'note_price_unit_krw', value: 1000 },
      { key: 'order_accept_hours', value: 72 },
      { key: 'order_auto_confirm_days', value: 7 },
      // 웹 v4 #27: 마감 미루기 한 번 · 24시간(0031)
      { key: 'order_deadline_extension', value: { maxCount: 1, hours: 24 } },
      { key: 'order_feedback_deadline_hours', value: 120 },
      // 2026-12-11 사용자 요청: 테스트 기간 결제 건너뛰기(0052) — 출시 전에 끈다
      // 2026-12-15 토스 심사 캡처를 위해 끔(0070)
      { key: 'payment_test_mode', value: false },
      // 2026-12-22 사용자 결정: 처리방침을 고치는 동안 정산 계좌 등록 닫기(0083)
      { key: 'payout_account_open', value: false },
      // 2026-12-27 시안: 정산 계좌 본인인증(PASS). 인증 업체 계약 전이라 끔(0103)
      { key: 'payout_identity_required', value: false },
      // 2026-12-10 회의 결정: 추천 보상 3%(0046). 이벤트 시작 · 끝은 미정이라 넣지 않는다
      // 2026-12-11 사용자 결정: 추천 이벤트는 지금부터, 끝은 나중에(0048)
      { key: 'referral_event_starts_at', value: '2026-12-11T00:00:00+09:00' },
      { key: 'referral_reward_pct', value: 3 },
      // 같은 곡 다시 신청 할인(0032)은 어드민 v8에서 없앰(0079)
      { key: 'rrn_retention_years', value: 5 },
      // 2026-12-21 자체 정산 기획서: 0075, 2026-12-22 사용자 결정으로 켬(0081)
      { key: 'self_settlement_enabled', value: true },
      { key: 'service_price_range', value: { min: 1000, max: 5000000 } },
      { key: 'settlement_bankbook_doc_required', value: false },
      { key: 'settlement_biz_doc_required', value: false },
      { key: 'settlement_payout_day', value: 10 },
      // 세무사 확인 · 처리방침 시행 뒤 켠다(0089)
      { key: 'tax_rrn_open', value: false },
      // 2026-12-16 토스 입점 조건 · 선생님 사업자등록증 필수(0072, PG 보류로 기본 끔)
      { key: 'teacher_business_required', value: false },
      // 2026-12-10 회의 결정: 출시 전 선생님 사전 등록 받는 중(0047)
      { key: 'teacher_preregistration_open', value: true },
      // 알림톡 · 문자 자동 발송: 업체 키를 넣고 처리방침에 적은 뒤 켠다(0105)
      { key: 'text_alerts_enabled', value: false },
      // 2026-12-22 사용자 결정: PG 연결 전까지 거래 닫기(0082)
      { key: 'trade_open', value: false },
      {
        key: 'upload_limits',
        value: {
          video: { maxBytes: 3221225472, mimeTypes: ['video/mp4', 'video/quicktime', 'video/webm'], extensions: ['mp4', 'mov', 'webm'] },
          // 2026-12-12 QA C-1: 이미지 · PDF · 녹음(0055, 임시 상한)
          image: { maxBytes: 20971520, mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'], extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'] },
          document: { maxBytes: 31457280, mimeTypes: ['application/pdf'], extensions: ['pdf'] },
          audio: {
            maxBytes: 1073741824,
            mimeTypes: ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/webm', 'audio/ogg'],
            extensions: ['mp3', 'm4a', 'aac', 'wav', 'webm', 'ogg'],
          },
        },
      },
      // 2026-12-11 사용자 요청: 올린 제출 영상 720p로 자동 압축(0051)
      { key: 'video_compress_max_short_px', value: 720 },
    ]);
    const fee = await db.query<any>('select product_type, rate_bp, fixed_krw::int as fixed from fee_policies order by product_type');
    expect(fee.rows).toEqual([
      { product_type: 'crit', rate_bp: 0, fixed: 10000 },
      { product_type: 'lesson', rate_bp: 1500, fixed: 0 },
      { product_type: 'note', rate_bp: 1500, fixed: 0 },
    ]);
  });

  it('firebase_uid is unique', async () => {
    await newUser('dup');
    await rejects('insert into users (firebase_uid) values ($1)', ['dup'], UNIQUE);
  });

  it('one user can hold both user and expert roles', async () => {
    const u = await newUser('both');
    await db.query(`insert into user_roles (user_id, role) values ($1, 'user'), ($1, 'expert')`, [u.id]);
    const { rows } = await db.query<{ role: string }>(
      'select role from user_roles where user_id = $1 order by role',
      [u.id],
    );
    expect(rows.map((r) => r.role)).toEqual(['expert', 'user']);
    await rejects(`insert into user_roles (user_id, role) values ($1, 'owner')`, [u.id], CHECK);
  });

  it('rejects an unknown order status', async () => {
    const { order } = await seedOrder();
    await rejects(`update orders set status = 'shipped' where id = $1`, [order.id], CHECK);
    await db.query(`update orders set status = 'paid' where id = $1`, [order.id]);
  });

  it('rejects an order where buyer is the expert', async () => {
    const { expert, svc } = await seedOrder();
    await rejects(
      `insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw)
       values ($1, $1, $2, '{}', 1)`,
      [expert.id, svc.id],
      CHECK,
    );
  });

  describe('comments target_type', () => {
    const sql = (cols: string, vals: string) =>
      `insert into comments (submission_id, author_id, ${cols}) values ($1, $2, ${vals})`;

    it('accepts time, position and general comments', async () => {
      const { sub, expert } = await seedOrder();
      const p = [sub.id, expert.id];
      await db.query(sql('target_type, at_ms, end_ms, body', `'time', 1500, 3000, '여기 음정'`), p);
      await db.query(sql('target_type, position_x, position_y, body', `'position', 0.2, 1, '손 모양'`), p);
      await db.query(sql('target_type, body', `'general', '전체적으로 좋아요'`), p);
    });

    it('rejects a time comment without at_ms', async () => {
      const { sub, expert } = await seedOrder();
      await rejects(sql('target_type, body', `'time', 'x'`), [sub.id, expert.id], CHECK);
    });

    it('rejects a time range that ends before it starts', async () => {
      const { sub, expert } = await seedOrder();
      await rejects(sql('target_type, at_ms, end_ms, body', `'time', 3000, 1000, 'x'`), [sub.id, expert.id], CHECK);
    });

    it('rejects a position outside 0..1', async () => {
      const { sub, expert } = await seedOrder();
      await rejects(
        sql('target_type, position_x, position_y, body', `'position', 1.2, 0.5, 'x'`),
        [sub.id, expert.id],
        CHECK,
      );
    });

    it('rejects a position comment missing y', async () => {
      const { sub, expert } = await seedOrder();
      await rejects(sql('target_type, position_x, body', `'position', 0.5, 'x'`), [sub.id, expert.id], CHECK);
    });

    it('rejects a general comment carrying a time', async () => {
      const { sub, expert } = await seedOrder();
      await rejects(sql('target_type, at_ms, body', `'general', 10, 'x'`), [sub.id, expert.id], CHECK);
    });

    it('rejects a comment with neither text nor voice', async () => {
      const { sub, expert } = await seedOrder();
      await rejects(sql('target_type, body', `'general', '   '`), [sub.id, expert.id], CHECK);
    });
  });

  it('rejects a duplicate payment webhook event', async () => {
    const ins = `insert into payment_events (provider, event_id, event_type, payload)
                 values ('toss', 'evt-1', 'PAYMENT', '{}')`;
    await db.query(ins);
    await rejects(ins, [], UNIQUE);
  });

  it('settlement net must equal gross minus fee', async () => {
    const { order, expert } = await seedOrder();
    const ins = `insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw) values ($1, $2, 30000, 3000, $3)`;
    await rejects(ins, [order.id, expert.id, 28000], CHECK);
    await db.query(ins, [order.id, expert.id, 27000]);
  });

  it('a deleted media file must record deleted_at', async () => {
    const { file } = await seedOrder();
    await rejects(`update media_files set status = 'deleted' where id = $1`, [file.id], CHECK);
    await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [file.id]);
  });

  it('audit_logs cannot be changed or deleted', async () => {
    await db.query(`insert into audit_logs (action) values ('test')`);
    await rejects(`update audit_logs set action = 'x'`, [], /append-only/);
    await rejects(`delete from audit_logs`, [], /append-only/);
  });

  it('updated_at trigger overwrites a client-set value', async () => {
    const u = await newUser('ts');
    await db.query(`update users set updated_at = now() - interval '1 day' where id = $1`, [u.id]);
    const r = await one<{ fresh: boolean }>(
      `select updated_at > now() - interval '1 minute' as fresh from users where id = $1`,
      [u.id],
    );
    expect(r.fresh).toBe(true);
  });
});
