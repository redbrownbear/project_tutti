import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { PUBLIC_WHERE } from '../experts/service.js';
import { getSetting } from '../../lib/settings.js';

export type MediaType = 'audio' | 'video' | 'image' | 'document' | 'other';
export type ServiceStatus = 'active' | 'paused' | 'deleted';
/** 상품 유형: 크리틱 · 1:1 레슨 · 코멘트 노트 */
export type ServiceKind = 'crit' | 'lesson' | 'note';

/** 1:1 레슨 설정. 대면 · 온라인 중 하나 이상, 방식마다 가격(대면은 장소도) */
export type LessonOptions = {
  offline?: { priceKrw: number; location: string } | undefined;
  online?: { priceKrw: number } | undefined;
  durationMin: number;
  /** 가능 요일(0=일 ~ 6=토) · 시간대 안내 — 예약 요청 때 참고용, 확정은 선생님이 한다 */
  weekdays: number[];
  timeNote?: string | undefined;
};

export type ExpertService = {
  id: string;
  expertId: string;
  category: { id: string; slug: string; name: string };
  kind: ServiceKind;
  title: string;
  description: string | null;
  mediaType: MediaType;
  priceKrw: number;
  /** 코멘트 길이 가격: 기본 길이를 넘은 1분당 추가 금액(없으면 곡당 단일가) */
  perMinuteKrw: number | null;
  lessonOptions: LessonOptions | null;
  status: ServiceStatus;
};

type ServiceRow = {
  id: string;
  expert_id: string;
  category_id: string;
  category_slug: string;
  category_name: string;
  kind: ServiceKind;
  title: string;
  description: string | null;
  media_type: MediaType;
  price_krw: string | number;
  per_minute_krw: number | null;
  lesson_options: LessonOptions | null;
  status: ServiceStatus;
};

const SELECT = `
  select s.id, s.expert_id, s.category_id, c.slug as category_slug, c.name as category_name,
         s.kind, s.title, s.description, s.media_type, s.price_krw, s.per_minute_krw, s.lesson_options, s.status
    from expert_services s join categories c on c.id = s.category_id`;

function toService(r: ServiceRow): ExpertService {
  return {
    id: r.id,
    expertId: r.expert_id,
    category: { id: r.category_id, slug: r.category_slug, name: r.category_name },
    kind: r.kind,
    title: r.title,
    description: r.description,
    mediaType: r.media_type,
    // bigint는 문자열로 오기도 한다. 가격 상한이 안전한 정수 범위 안이라 숫자로 바꿔도 된다
    priceKrw: Number(r.price_krw),
    perMinuteKrw: r.per_minute_krw,
    lessonOptions: r.lesson_options,
    status: r.status,
  };
}

/** 승인된 전문가의 판매 중인 서비스. 전문가가 공개 상태가 아니면 빈 목록이 아니라 null. */
export async function listPublicServices(db: SqlExecutor, expertId: string): Promise<ExpertService[] | null> {
  const visible = await db.query(
    `select 1 from expert_profiles p join users u on u.id = p.user_id
      where p.user_id = $1 and ${PUBLIC_WHERE}`,
    [expertId],
  );
  if (visible.rows.length === 0) return null;
  const { rows } = await db.query<ServiceRow>(
    `${SELECT} where s.expert_id = $1 and s.status = 'active' order by s.created_at`,
    [expertId],
  );
  return rows.map(toService);
}

/** 내 서비스 전부(지운 것 제외). */
export async function listOwnServices(db: SqlExecutor, expertId: string): Promise<ExpertService[]> {
  const { rows } = await db.query<ServiceRow>(
    `${SELECT} where s.expert_id = $1 and s.status <> 'deleted' order by s.created_at`,
    [expertId],
  );
  return rows.map(toService);
}

async function getService(db: SqlExecutor, id: string): Promise<ExpertService> {
  const row = (await db.query<ServiceRow>(`${SELECT} where s.id = $1`, [id])).rows[0];
  if (!row) throw new ApiError(404, 'not_found', '서비스가 없어요.');
  return toService(row);
}

/** 1분당 추가 금액은 영상 · 녹음 코멘트에만 */
function assertPerMinute(kind: ServiceKind, mediaType: MediaType, perMinuteKrw: number | null | undefined) {
  if (perMinuteKrw == null) return;
  if (kind !== 'crit' || (mediaType !== 'video' && mediaType !== 'audio')) {
    throw new ApiError(400, 'validation', '1분당 추가 금액은 영상 · 녹음 코멘트에만 정할 수 있어요.');
  }
}

