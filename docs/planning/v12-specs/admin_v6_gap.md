# admin_v6 ↔ 현재 코드 갭 분석 (앱 v12 반영분)

- 작성: 2026-12-10 · 소스: 공유 artifact「레슨링크 프로젝트」 `mock/admin_v6.html`(맨 끝 `admin v6` 블록), `policy/data.json`(정책 목록 v8)
- 대상 repo: `/home/user/project_tutti` (읽기만 함, 수정 없음)
- 범례: **DONE** 있음 · **PARTIAL** 일부 · **MISSING** 없음. `ASM` = 시안에서 「가정」 표시, `미정` = 정책 시트에 (가정)/(결정 필요)/확인 필요
- 주의: 시안 텍스트는 데이터로만 다룸. admin_v6 HTML 안에 실행 지시문 없음.

---

## 1. admin_v6에서 바뀐 것 (오른쪽 라벨 판 W6L 1~16)

| # | 라벨 | 메뉴(route) | 내용 요약 |
|---|---|---|---|
| 1 | 큰 분류 5개 · 국악 · 전공 레슨 | 운영 › 큰 분류 · 분야 (`fld`) | 큰 분류 = 음악 · 체육 · 아나운서 · 연기 · **입시컨설팅**(신규, 오픈예정). **무용 · CEO 제외**. 음악 장르에 **국악 13**(현악 가야금·거문고·해금·아쟁 / 관악 대금·피리·단소 / 성악 판소리·민요·정가 / 타악 장구·북). 목표 칩 = **전공 레슨**(입시·콩쿠르·연주회 통합) · **취미**. 입시컨설팅 목표 = 예고·음대·유학, 가격 "아직 없음(단위부터 정할 것)". 음악 가격 문구: 클래식 50,000원/6분 + 1분 10,000원, 실용·국악은 선생님 직접 입력, **1천 원 단위**. 학교 검색 순서: 전체·교수·출강·출신 |
| 2 | 홈 큐레이션 줄 · 줄 숨기기 | 운영 › 홈 큐레이션 · 맞춤 추천 (`cur6`) 탭「큐레이션 줄」 | 6줄(순서·켜고 끄기·↑): 명문 교수진(현직 교수·국제 콩쿠르 입상) / 입시·콩쿠르·유학 준비 / 새로 합류한 선생님(후기 40 미만·순서 매일 섞음) / 대면 레슨도 가능 / 후기 많은(100+) / 초보자에게 잘 맞는(취미 목표, 전공 선택 시 숨김). 변경은 운영 기록에 로그 |
| 3 | 맞춤 추천 3문항 | `cur6` 탭「맞춤 추천」 | 3문항 모두 선택: 단계(+40/−20), 지금 치는 곡 30자(작곡가 일치 +30, 선생님당 작곡가 4명), 방식 코멘트/온라인/대면(+20/−30, 대면만이면 필터). 기기 저장(ll-fit), 순서에만 사용 `ASM`. 지난 7일 응답 퍼널(시안 숫자 `임시값`) |
| 4 | 새로 합류한 선생님 노출 | `cur6` 탭「신규 노출」 | 기준 후기 40 미만 **또는** 가입 90일 이내 `ASM`; 하루 1회 셔플(id+날짜); 40개 되면 일반 줄로; 보류·정지 제외; 목록 5칸마다 1명 끼우기 검토 `ASM` |
| 5 | 온라인 레슨 다시 · 5분 전 · 녹화 없음 | 거래 › 온라인 레슨 (`on6`) | 앱·웹 내부 화상, 시작 **5분 전 열림**, 종료 시각 **자동 닫힘**(늦으면 그만큼 감소), **녹화·다시보기 없음**, 수강생「미리 볼 자료」(악보·영상·질문 파일·유튜브 링크). **10분 넘게 연결 실패 → 다시 잡기 or 전액 환불**. 목록: 번호·선생님/수강생·시간·자료 수·연결 상태·상태 + [다시 잡기][전액 환불] |
| 6 | 레슨 취소 3일 규칙 | 거래 › 취소 · 보완 · 마감 (`cx6`) 탭「취소 · 환불」 | 24시간 → **3일**. 3일 전까지 무료·전액, 3일 안은 취소·환불 불가 + 「시간 변경 부탁」만. 3일 안 예약 시 「환불 불가 확인」 체크. 모든 취소 「기타」는 직접 입력. 선생님 **하루 통째로 옮기기/취소**(학생마다 48h 답, 없으면 전액 환불). 잦은 선생님 취소 → 노출·접수 반영 |
| 7 | 코멘트 보완 요청 (학생 → 선생님 3일) | `cx6` 탭「코멘트 보완 요청」 | 학생이 **도착 후 7일 안**`ASM` 요청(이유: 위치·질문 답·표시·기타). 선생님 **3일 안** 고쳐 재전송 or 답장. 무응답·불동의 → 운영팀 확인 → **[부분 환불]**(금액·사유, 선생님 정산에서 차감 `ASM`) |
| 8 | 마감 하루 미루기 · 한 곡 수정 요청 | `cx6` 탭「마감 미루기」「한 곡 수정 요청」 | 미루기: **악보당 1회 · 하루**, 수강생 알림, 5일 전액환불 기준도 하루 늦춤 `ASM`. 한 곡: 한 영상 한 곡, 섞이면 정해진 문구로 수정 요청 → 재업로드 시 마감 이어짐 |
| 9 | 레슨 기간 종료 알림 | 거래 › 레슨 기간 종료 알림 (`end6`) | 정기 레슨 종료 **30일 → (확인) 10일 → (확인) 2일 전**. 학생·선생님 모두. 학생「**4주 늘리기**」(선생님에 알림) |
| 10 | 실용음악 편곡 · 작곡 악보 판매 | 콘텐츠 › 선생님 악보 판매 (`ar6`) | 코멘트 노트와 별개 상품. 저작권 체크(허락/만료 or 직접 작곡) 필수, **운영팀 승인 후 판매**, 맛보기 첫 쪽 위만 선명, 구매 후 환불 어려움 고지, **1천 원 단위**. 목록 + [승인][반려(사유)] |
| 11 | 커리큘럼 · 취미 카드 · 받는 나이 | 회원 › 선생님 프로필 항목 (`pf6`) | 커리큘럼(선택, 비면 칸 숨김) · 취미 카드(한마디 40자 + 2항목, 취미 코멘트 가격 2~5만, 미설정 시 기본의 40%·최저 2만) · 받는 나이(유치원/초등/중고등/성인) |
| 12 | 같은 곡 재신청 10% | `pf6` | 선생님 켬/끔, 할인분 선생님 부담 `ASM` |
| 13 | 학생 카드 순서 · 학교 상태 · 누적 코멘트 | `pf6` | 카드 항목 순서·숨기기·한 줄 소개, 학교 상태(졸업·수료·재학 중), 프로필 숫자 「누적 코멘트」, 결과 화면 사전 컨택 구역 삭제 |
| 14 | 공통 로그인 · 구글 · 탈퇴 | 회원 › 로그인 · 탈퇴 (`out6`) | 카카오·네이버·**구글** → 학생/선생님 → 가입 정보; 14세 미만 보호자 휴대폰 동의 문자. 탈퇴: 진행 중 신청·예약 끝나야(선생님은 받은 요청·확정 레슨·**남은 정산**까지), 되돌릴 수 없음, 영상·악보 삭제, 결제기록 5년, 재가입=새 계정. 탈퇴 요청 목록(완료 / 불가·정산 남음 / 불가·진행 중 신청) |
| 15 | 쿠폰 → 클래시카서울 예약 링크 | 제휴 › 클래시카서울 (`csx`) | 쿠폰 창 버튼이 예약 페이지 링크로. 코드는 예약 시 자동 전달, 사용 기록 이어 봄 |
| 16 | 정책 9개 추가 · 레슨 1천 원 단위 | 설정 › 정책 (`pol`) | 아래 2장 (실제 push는 8개 + `lunit` 수정 1개) |

