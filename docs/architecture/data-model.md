# 데이터 구조 (PostgreSQL)

기획서 12장 초안을 실제 테이블로 옮긴 것. 마이그레이션은 `database/migrations/0001_init.sql`.

## 공통 규칙

- 기본 키는 `uuid`(`gen_random_uuid()`), 감사 로그 · 이벤트처럼 쌓이기만 하는 표는 `bigint` identity.
- 시각은 모두 `timestamptz`. 바뀌는 표는 `updated_at`을 트리거가 채운다.
- 금액은 원화 정수 `bigint`(`*_krw`). 소수 · 통화 변환 없음.
- 상태 값은 PostgreSQL enum 대신 `text` + `CHECK` — 값을 더할 때 마이그레이션이 단순하다.
- 클라이언트가 보낸 사용자 id는 믿지 않는다. API는 Firebase ID 토큰의 uid → `users.firebase_uid`로 사용자를 찾는다.
- 아직 정하지 않은 정책(기획서 19장)은 코드나 컬럼 기본값에 넣지 않고 `app_settings`에 둔다.

## 테이블

### 사용자 · 역할
| 테이블 | 키 | 내용 |
| --- | --- | --- |
| `users` | `id` · `firebase_uid` 유일 | 이메일, 표시 이름, 상태(`active`·`suspended`·`deleted`). 운영자끼리만 보는 메모는 `admin_memo`(0113) — 탈퇴하면 지운다 |
| `user_roles` | (`user_id`, `role`) | `user`·`expert`·`admin`. 한 사람이 여러 역할을 가진다 |
| `push_tokens` | `token` | 푸시 토큰과 플랫폼. 처음 설계의 `devices`를 대신한다(0108에서 지움) |

### 카테고리 · 전문가
| 테이블 | 키 | 내용 |
| --- | --- | --- |
| `categories` | `id` · `slug` 유일 | `parent_id`(자기 참조)로 계층. 허용 미디어 유형 `media_types` |
| `expert_profiles` | `user_id` (= `users.id`) | 소개, 상태(`draft`·`pending`·`approved`·`rejected`·`suspended`), 승인자 · 시각. `hidden_at` · `hidden_reason`(0113)이 있으면 노출 중지 — 목록 · 검색 · 상세 · 새 주문 · 악보마켓에서 빠지고 진행 중 주문은 그대로 |
| `expert_categories` | (`expert_id`, `category_id`) | 전문 분야 |
| `expert_verifications` | `id` | 경력 · 자격 등 항목별 증빙과 검토 상태(`pending`·`verified`·`rejected`). 직접 입력한 경력과 관리자가 확인한 것을 구분한다 |
| `expert_services` | `id` | 전문가가 파는 서비스. 분야, 미디어 유형, 가격(`price_krw`), 상태 |
| `user_expert_links` | (`user_id`, `expert_id`) | 사용자-전문가 관계(첫 주문 · 최근 주문 시각, 주문 수) |

### 주문 · 제출물 · 피드백
| 테이블 | 키 | 내용 |
| --- | --- | --- |
| `orders` | `id` | 구매자, 전문가, 서비스, 주문 당시 서비스 사본(`service_snapshot`), 금액(`amount_krw` — 서버가 서비스 가격으로 정함), 상태(기획서 7장 10가지). 구매자 ≠ 전문가. `submitted_at`은 처음 접수된 때(상태 기록에서 옮겨 적은 값 — 선생님 평균 회신 시간에 쓴다. 자료를 다시 올려도 바뀌지 않는다). 운영팀이 마감을 미룬 기록은 `ops_extended_at` · `ops_extended_days`(0113) — 선생님이 미룬 횟수에 넣지 않는다 |
| `order_status_history` | `id` | 상태가 바뀔 때마다 이전 → 다음, 바꾼 사람, 이유. 추가만 |
| `media_files` | `id` · `storage_path` 유일 | GCS 객체의 메타데이터. 용도, 유형, MIME, 크기, 길이 · 가로세로, 상태(`pending_upload`·`uploaded`·`expired`·`deleted`·`delete_failed`), `expires_at`, `deleted_at`, 삭제 시도 횟수 · 마지막 오류 |
| `submissions` | `id` · (`order_id`, `seq`) 유일 | 주문에 낸 결과물 하나 = 파일 하나. 재제출은 `seq`가 늘어난다(횟수 제한은 정책 미정) |
| `comments` | `id` | 공통 피드백 구조. `target_type`: `time`(`at_ms` 필수, `end_ms`는 선택 · `at_ms`보다 큼) · `position`(`position_x`·`position_y` 0~1 필수) · `general`(둘 다 없음). 글(`body`)이나 음성(`voice_file_id`) 중 하나 이상 |

