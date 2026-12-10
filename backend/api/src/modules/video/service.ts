import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting, getSettings } from '../../lib/settings.js';
import { createLiveKitToken } from './livekit.js';
import type { LiveKitConfig } from './livekit.js';

/**
 * 화상 레슨 방이 열려 있는 시간. 정책값이 없으면 그 쪽 제한이 없다(null).
 * testMode(정책값 lesson_room_test_mode)면 신청한 순간부터(확정 · 결제 전에도) 시간과 상관없이 들어갈 수 있다.
 */
export type RoomWindow = { opensAt: string | null; closesAt: string | null; testMode: boolean };

/** 입장할 수 있는 주문 상태. 테스트 모드는 확정 · 결제 전 예약도 연다 */
const ROOM_STATUSES = ['scheduled'];
const TEST_ROOM_STATUSES = ['awaiting_confirmation', 'pending_payment', 'scheduled'];

/** 방 시간 계산에 쓰는 정책값 키. 다른 정책값과 한 번에 읽을 때 같이 넘긴다 */
export const ROOM_WINDOW_KEYS = ['lesson_room_open_before_min', 'lesson_room_close_after_min', 'lesson_room_test_mode'] as const;

export async function lessonRoomWindow(db: SqlExecutor, startsAt: string, durationMin: number): Promise<RoomWindow> {
  return roomWindowFrom(await getSettings(db, ROOM_WINDOW_KEYS), startsAt, durationMin);
}

/** 이미 읽은 정책값(ROOM_WINDOW_KEYS)으로 방 시간을 계산한다 */
export function roomWindowFrom(
  s: Record<(typeof ROOM_WINDOW_KEYS)[number], unknown>,
  startsAt: string,
  durationMin: number,
): RoomWindow {
  const before = s.lesson_room_open_before_min;
  const after = s.lesson_room_close_after_min;
  const testMode = s.lesson_room_test_mode === true;
  const start = Date.parse(startsAt);
  return {
    testMode,
    opensAt: typeof before === 'number' ? new Date(start - before * 60_000).toISOString() : null,
    closesAt: typeof after === 'number' ? new Date(start + (durationMin + after) * 60_000).toISOString() : null,
  };
}

/**
 * 방 안의 시간제한. lessonEndsAt = 레슨이 끝나는 시각(남은 시간 안내 기준),
 * closesAt = 방이 닫히는 시각(입장 마감 정책값이 있으면 그만큼 더, 없으면 레슨 끝). 이 시각에 화면이 방을 나간다.
 */
export type RoomLimit = { lessonEndsAt: string; closesAt: string };

/** recording: 브라우저 녹화 · 녹음 버튼을 보여 줄지(정책값 lesson_recording_enabled, 값이 없으면 켬) */
export type RoomJoin = { url: string; token: string; room: string; identity: string; window: RoomWindow; limit: RoomLimit; recording: boolean };

/**
 * 화상 레슨 입장 토큰. 그 주문의 수강생과 선생님만, 온라인 레슨이 결제 완료(scheduled)이고 입장 시간 안일 때만.
 * 방 이름은 주문마다 하나, 참가자 이름은 사용자 id라서 이 두 사람 말고는 들어올 수 없다.
 */
export async function joinLessonRoom(db: SqlExecutor, cfg: LiveKitConfig | undefined, userId: string, orderId: string): Promise<RoomJoin> {
  const r = (
    await db.query<{
      buyer_id: string;
      expert_id: string;
      status: string;
      mode: string;
      starts_at: string;
      duration_min: number;
      room_started_at: string | null;
      buyer_name: string | null;
      expert_name: string | null;
    }>(
      `select o.buyer_id, o.expert_id, o.status, b.mode, b.starts_at::text, b.duration_min, b.room_started_at::text,
              bu.display_name as buyer_name, eu.display_name as expert_name
         from orders o
         join lesson_bookings b on b.order_id = o.id
         join users bu on bu.id = o.buyer_id
         join users eu on eu.id = o.expert_id
        where o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!r || (r.buyer_id !== userId && r.expert_id !== userId)) throw new ApiError(404, 'not_found', '레슨 예약이 없어요.');
  const window = await lessonRoomWindow(db, r.starts_at, r.duration_min);
  if (r.mode !== 'online' && !window.testMode) throw new ApiError(409, 'lesson.not_online', '화상 레슨이 아니에요.');
  const now = Date.now();
  if (!(window.testMode ? TEST_ROOM_STATUSES : ROOM_STATUSES).includes(r.status)) {
    throw new ApiError(409, 'lesson.room_closed', '결제가 끝난 예약 레슨만 입장할 수 있어요.');
  }
  if (!window.testMode && window.opensAt && now < Date.parse(window.opensAt)) {
    throw new ApiError(409, 'lesson.room_not_open', '아직 입장 시간이 아니에요.');
  }
  if (!window.testMode && window.closesAt && now > Date.parse(window.closesAt)) {
    throw new ApiError(409, 'lesson.room_closed', '입장 시간이 지났어요.');
  }
  if (!cfg) throw new ApiError(503, 'video.unavailable', '화상 레슨을 준비하고 있어요.');
  const isExpert = r.expert_id === userId;
  const name = (isExpert ? r.expert_name : r.buyer_name) ?? (isExpert ? '선생님' : '수강생');
  const room = `lesson-${orderId}`;
  const limit = await roomLimit(db, orderId, r, window, now);
  if (now > Date.parse(limit.closesAt)) throw new ApiError(409, 'lesson.room_closed', '레슨 시간이 끝났어요.');
  // 토큰은 방이 닫힐 때까지, 최소 10분(막 닫히기 직전 입장도 연결은 되게)
  const ttlSec = Math.max(600, Math.ceil((Date.parse(limit.closesAt) - now) / 1000));
  return {
    limit,
    url: cfg.url,
    token: createLiveKitToken(cfg, { room, identity: userId, name, ttlSec }, now),
    room,
    identity: userId,
    window,
    recording: (await getSetting<boolean>(db, 'lesson_recording_enabled')) !== false,
  };
}

/**
 * 시간제한 계산. 정식: 예약 시각 + 레슨 길이에 끝나고, 입장 마감 정책값(lesson_room_close_after_min)이 있으면 그만큼 뒤에 닫힌다.
 * 테스트 모드: 처음 들어간 시각부터 레슨 길이만큼(방이 닫힌 뒤 다시 들어가면 다시 센다).
 */
async function roomLimit(
  db: SqlExecutor,
  orderId: string,
  r: { starts_at: string; duration_min: number; room_started_at: string | null },
  window: RoomWindow,
  now: number,
): Promise<RoomLimit> {
  const after = await getSetting<number>(db, 'lesson_room_close_after_min');
  const grace = (typeof after === 'number' ? after : 0) * 60_000;
  const len = r.duration_min * 60_000;
  let start = Date.parse(r.starts_at);
  if (window.testMode) {
    const prev = r.room_started_at ? Date.parse(r.room_started_at) : null;
    if (prev !== null && now <= prev + len + grace) start = prev;
    else {
      start = now;
      await db.query(`update lesson_bookings set room_started_at = $2 where order_id = $1`, [orderId, new Date(now).toISOString()]);
    }
  }
  return { lessonEndsAt: new Date(start + len).toISOString(), closesAt: new Date(start + len + grace).toISOString() };
}