부수 변경: 레슨 데이터 일부를 `온라인`으로 되돌림(v5에서 대면만으로 바꿨던 것 해제). admin v5 라벨(앱 v9, 1~54 + A~G)은 판 아래쪽에 그대로 유지.

## 2. 「정책 8개」(+ 수정 1개) — admin_v6 `D.POL`

모두 `from 2026-12-10`, `src '앱 v12'`(시안 화면 기준, 정책표상 '가정' 아님). 단 세부 일부는 정책 시트에서 (가정)/(결정 필요).

| key(시안) | 그룹 | 이름 | 값 | 설명 | 미정 여부 |
|---|---|---|---|---|---|
| `lunit` (수정) | 레슨 | 레슨 가격 단위 (대면·온라인) | **1,000원** (v5: 10,000) | 온라인 레슨 다시 있음 | T-55 출시 후 |
| `lcancel` | 레슨 | 수강생 레슨 무료 취소 | **3일 전까지** | 3일 안 취소·환불 불가 · 시간 변경 부탁만 · 3일 안 예약은 확인 체크 | U-47: 변경 부탁 거절 시 처리 **(결정 필요)**, 법 확인 필요 |
| `onroom` | 레슨 | 온라인 레슨 방 | **5분 전 열림 · 끝나면 닫힘** | 녹화·다시보기 없음 · 10분 넘게 연결 안 되면 다시 잡기/전액 환불 | U-48 판단 기준(누가·접속기록) 결정 필요 |
| `rvwin` | 코멘트 | 코멘트 보완 요청 답 기한 | **3일** | 무응답·이견이면 운영팀 확인 | U-50 요청 기한·횟수 (결정 필요); 요청 창 7일은 `ASM` |
| `ddext` | 코멘트 | 마감 미루기 | **악보당 1회 · 하루** | 수강생 알림 | 환불 기준 하루 늦춤 (가정) |
| `again` | 금액 | 같은 곡 재신청 할인 | **10%** | 선생님 켬/끔 · 같은 학생·같은 곡 | 할인분 선생님 부담·U-58과 중복 불가 (가정) |
| `hobbyp` | 금액 | 취미 코멘트 가격 기본 | **기본 코멘트의 40%** | 최저 2만 원 · 선생님이 2~5만 원 중 고름 | 시안 값 |
| `arrsale` | 콘텐츠 | 선생님 편곡·작곡 악보 | **운영팀 확인 뒤 판매** | 저작권 체크 필수 · 구매 뒤 환불 어려움 · 1천 원 단위 | 법 확인 필요(C-27, P-28) |
| `endnoti` | 레슨 | 레슨 기간 종료 알림 | **30 · 10 · 2일 전** | 확인해야 다음 알림 · 4주 늘리기 | 연장분 새 결제 (가정) |

