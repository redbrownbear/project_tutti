import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, readBody } from '../../lib/http.js';
import { tradeForcedOpen } from '../../lib/trade.js';
import { faceBlurForcedOn } from '../../lib/faceBlur.js';

/**
 * 관리자 정책값(app_settings). 고칠 수 있는 값만 여기 적는다 — 미정 정책은 코드에 두지 않고 여기서 넣고 뺀다.
 * value가 null이면 값을 지운다(그 기능은 '정책 없음'으로 동작: 마감 없음 · 자동 확정 안 함 등).
 */
const pos = z.number().positive().max(100000);
const posInt = z.number().int().positive().max(100000);
const isoTime = z.iso.datetime({ offset: true });
const ratio = z.number().min(0.05).max(0.9);
export const POLICY_KEYS = {
  order_accept_hours: { label: '코멘트 수락 기한(시간, 접수부터 · 지나면 자동 취소 · 환불)', schema: pos },
  crit_included_minutes: { label: '코멘트 기본가에 포함된 영상 길이(분, 넘으면 선생님이 정한 1분당 금액 추가)', schema: posInt },
  order_feedback_deadline_hours: { label: '코멘트 완료 마감(시간, 수락부터)', schema: pos },
  expert_no_response_warn_count: { label: '선생님 무응답 경고(누적 횟수)', schema: posInt },
  expert_no_response_pause_count: { label: '선생님 무응답 휴면 · 새 신청 멈춤(누적 횟수)', schema: posInt },
  order_auto_confirm_days: { label: '코멘트 자동 확정 · 정산 확정(도착 후 일, 학생 보완 요청 중 멈춤)', schema: pos },
  order_followup_days: { label: '추가 질문 기한(코멘트 도착 후 일)', schema: posInt },
  comment_fix_request_days: { label: '코멘트 보완 요청 기간(도착 후 일)', schema: posInt },
  comment_fix_reply_days: { label: '코멘트 보완 요청 선생님 답 기한(일)', schema: pos },
  material_fix_reply_days: { label: '자료 보완 요청 응답 기한(일, 지나면 코멘트 없이 정산 확정)', schema: posInt },
  comment_fix_request_max: { label: '코멘트 보완 요청 횟수(주문당)', schema: posInt },
  order_deadline_extension: {
    label: '마감 미루기(주문당 횟수 · 한 번에 몇 시간)',
    schema: z.object({ maxCount: posInt, hours: pos }).strict(),
  },
  feedback_rating: {
    label: '평점 범위 · 단위',
    schema: z.object({ max: z.number().positive().max(100), step: z.number().positive().max(10) }).strict(),
  },
  feedback_headline_max_chars: { label: '한줄평 최대 글자 수', schema: posInt },
  lesson_response_hours: { label: '레슨 답변 기한(시간)', schema: pos },
  lesson_pay_first: { label: '레슨 먼저 결제 → 선생님 확정(끄면 선생님 확정 뒤 결제)', schema: z.boolean() },
  lesson_accept_hours: { label: '먼저 결제한 레슨 선생님 수락 기한(시간, 지나면 자동 환불)', schema: pos },
  lesson_unpaid_hold_minutes: { label: '레슨 결제 대기 칸 잡아 두기(분, 지나도록 결제 안 하면 예약 취소)', schema: posInt },
  market_hot_count: { label: '악보마켓 HOT 배지 순위(탭마다 많이 팔린 순 상위 몇 개, 악보가 적은 탭은 절반까지)', schema: posInt },
  market_new_days: { label: '악보마켓 NEW 표시(판매 시작 며칠 안)', schema: posInt },
  lesson_free_cancel_hours: { label: '레슨 무료 취소(시작 몇 시간 전까지)', schema: pos },
  lesson_price_unit_krw: { label: '레슨 가격 단위(원, 대면 · 온라인)', schema: posInt },
  lesson_room_open_before_min: { label: '화상 레슨 입장(시작 몇 분 전부터)', schema: posInt },
  crit_upload_before_pay: { label: '코멘트 영상 먼저 올리고 결제(끄면 영상 없이 바로 결제 → 결제 뒤에 영상, 길이 추가 금액 없음)', schema: z.boolean() },
  // 2026-12-22 사용자 결정: PG 연결 전까지 회원만 모은다(0082). 끄면 새 주문 · 악보 구매 · 결제를 막는다
  trade_open: { label: '거래 열기(주문 · 악보 구매 · 결제 — PG 연결 뒤 켜기)', schema: z.boolean() },
  payment_test_mode: { label: '테스트 결제(결제창 없이 결제 완료 — 출시 전에 끄기)', schema: z.boolean() },
  lesson_room_test_mode: { label: '화상 레슨 테스트 모드(신청 즉시 결제 없이 입장)', schema: z.boolean() },
  lesson_recording_enabled: { label: '화상 레슨 녹화 · 녹음 버튼(브라우저에서 내 기기에 저장)', schema: z.boolean() },
  lesson_room_close_after_min: { label: '화상 레슨 방 열어 두는 시간(예정 끝나고 몇 분까지 · 없으면 120분 · 끝에 내보내지 않음)', schema: posInt },
  lesson_change_min_days_before: { label: '선생님 레슨 시간 변경 요청(확정 레슨, 며칠 전까지)', schema: posInt },
  lesson_change_response_hours: { label: '레슨 시간 변경 답 기한(시간, 하루 옮기기는 지나면 취소 · 전액 환불)', schema: pos },
  note_price_range: {
    label: '코멘트 노트 가격 범위(원)',
    schema: z
      .object({ min: z.number().int().min(1), max: z.number().int().min(1) })
      .strict()
      .refine((v) => v.min <= v.max),
  },
  service_price_range: {
    label: '코멘트 · 레슨 상품 가격 범위(원, 노트 범위가 없으면 노트에도)',
    schema: z
      .object({ min: z.number().int().min(1), max: z.number().int().min(1) })
      .strict()
      .refine((v) => v.min <= v.max),
  },
  note_preview_clear_ratio: {
    label: '악보 맛보기: 구절(4 · 6 · 8마디)별로 첫 쪽을 위에서 선명하게 두는 비율(0~1, 나머지는 모자이크)',
    schema: z.object({ '4': ratio, '6': ratio, '8': ratio }).strict(),
  },
  crit_price_unit_krw: { label: '코멘트 가격 단위(원, 기본가 · 1분당 금액)', schema: posInt },
  note_price_unit_krw: { label: '선생님 악보(노트 · 편곡 · 작곡) 가격 단위(원)', schema: posInt },
  settlement_payout_day: { label: '정산 지급일(다음 달 N일)', schema: z.number().int().min(1).max(28) },
  // 2026-12-27 회의: 정산 주기는 주 1회 쪽으로 기울었으나 미정 → 정책값으로 둔다. 세 값이 모두 있어야 주 정산이 켜지고, 아니면 달 정산 그대로
  settlement_weekly: { label: '주 1회 정산(끄면 한 달에 한 번)', schema: z.boolean() },
  settlement_week_start: { label: '주 정산: 한 주가 시작하는 요일(1 월 ~ 7 일)', schema: z.number().int().min(1).max(7) },
  settlement_week_payday: { label: '주 정산: 다음 주에 지급하는 요일(1 월 ~ 7 일)', schema: z.number().int().min(1).max(7) },
  // 추천 보상(2026-12-10 회의): 비율은 플랫폼 수수료(최대 15%) 안에서. 이벤트 시작 · 끝이 모두 있어야 켜진다
  referral_reward_pct: { label: '추천 보상(추천한 선생님 결제 금액의 %, 수수료 안에서)', schema: z.number().positive().max(15) },
  referral_event_starts_at: { label: '추천 이벤트 시작(이 시각 이후 결제부터)', schema: isoTime },
  referral_event_ends_at: { label: '추천 이벤트 끝(이 시각 전 결제까지, 모두에게 같이 끝남 · 비우면 계속)', schema: isoTime },
  // 선생님 사전 등록(2026-12-10 회의): 출시 전엔 켬, 출시할 때 끈다. 켜져 있을 때 낸 심사 신청은 '사전 등록'으로 표시
  teacher_preregistration_open: { label: '선생님 사전 등록 받는 중(출시 전, 심사 신청 때 사전 등록 표시)', schema: z.boolean() },
  // 2026-12-16 토스페이먼츠 입점 심사: 사업자등록증 있는 선생님만 입점. 켜면 사업자 정보 없이는 심사 신청 · 승인이 막힌다(웹 · 앱 가입 화면을 만든 뒤 켠다)
  teacher_business_required: { label: '선생님 사업자등록증 필수(심사 신청 · 승인 때 확인)', schema: z.boolean() },
  // 웹 시안 v17 「내 정보 수정」: 켜면 승인된 선생님이 고친 학력 · 경력은 운영팀이 확인한 뒤 학생 화면에 보인다
  career_edit_review: { label: '고친 학력 · 경력은 확인한 뒤 공개', schema: z.boolean() },
  // 2026-12-21 자체 정산 기획서: 켜면 정산 계좌 · 지급이 회사 직접 이체(검토 · 승인 · 원천징수)로 바뀐다. 2026-12-22 사용자 결정으로 DEV · LIVE 모두 켬(0081)
  // 2026-12-22 사용자 결정: 처리방침 · 약관을 고치는 동안 닫음(0083). 새 처리방침 시행일 뒤에 켠다
  payout_account_open: { label: '정산 계좌 등록 받기(계좌 · 세무 정보 — 새 처리방침 시행 뒤 켜기)', schema: z.boolean() },
  self_settlement_enabled: { label: '자체 정산 사용(회사 계좌 직접 이체 · 원천징수)', schema: z.boolean() },
  // 2026-12-22 사용자 요청: 승인하면 송금 업체 API로 바로 이체한다. 업체 연결 전에는 켜도 동작하지 않는다
  bank_auto_transfer_enabled: { label: '자동 송금(지급 승인하면 회사 계좌에서 바로 이체 — 송금 업체 연결 뒤 켜기)', schema: z.boolean() },
  // 주민등록번호는 동의만으로 받을 수 없고 법적 근거(원천징수 · 지급명세서)가 있어야 한다. 세무사 확인 · 처리방침 시행 뒤 켠다
  tax_rrn_open: { label: '주민등록번호 받기(사업자 없는 선생님 — 켜면 등록해야 지급돼요. 세무사 확인 · 처리방침 시행 뒤 켜기)', schema: z.boolean() },
  business_teacher_withholding: { label: '사업자 선생님도 원천징수(정하지 않으면 사업자 선생님 지급은 만들지 않아요 — 세무사 확인)', schema: z.boolean() },
  // 2026-12-27 사용자 요청: 정산 서류를 올릴 수 있게만 해 두고, 꼭 받아야 지급할지는 정하지 않았다(기본 끔)
  payout_identity_required: { label: '정산 계좌 등록 · 변경 전에 본인인증(PASS) — 인증 업체 연결 뒤 켜기', schema: z.boolean() },
  // 2026-12-29 사용자: 솔라피로 알림톡 · 문자 자동 발송. LIVE는 처리방침(수탁자)에 업체를 적은 뒤 켠다
  text_alerts_enabled: { label: '알림톡 · 문자 자동 발송(솔라피 키를 넣은 뒤 켜기)', schema: z.boolean() },
  text_test_numbers: {
    label: '알림톡 · 문자 시험 번호(개발 환경은 여기 적은 번호로만 보내요, 쉼표로 구분)',
    schema: z.string().trim().max(300).regex(/^01[0-9-]{8,11}([,\s]+01[0-9-]{8,11})*$/),
  },
  customer_info_required: { label: '고객정보(생년월일 · 연락처)가 있어야 코멘트 신청 · 악보 구매', schema: z.boolean() },
  customer_info_from: { label: '고객정보를 받기 시작하는 때(처리방침 시행일)', schema: isoTime },
  settlement_biz_doc_required: { label: '사업자 선생님은 사업자등록증을 확인한 뒤에만 지급', schema: z.boolean() },
  settlement_bankbook_doc_required: { label: '통장 사본을 확인한 뒤에만 지급(개인 · 사업자 모두)', schema: z.boolean() },
  tax_business_code: { label: '간이지급명세서 업종코드(6자리 숫자, 세무사 확인)', schema: z.number().int().min(100000).max(999999) },
  rrn_retention_years: { label: '주민등록번호 보관(년, 그만둔 선생님의 마지막 지급분 신고 뒤부터)', schema: posInt },
  file_retention_days: { label: '제출 파일 보관(일)', schema: posInt },
  video_compress_max_short_px: { label: '올린 제출 영상 자동 압축(짧은 변 최대 화소, 720 = 720p · 비우면 압축 안 함)', schema: posInt },
  // 2026-12-22 사용자 결정(웹 v16): 끔 — 학생이 직접 가린 영상을 올린다(0088). 켜면 코멘트 신청에 「얼굴 모자이크」 체크가 나오고 서버가 가린다(12.27 시안).
  // 2026-12-27 사용자: DEV에서만 다시 켠다(환경 값 FACE_BLUR_AUTO=1). LIVE는 처리기(media-worker)를 올린 뒤 이 정책으로 켠다
  face_blur_auto_enabled: { label: '얼굴 자동 모자이크(켬: 올릴 때 맡기면 서버가 자동으로 가림 · 끔: 자동 가리기 요청을 막음 — 학생이 직접 가린 영상을 올림)', schema: z.boolean() },
  media_download_limit: { label: '원본 영상 내려받기 횟수(파일 · 사람마다, 재생은 세지 않음)', schema: posInt },
  media_max_duration_sec: { label: '영상 · 녹음 최대 길이(초)', schema: posInt },
  voice_feedback_retention_days: { label: '음성 피드백 보관(일)', schema: posInt },
  feedback_page_retention_days: { label: '필기 피드백 이미지 보관(일)', schema: posInt },
  curation_loved_min_reviews: { label: "홈 '후기가 많은 선생님' 줄 최소 후기 수", schema: posInt },
  curation_new_expert: {
    label: "홈 '새로 합류한 선생님' 기준(승인 후 일 · 누적 코멘트 미만)",
    schema: z.object({ maxDays: posInt, maxComments: posInt }).strict(),
  },
} as const;
type PolicyKey = keyof typeof POLICY_KEYS;

