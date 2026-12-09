import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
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

export async function lessonRoomWindow(db: SqlExecutor, startsAt: string, durationMin: number): Promise<RoomWindow> {
  const before = await getSetting<number>(db, 'lesson_room_open_before_min');
  const after = await getSetting<number>(db, 'lesson_room_close_after_min');
  const testMode = (await getSetting<boolean>(db, 'lesson_room_test_mode')) === true;
  const start = Date.parse(startsAt);
  return {
    testMode,
    opensAt: typeof before === 'number' ? new Date(start - before * 60_000).toISOString() : null,
    closesAt: typeof after === 'number' ? new Date(start + (durationMin + after) * 60_000).toISOString() : null,
  };
}

export type RoomJoin = { url: string; token: string; room: string; identity: string; window: RoomWindow };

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
      buyer_name: string | null;
      expert_name: string | null;
    }>(
      `select o.buyer_id, o.expert_id, o.status, b.mode, b.starts_at::text, b.duration_min,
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
  // 토큰은 입장 시간이 끝날 때까지(없으면 레슨 길이 + 1시간), 최소 10분
  const end = window.closesAt && !window.testMode ? Date.parse(window.closesAt) : Date.parse(r.starts_at) + (r.duration_min + 60) * 60_000;
  const ttlSec = Math.max(600, Math.ceil((end - now) / 1000));
  return {
    url: cfg.url,
    token: createLiveKitToken(cfg, { room, identity: userId, name, ttlSec }, now),
    room,
    identity: userId,
    window,
  };
}