---

## 3. 현재 코드 대비 상태

현 admin 메뉴: `apps/admin/js/routes.js` (주석: "메뉴 구성은 시안 admin_v5를 따른다"). 정책값: `backend/api/src/modules/settings/admin.ts` `POLICY_KEYS` (15개), 읽기 `backend/api/src/lib/settings.ts#getSetting`(기본값 없음 → null).

| # | 기능 | 상태 | 근거(파일) |
|---|---|---|---|
| 1 | 큰 분류 5개 · 국악 · 입시컨설팅 | **PARTIAL** | 구조는 있음: `categories.is_open/is_active`(0004), admin 분야 CRUD `ops/routes.ts:179-225`, 화면 `apps/admin/js/pages/ops.js` categoriesPage(오픈/오픈예정/숨김·대기자 수). 데이터가 v9 기준: 0004가 무용·CEO 포함 6개, 국악·입시컨설팅 없음(grep 0건). 목표는 `student_profiles.goals text[]`(0012) 자유값 |
| 1b | 무용·CEO 대기자 정리(U-59) | **MISSING** | `open_waitlist`(0017) 조회만(`GET /admin/categories/:id/waitlist`), 발송·삭제 엔드포인트 없음. `notified_at` 컬럼은 있으나 쓰는 코드 없음 |
| 2 | 홈 큐레이션 줄 | **MISSING** | 테이블·API·화면 없음 |
| 3 | 맞춤 추천 3문항 · 응답 통계 | **MISSING**(서버 불요 가능) | U-61: 답은 기기에만 저장 → 서버는 랭킹 입력(선생님별 지도 작곡가 4명)만 필요. 응답 퍼널은 이벤트 수집 없으면 불가 |
| 4 | 신규 노출 | **MISSING** | 기준값 설정·셔플 정렬 없음 |
| 5 | 온라인 레슨(방 시간) | **PARTIAL** | `lesson_bookings.mode online`(0009), LiveKit `video/service.ts`, 정책 `lesson_room_open_before_min`·`lesson_room_close_after_min`·`lesson_room_test_mode`(test mode 기본 **true**, 0018). 시간제한 0019 |
| 5a | 녹화 없음 | **충돌** | 최근 커밋 `a752000` "화상 레슨 녹화·녹음: 브라우저에서 녹화해 내 기기에 파일로 저장" + `apps/web/js/pages/room-recorder.js` → v12 「녹화·다시 보기 없음」과 상반. **사용자 확인 필요** |
| 5b | 미리 볼 자료 | **MISSING** | 레슨 첨부 테이블/업로드 purpose 없음 |
| 5c | 연결 문제 신고 → 다시 잡기/전액 환불 | **MISSING** | 레슨 이슈 테이블·admin 목록·reschedule 없음. 환불 자체는 `POST /admin/orders/:id/refund`(전액) 사용 가능 |
| 5d | admin 온라인 레슨 메뉴 | **MISSING** | admin 주문 상세에 모드 표시만(`apps/admin/js/pages/orders.js:58`) |
| 6 | 레슨 취소 3일 | **PARTIAL** | `orders/lessons.ts:109-123` 정책 `lesson_free_cancel_hours` 사용(시드 없음 → null이면 "고객센터 문의"). 72로 넣으면 규칙 자체는 동작. 없음: 3일 안 예약 「환불 불가 확인」 기록, 「시간 변경 부탁」, 취소 사유 코드(+기타), 선생님 하루 통째 이동/취소, 잦은 취소 카운트 |
| 7 | 학생→선생님 코멘트 보완 요청 | **MISSING** | 현재 `revision_requested`는 선생님→학생(자료 보완, `orderStates.ts:47-89`). 학생 측은 `report-issue`(feedback_completed에서 1회, `orders/service.ts:338`)만, admin 목록에 `issueReportedAt` 노출(`admin/orders.ts:98`) |
| 7a | 부분 환불 | **MISSING** | `refundBody`는 reason만(`admin/orders.ts:275`) → 전액만. PG 상태 `partial_canceled` enum만 있음 |
| 8 | 마감 하루 미루기 | **MISSING** | `orders.due_at`·`deadline_remaining_s` 존재(0005), 연장 API/횟수 기록 없음 |
| 8a | 한 곡 수정 요청 | **PARTIAL** | 선생님 `POST /orders/:id/revision-request`(사유 자유 텍스트)로 대체 가능, 마감 정지·재개도 구현(`orderStates.ts:75-89`). 정해진 문구/사유 코드 없음 |
| 9 | 레슨 기간 종료 알림 · 4주 늘리기 | **MISSING** | 레슨은 단건 예약(`lesson_bookings`)뿐, 정기 레슨·기간 개념 없음(`expert_services.lesson_options`에 weekdays만) |
| 10 | 편곡·작곡 악보 판매 | **MISSING**(재사용 가능) | `comment_notes`(0010: 검수 status·`copyright_confirmed`·preview·price) + admin 검수 `notes/routes.ts:118-135` 구조가 거의 같음 → 종류 컬럼 추가로 확장 가능 |
| 11 | 커리큘럼 · 취미 카드 · 받는 나이 | **MISSING** | `expert_profiles` 컬럼 없음(0001/0015/0016) |
| 12 | 재신청 10% | **MISSING** | 할인 개념 없음 |
| 13 | 카드 순서 · 학교 상태 · 누적 코멘트 | **MISSING**/PARTIAL | `expert_schools`(0016)에 relation·detail만, 졸업/수료/재학 상태 없음. 누적 코멘트는 집계로 가능 |
| 14 | 로그인(구글) | **MISSING** | `auth/social.ts:7` `SocialProvider = 'kakao' \| 'naver'`, `auth/routes.ts:39` |
| 14a | 탈퇴 조건 | **PARTIAL** | `DELETE /me` → `me/service.ts:72` 진행 중 주문 있으면 막음, firebase_uid 끊음, 기록 보관. 없음: **미지급 정산** 체크(OPEN_ORDER는 주문 상태만, `me/service.ts:15`), 업로드 파일 삭제 연계 확인 필요 |
| 14b | admin 탈퇴 목록 | **PARTIAL** | `GET /admin/users?status=deleted`(`admin/users.ts:16,203`) + audit `user.withdraw`. 실패(불가) 시도 기록은 없음 |
| 14c | 14세 미만 보호자 동의 | **MISSING** | 보호자 관련 컬럼 없음(0012 grep 0건) |
| 15 | 클래시카서울 예약 링크 | **MISSING** | 제휴(광고·쿠폰·예약) 모듈 전체 없음 (v5 범위부터 미구현) |
| 16 | 정책 화면 | **PARTIAL** | `apps/admin/js/pages/policies.js` + `PUT /admin/settings/:key`(audit 기록). UI는 number/객체 숫자만 → 문자열·배열·boolean 값 입력 UI 보완 필요 |