const putBody = z.object({ value: z.unknown(), reason: z.string('변경 사유를 적어 주세요.').trim().min(1, '변경 사유를 적어 주세요.').max(500) }).strict();

export function registerAdminSettingRoutes(app: App, deps: AppDeps) {
  app.get('/admin/settings', async (c) => {
    const rows = (
      await deps.db.query<{ key: string; value: unknown; updated_at: string }>(
        'select key, value, updated_at::text from app_settings where key = any($1)',
        [Object.keys(POLICY_KEYS)],
      )
    ).rows;
    return c.json({
      settings: Object.entries(POLICY_KEYS).map(([key, def]) => {
        const row = rows.find((r) => r.key === key);
        // 이 환경이 환경 값으로 늘 켜 두는 정책(거래 TRADE_OPEN=1 · 얼굴 자동 모자이크 FACE_BLUR_AUTO=1, DEV)은 정책값을 바꿔도 그대로라는 것을 이름 옆에 알린다
        const forced = (key === 'trade_open' && tradeForcedOpen() && 'TRADE_OPEN=1') || (key === 'face_blur_auto_enabled' && faceBlurForcedOn() && 'FACE_BLUR_AUTO=1');
        const label = forced ? `${def.label} · 이 환경은 늘 켜져 있어요(${forced})` : def.label;
        return { key, label, value: row?.value ?? null, updatedAt: row?.updated_at ?? null };
      }),
    });
  });

  app.put('/admin/settings/:key', async (c) => {
    const key = c.req.param('key');
    if (!(key in POLICY_KEYS)) return fail(c, 404, 'not_found', '바꿀 수 없는 설정이에요.');
    const { value, reason } = await readBody(c, putBody);
    const adminId = c.get('user').id;
    let stored: unknown = null;
    if (value !== null && value !== undefined) {
      const parsed = POLICY_KEYS[key as PolicyKey].schema.safeParse(value);
      if (!parsed.success) throw new BadRequest('값이 올바르지 않아요.');
      stored = parsed.data;
    }
    await deps.db.transaction(async (tx) => {
      const before = (await tx.query<{ value: unknown }>('select value from app_settings where key = $1', [key])).rows[0];
      // 값이 그대로면 아무것도 바꾸지 않고 기록도 남기지 않는다
      if (JSON.stringify(before?.value ?? null) === JSON.stringify(stored)) return;
      if (stored === null) await tx.query('delete from app_settings where key = $1', [key]);
      else
        await tx.query(
          `insert into app_settings (key, value, updated_by) values ($1, $2, $3)
           on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
          [key, JSON.stringify(stored), adminId],
        );
      await audit(tx, { actorId: adminId, action: 'setting.update', targetType: 'app_setting', targetId: key, detail: { before: before?.value ?? null, after: stored, reason } });
    });
    return c.json({ key, value: stored });
  });
}