/** 레슨 가격 단위(정책값 lesson_price_unit_krw, 시안 1천 원). 대면 · 온라인 공통. 정책이 없으면 검사하지 않는다 */
async function checkLessonPrices(db: SqlExecutor, o: LessonOptions) {
  if (!o.offline && !o.online) throw new ApiError(400, 'validation', '대면 · 온라인 중 하나는 열어야 해요.');
  await assertServicePrices(db, 'lesson', [o.offline?.priceKrw, o.online?.priceKrw]);
  await assertLessonPriceUnit(db, o);
}

/**
 * 상품 가격 범위(정책값 service_price_range {min,max}, 0055 임시 1천~500만 원)와 코멘트 가격 단위(crit_price_unit_krw).
 * 정책이 없어도 0원 이하는 받지 않는다(QA H-2: 0원 상품이 공개되던 것).
 */
export async function assertServicePrices(db: SqlExecutor, kind: ServiceKind, prices: Array<number | null | undefined>, label = '가격') {
  const range = await getSetting<{ min: number; max: number }>(db, 'service_price_range');
  const unit = kind === 'crit' ? await getSetting<number>(db, 'crit_price_unit_krw') : null;
  for (const p of prices) {
    if (p === undefined || p === null) continue;
    if (p <= 0) throw new ApiError(400, 'service.price_range', `${label}은 0원보다 커야 해요.`);
    if (range && (p < range.min || p > range.max)) {
      throw new ApiError(400, 'service.price_range', `${label}은 ${range.min.toLocaleString('ko-KR')}원~${range.max.toLocaleString('ko-KR')}원 사이로 적어 주세요.`);
    }
    if (typeof unit === 'number' && unit > 0 && p % unit !== 0) {
      throw new ApiError(400, 'service.price_unit', `${label}은 ${unit.toLocaleString('ko-KR')}원 단위로 적어 주세요.`);
    }
  }
}
const lessonBasePrice = (o: LessonOptions) => Math.min(...[o.offline?.priceKrw, o.online?.priceKrw].filter((x): x is number => x !== undefined));

/**
 * 서비스를 등록한다. 승인된 전문가만, 내가 등록한 전문 분야에만, 그 분야가 받는 파일 종류로만.
 * 가격은 서버가 저장한 값이 주문 금액의 기준이 된다.
 */