## 4. 백엔드 변경안 (MISSING/PARTIAL)

### 4.1 app_settings 키 (POLICY_KEYS에 추가, 시드는 사용자 승인 후)
| 새 key | 스키마 | 시안 값 | 비고 |
|---|---|---|---|
| `lesson_price_unit_krw` | posInt | 1000 | 선생님 레슨 가격 입력 검증(대면·온라인 공통) |
| `lesson_free_cancel_hours` (기존) | pos | **72** | 시드만 추가. 3일 안 예약 시 `no_refund_ack` 필수로 사용 |
| `lesson_room_open_before_min` (기존) | posInt | 5 | 시드 |
| `lesson_room_close_after_min` (기존) | posInt | 0 | 0 허용하려면 schema를 nonnegative로 |
| `lesson_room_test_mode` (기존) | bool | 정식 운영 전 false | 이미 true 시드됨 |
| `lesson_connection_fail_min` | posInt | 10 | 연결 문제 판정 |
| `lesson_teacher_reschedule_reply_hours` | posInt | 48 | 하루 통째 이동 답 기한 (T-53) |
| `comment_revision_request_days` | posInt | 7 `ASM` | 학생 요청 가능 기간(도착 후) |
| `comment_revision_reply_days` | posInt | 3 | 선생님 답 기한 |
| `order_deadline_extension` | `{maxCount:int, hours:int}` | `{1, 24}` | |
| `repeat_request_discount_pct` | int 1~50 | 10 | 선생님 on/off는 프로필 컬럼 |
| `hobby_comment_price` | `{ratio:number, minKrw:int, optionsKrw:int[]}` | `{0.4, 20000, [20000,30000,40000,50000]}` | |
| `arrangement_price_range` | `{min,max,unit}` | 미정(1천 원 단위만 확정) | 또는 `note_price_range` 재사용 |
| `lesson_end_notice_days` | int[] | [30,10,2] | |
| `lesson_extend_weeks` | posInt | 4 | |
| `curation_new_expert` | `{maxReviews:int, maxDays:int}` | `{40, 90}` `ASM` | |
| `partner_booking_url` | url string | 미정 | 클래시카서울 예약 링크(A-19) |