### 결제 · 정산
| 테이블 | 키 | 내용 |
| --- | --- | --- |
| `payments` | `id` · `provider_order_id` 유일 · (`provider`, `payment_key`) 유일 | 주문별 결제. 금액, 상태(`ready`·`done`·`canceled`·`partial_canceled`·`failed`), 취소 금액, PG 응답 원문 |
| `payment_events` | `id` · (`provider`, `event_id`) 유일 | 웹훅 원문. 같은 이벤트가 두 번 와도 한 줄만 — 멱등 처리의 기준 |
| `fee_policies` | `id` | 수수료율(`rate_bp`, 1bp = 0.01%)과 적용 기간. 수수료율은 미정이라 값은 넣지 않는다. `effective_from`이 앞날이면 예정된 수수료(0113부터 화면에서 시작일을 고른다). 정산은 주문을 결제한 때의 줄을 쓴다(그때 정책이 없었으면 지금 줄) |
| `settlements` | `id` · `order_id` 유일 | 주문별 정산. 총액 − 수수료 = 지급액(CHECK), 적용한 수수료 정책, 상태(`pending`·`payable`·`paid`·`failed`·`held`), 지급 가능 시점, 실패 사유 |
| `payout_accounts` | `id` | 전문가 지급 계좌. 은행 코드 · 가린 계좌번호 · 예금주만. 전체 계좌번호 보관 방식은 정산 방식이 정해진 뒤 |

### 운영
| 테이블 | 키 | 내용 |
| --- | --- | --- |
| `reports` | `id` | 신고. 대상 유형 · id, 사유, 처리 상태 · 처리자. `resolution_note`는 신고한 사람에게 보낸 글, `resolution_action`(0113)은 운영자가 고른 조치 · 기각 사유. 주문 신고(분쟁)는 닫힌 때(`resolved_at`)부터 자동 확정 기간을 다시 센다 |
| `school_name_rejections` | `expert_id` + `name_key` | 학교 목록에 넣지 않기로 한 이름(0113). 반려 사유 · 처리자. 같은 선생님의 같은 이름은 「목록에 없는 학교」에 다시 나오지 않는다 |
| `audit_logs` | `id` | 관리자 · 시스템 작업 기록. 트리거로 수정 · 삭제를 막는다 |
| `app_settings` | `key` | 운영 설정(JSON). 정해진 값만 넣는다 — 지금은 `file_retention_days = 7`(기획서 5장) |

## 관계 요약

```text
users 1─* user_roles
users 1─0..1 expert_profiles 1─* expert_categories *─1 categories (parent_id 계층)
expert_profiles 1─* expert_verifications ─0..1 media_files(증빙)
expert_profiles 1─* expert_services *─1 categories
users(구매자) 1─* orders *─1 expert_profiles,  orders *─1 expert_services
orders 1─* order_status_history
orders 1─* submissions 1─1 media_files
submissions 1─* comments ─0..1 media_files(음성)
orders 1─* payments,  payment_events(웹훅, 주문과 느슨하게)
orders 1─0..1 settlements *─1 fee_policies
expert_profiles 1─* payout_accounts
```

## 카테고리 초안 (확정 전)

`database/migrations/0002_seed_categories.sql`. 기획서 1장의 6분야와 하위 분야를 넣었다. **슬러그와 허용 미디어 유형은 초안**이라 확인 후 고친다(이미 적용된 DB는 새 마이그레이션으로 고친다).

| 분야 | 하위 분야(슬러그 · 허용 미디어) |
| --- | --- |
| 음악 `music` | 보컬 `music-vocal` 오디오·영상 / 악기 연주 `music-instrument` 오디오·영상 / 작곡 `music-composition` 오디오·문서 |
| 운동 `fitness` | 헬스 `fitness-gym` 영상·이미지 / 필라테스 · 요가 · 골프 · 스포츠 영상 |
| 스피치 `speech` | 아나운싱 · 발표 · 발성 · 말하기 오디오·영상 |
| 취미 `hobby` | 그림 · 사진 이미지 / 공예 · 요리 이미지·영상 |
| 웹툰 `webtoon` | 콘티 · 연출 이미지·문서 / 작화 이미지 / 스토리 문서 |
| 연기 `acting` | 연기 · 오디션 영상 / 독백 영상·오디오 / 보이스 오디오 |

## 일부러 넣지 않은 것

- `assignments`(기획서 12장): 주문이 처음부터 전문가를 정해서 만들어지므로(`orders.expert_id`) 따로 배정 표가 필요 없다. 전문가가 주문을 수락 · 거절하는 단계가 생기면 그때 더한다 — 확인 필요.
- 위치기반 · 랭킹 · 통계용 컬럼: MVP 범위 밖.

## 정책 미정이라 비워 둔 것 (기획서 19장)

| 항목 | 지금 구조 |
| --- | --- |
| 피드백 완료 기한 | 컬럼 없음. 정해지면 `app_settings` + `orders.due_at` |
| 미응답 자동 취소 · 환불 | 상태 값만 있음(`cancelled`·`refunded`), 자동 처리 없음 |
| 재제출 횟수 | `submissions.seq`로 여러 번 가능, 상한 없음 |
| 완료 후 수정 요청 | 상태 없음 |
| 음성 피드백 보관 기간 | 음성도 `media_files`라 `expires_at`을 쓸 수 있음. 값 미정 |
| 정산 방식 · 주기 · 정산 가능 시점 | `settlements.payable_at`만 있음 |
| 파일 최대 용량 · 확장자 | `media_files`에 크기 · MIME만 기록, 상한은 `app_settings`(미정) |
| 전문가 인증 기준 | `expert_verifications.kind`는 자유 텍스트 |
| 수수료율 | `fee_policies`에 행이 없음 |