export async function createService(
  db: Db,
  expertId: string,
  input: {
    categoryId: string;
    kind?: ServiceKind | undefined;
    title: string;
    description?: string | undefined;
    mediaType: MediaType;
    priceKrw: number;
    perMinuteKrw?: number | null | undefined;
    lessonOptions?: LessonOptions | undefined;
  },
): Promise<ExpertService> {
  const kind = input.kind ?? 'crit';
  assertPerMinute(kind, input.mediaType, input.perMinuteKrw);
  if (kind === 'note') throw new ApiError(400, 'validation', '코멘트 노트는 노트 등록(/notes)으로 올려 주세요.');
  if ((kind === 'lesson') !== (input.lessonOptions !== undefined)) {
    throw new ApiError(400, 'validation', '레슨 설정(lessonOptions)은 1:1 레슨 상품에만, 레슨에는 꼭 필요해요.');
  }
  if (input.lessonOptions) await checkLessonPrices(db, input.lessonOptions);
  else {
    await assertServicePrices(db, kind, [input.priceKrw]);
    await assertServicePrices(db, kind, [input.perMinuteKrw], '1분당 금액');
  }
  const id = await db.transaction(async (tx) => {
    const profile = (
      await tx.query<{ status: string }>('select status from expert_profiles where user_id = $1', [expertId])
    ).rows[0];
    if (profile?.status !== 'approved') {
      throw new ApiError(403, 'expert.not_approved', '승인된 전문가만 서비스를 등록할 수 있어요.');
    }
    const category = (
      await tx.query<{ media_types: string[] }>(
        `select c.media_types from expert_categories ec join categories c on c.id = ec.category_id
          where ec.expert_id = $1 and c.id = $2 and c.is_active and c.is_open`,
        [expertId, input.categoryId],
      )
    ).rows[0];
    if (!category) throw new ApiError(400, 'validation', '내 전문 분야에만 서비스를 등록할 수 있어요.');
    // 받는 자료 종류는 코멘트에만 의미가 있다(레슨은 웹이 'other'로 보낸다)
    if (kind === 'crit' && !category.media_types.includes(input.mediaType)) {
      throw new ApiError(400, 'validation', '이 분야에서 받지 않는 파일 종류예요.');
    }
    const row = (
      await tx.query<{ id: string }>(
        `insert into expert_services (expert_id, category_id, kind, title, description, media_type, price_krw, lesson_options, per_minute_krw)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [
          expertId,
          input.categoryId,
          kind,
          input.title,
          input.description ?? null,
          input.mediaType,
          input.priceKrw,
          input.lessonOptions ? JSON.stringify(input.lessonOptions) : null,
          input.perMinuteKrw ?? null,
        ],
      )
    ).rows[0]!;
    return row.id;
  });
  return getService(db, id);
}

/**
 * 내 서비스를 고친다. 남의 서비스는 있는지도 알려 주지 않게 404.
 * 분야 · 파일 종류는 바꾸지 않는다 — 바꾸려면 새 서비스로 등록한다. 지운 서비스는 되살리지 않는다.
 * 가격을 바꿔도 이미 만든 주문은 주문 당시 사본(service_snapshot)을 따른다.
 */
export async function updateService(
  db: Db,
  expertId: string,
  serviceId: string,
  input: {
    title?: string | undefined;
    description?: string | undefined;
    priceKrw?: number | undefined;
    perMinuteKrw?: number | null | undefined;
    status?: ServiceStatus | undefined;
    lessonOptions?: LessonOptions | undefined;
  },
): Promise<ExpertService> {
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ expert_id: string; status: ServiceStatus; kind: ServiceKind; media_type: MediaType; in_category: boolean }>(
        `select expert_id, status, kind, media_type,
                exists (select 1 from expert_categories ec where ec.expert_id = s.expert_id and ec.category_id = s.category_id) as in_category
           from expert_services s where id = $1 for update`,
        [serviceId],
      )
    ).rows[0];
    if (!cur || cur.expert_id !== expertId || cur.status === 'deleted') {
      throw new ApiError(404, 'not_found', '서비스가 없어요.');
    }
    if (input.status === 'active' && cur.status !== 'active' && !cur.in_category) {
      throw new ApiError(409, 'service.category_removed', '내 분야에서 뺀 분야의 상품이에요. 분야를 다시 더한 뒤 판매할 수 있어요.');
    }
    if (input.perMinuteKrw !== undefined) {
      assertPerMinute(cur.kind, cur.media_type, input.perMinuteKrw);
      await assertServicePrices(tx, cur.kind, [input.perMinuteKrw], '1분당 금액');
      await tx.query('update expert_services set per_minute_krw = $2 where id = $1', [serviceId, input.perMinuteKrw]);
    }
    if (input.priceKrw !== undefined && cur.kind !== 'lesson') await assertServicePrices(tx, cur.kind, [input.priceKrw]);
    if (input.lessonOptions) {
      if (cur.kind !== 'lesson') throw new ApiError(400, 'validation', '레슨 설정은 1:1 레슨 상품에만 있어요.');
      await checkLessonPrices(tx, input.lessonOptions);
      // 대표 가격은 열린 방식 중 낮은 값(목록 · 정렬용). 예약 금액은 고른 방식의 가격
      await tx.query('update expert_services set lesson_options = $2, price_krw = $3 where id = $1', [
        serviceId,
        JSON.stringify(input.lessonOptions),
        lessonBasePrice(input.lessonOptions),
      ]);
    }
    await tx.query(
      `update expert_services
          set title       = coalesce($2, title),
              description = case when $3 then $4 else description end,
              price_krw   = coalesce($5, price_krw),
              status      = coalesce($6, status)
        where id = $1`,
      [
        serviceId,
        input.title ?? null,
        input.description !== undefined,
        input.description ?? null,
        input.priceKrw ?? null,
        input.status ?? null,
      ],
    );
  });
  return getService(db, serviceId);
}

/** 레슨 가격 단위(정책값 lesson_price_unit_krw, 시안 1천 원). 값이 없으면 확인하지 않는다. */
export async function assertLessonPriceUnit(db: SqlExecutor, opt: Pick<LessonOptions, 'offline' | 'online'>): Promise<void> {
  const unit = await getSetting<number>(db, 'lesson_price_unit_krw');
  if (typeof unit !== 'number' || unit <= 0) return;
  for (const p of [opt.offline?.priceKrw, opt.online?.priceKrw]) {
    if (p !== undefined && p % unit !== 0) {
      throw new ApiError(400, 'lesson.price_unit', `레슨 가격은 ${unit.toLocaleString('ko-KR')}원 단위로 적어 주세요.`);
    }
  }
}