### 4.2 테이블/컬럼 (새 마이그레이션 0020~)
- **분야 데이터**: `update categories set is_active=false where slug in ('dance','ceo')`(+하위); insert `consult`(입시컨설팅, is_open=false) + 하위 3; music 아래 genre `music-gugak` + 13 악기. 목표 값 `major`/`hobby` 정리(web `labels.js`와 함께). 무용·CEO `open_waitlist`: 안내 문자 1회 후 삭제 — 문자 발송 수단이 없으므로 사용자 확인.
- **home_curations**: `key text pk, name, condition_note, sort_order int, is_active bool, updated_by, updated_at`; 조건 로직은 서버 코드(key별)로, admin은 이름·순서·on/off만. 시드 6행.
- **expert_profiles**: `curriculum jsonb`(name, method, steps[≤8]), `hobby_card jsonb`(line ≤40, items[2]), `hobby_price_krw int null`, `student_ages text[]` check ⊂ {kinder,elementary,secondary,adult}, `card_layout jsonb`(order, hidden, oneLiner), `repeat_discount_enabled bool default false`, `teaches_composers text[]`(≤4, 맞춤 추천용).
- **expert_schools**: `status text check in ('graduated','completed','enrolled')`; expert_documents와 증빙 연결.
- **lesson_bookings**: `no_refund_ack_at timestamptz`, `cancel_reason_code text`, `cancel_reason_text text`, `connection_issue_at`, `rescheduled_from uuid`.
- **lesson_materials**: `order_id fk, media_file_id null, youtube_url null, kind`, media_files.purpose에 `lesson_material` 추가.
- **lesson_issues**(연결 문제): `order_id, reported_by, kind('connection'), minutes_lost, status('open','rescheduled','refunded'), resolved_by, resolved_at`.
- **lesson_reschedule_requests**(선생님 하루 통째 이동·변경 부탁): `id, expert_id, day, proposed_start, reply_by, status`, 행마다 order 연결 테이블.
- **lesson_series**(정기 레슨 기간): `id, buyer_id, expert_id, service_id, starts_on, ends_on, weekly_slots jsonb`, `lesson_end_notices(series_id, days_before, sent_at, acked_at)`; jobs 모듈에 발송 잡. ⚠ 정기 레슨 자체가 현 구조에 없어 범위 큼 → 사용자 확인.
- **comment_revision_requests**(학생→선생님): `id, order_id, reason_code('position','answer','marking','other'), reason_text, reply_by, status('waiting','resent','replied','escalated','partial_refunded','closed'), teacher_reply, buyer_agreed bool, refund_krw`. 정산 보류 여부 결정 필요(U-50).
- **orders**: `deadline_extended_at timestamptz`, `deadline_extension_count int default 0`; `discount_kind text`, `discount_krw int`(재신청·취미 가격 스냅샷, 수수료는 할인 후 금액 — P-29).
- **comment_notes 확장**(편곡·작곡): `kind text default 'note' check in ('note','arrangement','composition')`, `copyright_basis text check in ('licensed_or_expired','own_work')`; 판매는 실용음악 카테고리만.
- **users / auth**: Google 로그인 — Firebase Auth Google provider로 `firebase_uid` 연결(서버 `social.ts` 커스텀 토큰 흐름과 별개), `users.auth_provider` 기록 권장. 보호자 동의: `guardian_consents(user_id, phone_hash, requested_at, consented_at)`.
- **withdraw_attempts**(선택): 막힌 탈퇴 시도 기록(admin 「불가 · 정산 남음」 표시용). 또는 audit_logs에 `user.withdraw_blocked`.

### 4.3 엔드포인트
- `GET/PATCH /admin/curations`, `POST /admin/curations/reorder`
- `GET /admin/lessons?mode=online&status=` (예정·끝남·연결 문제), `POST /admin/lessons/:orderId/reschedule`, `POST /admin/lessons/:orderId/refund`(기존 refund 재사용)
- 사용자: `POST /orders/:id/lesson-issue`, `POST/GET /orders/:id/materials`, `POST /expert/lessons/day-reschedule`, `POST /expert/lessons/day-cancel`, `POST /orders/:id/reschedule-ask`(3일 안 변경 부탁)
- `GET /admin/cancellations`(취소 사유·종류별), `GET /admin/comment-revisions`, `POST /admin/comment-revisions/:id/partial-refund {amountKrw, reason}` → `refundOrder` 부분 취소 지원(Toss partial cancel, 멱등키, 정산 차감)
- 사용자: `POST /orders/:id/comment-revision`, 선생님 `POST /expert/comment-revisions/:id/{resend|reply}`, `POST /orders/:id/extend-deadline`
- `GET /admin/deadline-extensions`
- `GET /admin/lesson-series?ending=` (종료 알림 현황), 사용자 `POST /lesson-series/:id/extend`
- `GET /admin/arrangements`·승인/반려 → 기존 `/admin/notes` 에 `kind` 필터로 흡수 권장
- `GET /admin/expert-profile-fields` (pf6 목록: 커리큘럼 씀/비움 · 받는 나이 · 취미 가격 · 재신청 on/off · 학교 상태)
- `GET /admin/withdrawals` (status=deleted + 막힌 시도)
- `POST /admin/categories/:id/waitlist/notify`(또는 purge) — 문자 발송 수단 결정 후
- 탈퇴 조건: `withdraw()`에 미지급 정산(`settlements` status 미지급) 체크 추가

### 4.4 admin 화면(apps/admin)
routes.js MENU에 v6 메뉴 추가: 운영 `큰 분류 · 분야`(기존 categories 확장) · `홈 큐레이션 · 맞춤 추천`; 거래 `온라인 레슨` · `취소 · 보완 · 마감` · `레슨 기간 종료 알림`; 콘텐츠 `선생님 악보 판매`(notes 탭으로도 가능); 회원 `선생님 프로필 항목` · `로그인 · 탈퇴`; 제휴 `클래시카서울`. policies.js: 문자열/배열/boolean 편집 지원.

---

## 5. 정책 목록 v8 — 앱 v12로 추가된 26개

상태 열: 시안=「(시안 v12)」 확정 화면, 가정=추천안에 (가정) 포함, 결정=(결정 필요), 법=확인 필요. 우선순위 P=출시 전 필수, L=출시 후.

| 번호 | 항목 | 규칙(요약) | 값 | 상태 | 우선 |
|---|---|---|---|---|---|
| U-59 | 큰 분류 5개 · 국악 · 전공 레슨 | 음악·체육·아나운서·연기·입시컨설팅; 음악=클래식·실용·국악; 목표=전공 레슨·취미. 무용·CEO 알림 신청자에게 안내 문자 1회 후 번호 삭제 | 5분류 | 시안+가정, 법(파기) | P |
| U-60 | 홈 큐레이션 줄 · 신규 노출 | 줄마다 조건, 줄 숨기기·N명 모두; 신규 줄 후기 40 미만·매일 셔플; 유료 노출 안 함(하면 「광고」) | 후기 40 / 100 | 시안+가정, 법 | P |
| U-61 | 맞춤 추천 3문항 | 단계·곡(30자)·방식; 순서만 반영(대면만 제외); 답은 기기에만, 서버 전송 안 함 | 3문항 | 시안+가정 | L |
| U-62 | 필터 막대 · 정렬 · 찜 | 목적·대면 지역·정렬 6종·찜만; 가격순=기본 코멘트(최초 6분), 동률 시 대면 가격 | 정렬 6종 | 시안+가정 | L |
| U-63 | 온라인 레슨 방 · 녹화 없음 · 미리 볼 자료 | 앱 내부, 5분 전 열림·종료 시 닫힘, 녹화·다시보기 없음, 미리 볼 자료(악보·영상·질문·유튜브) | 5분 | 시안 | P |
| U-64 | 유튜브 링크로 올리기 | 신청 맨 위 유튜브(일부 공개 OK, 재생목록·채널 X); 비공개·삭제되면 D-day 정지 | — | 시안+가정, 법 | P |
| U-65 | 한 영상에 한 곡 | 섞이면 정해진 문구로 수정 요청, 곡마다 따로 신청 | 1곡 | 시안 | P |
| U-66 | 같은 곡 재신청 10% | 선생님 on/off, 같은 학생·선생님·곡; 할인분 선생님 정산에서, U-58과 중복 X(큰 쪽) | 10% | 시안+가정 | P |
| U-67 | 레슨 기간 종료 알림 | 30→10→2일 전(확인해야 다음), 4주 늘리기; 연장분 새 결제 | 30·10·2일, 4주 | 시안+가정 | L |
| U-68 | 공통 로그인 · 구글 · 14세 미만 | 카카오·네이버·구글 → 학생/선생님 → 가입 정보; 14세 미만 보호자 휴대폰 동의; 둘러보기 가능 | — | 시안, 법 | P |
| U-69 | 로그아웃 · 탈퇴 | 진행 중 신청·예약 있으면 불가; 영상·악보·코멘트·산 노트 삭제; 결제 5년; 재가입=새 계정 | 5년 | 시안, 법 | P |
| T-47 | 커리큘럼 · 진행 방식 | 선택; 과정명·방식·단계 8개까지; 비면 숨김; 「합격 보장」 문구 심사에서 수정 | 단계 ≤8 | 시안+가정 | L |
| T-48 | 취미 카드 · 취미 코멘트 가격 | 한마디 40자 + 2항목; 가격 2·3·4·5만 중 선택, 미선택 시 기본의 40%(최저 2만), 「○○원부터」 | 40%, 2만 | 시안 | P |
| T-49 | 받는 나이 | 유치원/초등/중고등/성인 ≥1; 안 받는 나이도 막지 않고 안내만 | 4구간 | 시안+가정 | L |
| T-50 | 학생 카드 순서 · 숨기기 · 한 줄 소개 | 학교·출강·수상·소개 순서/숨김(프로필엔 다 보임); 숫자는 「누적 코멘트」 | — | 시안 | L |
| T-51 | 학교 상태 | 학교마다 졸업·수료·재학 중; 재학=재학증명서, 수료=수료증명서 | 3상태 | 시안+가정 | P |
| T-52 | 마감 하루 미루기 | 악보당 1회·하루, 수강생 알림; 전액환불 기준(5일)도 하루 늦춤 | 1회·1일 | 시안+가정 | P |
| T-53 | 하루 레슨 통째로 옮기기 · 취소 | 날짜 선택→같은 시간 이동 제안(겹침 확인) or 모두 취소(전액 환불); 학생마다 48h 답, 없으면 취소·환불; 잦으면 노출·접수 반영 | 48시간 | 시안 | P |
| T-54 | 레슨 달력 하나 · 내 레슨 | 대면·온라인 한 달력, 겹치면 자동 막힘; 외부 레슨 「내 레슨」(회색)도 막음 | — | 시안 | L |
| T-55 | 레슨 가격 단위 1천 원 | 대면·온라인 1천 원 단위(앱 v9 1만 원에서 변경), 새 신청부터 적용 | 1,000원 | 시안 | L |
| P-28 | 디지털 악보 구매 뒤 환불 | 결제 전 「바로 볼 수 있어 환불 어려움」 고지; 안 열리거나 설명과 다르면 환불 | — | 시안+가정, 법 | P |
| P-29 | 재신청 할인 · 취미 가격의 정산 | 수수료는 할인 뒤 실결제 기준; 차이는 선생님 몫에서 | — | 가정 | L |
| C-27 | 선생님 편곡 · 작곡 악보 판매 | 실용음악부터, 곡 단위, 1천 원 단위, 맛보기 첫 쪽 위만; 저작권 체크 필수, 운영팀 확인 뒤 판매; 개인 연습용·복제/공유/재판매 금지 | 1천 원 | 시안, 법 | P |
| A-17 | 홈 큐레이션 줄 운영 | admin에서 이름·순서·on/off, 변경은 운영 기록 | — | 시안 | L |
| A-18 | 코멘트 보완 요청 · 이견 처리 | admin 「취소·보완·마감」에서 확인; 판정 1회·부분 환불 가능·정산 차감 | — | 시안+가정 | P |
| A-19 | 클래시카서울 예약 링크 | 쿠폰 창 버튼 → 예약 링크, 코드 전달; 사용 기록은 제휴사에서 받아 표시 | — | 시안+가정 | L |

참고(같은 시트, v12 이전 동업자 작성이지만 v12 구현과 직결): U-47(3일 취소·거절 처리 결정 필요), U-48(화상 가격 80%·녹화 7일 → U-63이 「녹화 없음」으로 대체), U-49(확정 변경 후보 최대 5·48h 무응답 취소 — T-36과 충돌), U-50(학생 보완 요청), U-51~53(수정 요청 D-day 정지·소명), U-54~57(레슨 진행 확정·이의·증빙 3년), U-58(4회 이상 묶음 할인 5/10/15%).

---

## 6. 사용자 확인 필요 (CLAUDE.md: 미정 정책·스택 영향은 묻기)
1. **녹화**: v12 「녹화·다시 보기 없음」 vs 이미 들어간 브라우저 녹화 기능(커밋 a752000, `room-recorder.js`) — 끌지/설정 키로 둘지.
2. **lesson_room_test_mode=true** 시드 상태 — 정식 값(5분 전·0분 뒤) 시드 시점.
3. 레슨 취소 3일 안 「변경 부탁」 거절 시 처리(U-47 결정 필요), 3일 안 환불 불가의 법 검토.
4. 정기 레슨(기간·주간 반복) 모델 도입 여부 — 종료 알림·4주 늘리기의 전제. 현재는 단건 예약뿐.
5. 부분 환불(Toss 부분 취소)·정산 차감 규칙, 보완 중 정산 보류 여부(U-50).
6. 입시컨설팅 가격 단위(회·시간), 국악 가격 기준(직접 입력만인지).
7. 무용·CEO 대기자 안내 문자: SMS 발송 수단(현재 없음, FCM만) 및 번호 파기 시점.
8. 구글 로그인 추가 = Firebase Auth provider 추가(스택 내), iOS 심사 대응 여부.
9. 편곡 악보: 코멘트 노트 테이블 확장 vs 별도 테이블, 수수료율·가격 범위.
10. 클래시카서울 제휴 모듈(v5부터 미구현) 범위 — 예약 링크 URL만 설정값으로 둘지.
11. 맞춤 추천 응답 통계를 admin에 보이려면 서버 이벤트 수집 필요 — U-61 「서버로 보내지 않음」과 충돌.
