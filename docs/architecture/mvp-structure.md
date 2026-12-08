# MVP 전체 구조

기획서([tutti-mvp-plan.md](../planning/tutti-mvp-plan.md))를 화면 · API · 테이블 단위로 펼친 지도다.
무엇이 끝났고 무엇이 남았는지, 남은 일이 어떤 결정을 기다리는지 이 문서 하나로 본다.
테이블 상세는 [data-model.md](data-model.md), Firebase · GCP 준비는 [firebase-setup.md](firebase-setup.md).

> 서비스 이름은 tutti → **레슨노트(LessonNote)** 로 바꿀 예정이다(미확정). 문서와 코드의 `tutti`는 이름이 정해지면 한꺼번에 바꾼다.

## 1. 시스템 구성

```mermaid
flowchart LR
  subgraph 클라이언트
    M[모바일 앱<br/>Flutter · apps/mobile<br/>사용자 + 전문가]
    W[사용자 웹<br/>Vanilla JS · apps/web]
    A[관리자 웹<br/>Vanilla JS · apps/admin]
  end
  FA[Firebase Authentication]
  H[Firebase Hosting<br/>web · admin 두 사이트]
  subgraph GCP[Google Cloud · asia-northeast3]
    API[Cloud Run API<br/>Node + TS + Hono · backend/api]
    SQL[(Cloud SQL<br/>PostgreSQL)]
    GCS[(Cloud Storage<br/>비공개 버킷)]
    SCH[Cloud Scheduler]
  end
  FCM[Firebase Cloud Messaging]
  TOSS[토스페이먼츠<br/>테스트 모드]

  M & W & A -- 로그인 --> FA
  W & A -. 정적 파일 .-> H
  M & W & A -- "REST + ID 토큰" --> API
  API -- 토큰 확인 --> FA
  API --> SQL
  API -- "Signed URL 발급 · 객체 삭제" --> GCS
  M & W -- "Signed URL로 직접 업로드 · 재생" --> GCS
  SCH -- "만료 파일 정리 · 예약 작업" --> API
  API -- 푸시 --> FCM --> M
  API -- "승인 · 취소 · 환불" --> TOSS
  TOSS -- 웹훅 --> API
```

원칙(CLAUDE.md): 클라이언트는 DB · 버킷에 직접 권한이 없다. 모든 권한은 API가 ID 토큰의 uid → `users`로 판단하고,
파일은 API가 내준 짧은 Signed URL로만 오간다. 결제 금액은 서버가 서비스 가격으로 정한다.

## 2. 전체 흐름

```mermaid
sequenceDiagram
  autonumber
  actor U as 사용자
  actor E as 전문가
  actor AD as 관리자
  participant API
  participant GCS
  participant PG as 토스

  E->>API: 가입 · 전문가 프로필 작성 · 검토 요청
  AD->>API: 전문가 승인(감사 로그)
  E->>API: 서비스 · 가격 등록
  U->>API: 전문가 검색 · 서비스 선택 · 주문(pending_payment)
  U->>PG: 결제(테스트 모드)
  PG->>API: 승인 확인 · 웹훅 → paid → waiting_submission
  U->>API: 업로드 주소 요청(presign)
  U->>GCS: 파일 올리기
  U->>API: 업로드 완료 · 제출 → submitted (expires_at = 업로드 + 보관 일수)
  E->>API: 검토 시작 → in_review
  E->>API: 시간 · 위치 · 일반 코멘트, 음성 피드백
  E->>API: 피드백 완료 → feedback_completed
  U->>API: 피드백 확인 · 완료 → completed
  API->>API: 정산 행(수수료 정책 확정 뒤)
  Note over API,GCS: 매일 Scheduler → 만료 파일 접근 차단 · 객체 삭제 · deleted_at 기록 · 실패 재시도 · 반복 실패는 관리자 화면
```

## 3. 주문 상태

`backend/api/src/modules/orders/orderStates.ts`의 전이표가 기준이다. 표에 없는 전이는 409로 거부한다.

```mermaid
stateDiagram-v2
  [*] --> pending_payment: 주문 만들기(구매자)
  pending_payment --> paid: 결제 확인(system)
  pending_payment --> cancelled: 결제 전 취소(구매자 · system)
  paid --> waiting_submission: system
  waiting_submission --> submitted: 제출(구매자)
  submitted --> in_review: 검토 시작(전문가)
  in_review --> feedback_completed: 피드백 완료(전문가)
  feedback_completed --> completed: 완료 확인(구매자)
  refund_requested --> refunded: 환불(관리자 · system)
  completed --> [*]
  cancelled --> [*]
  refunded --> [*]
```

아직 표에 없는 전이(정책 미정): 결제 후 취소 · 환불 요청 조건, 자동 완료 시점, 전문가 기한 초과 자동 취소, 재제출,
완료 후 수정 요청. 정해지면 표에 줄을 더한다.

## 4. 기능 지도 (기획서 17장 필수 범위)

상태: ✅ 끝(테스트 있음) · 🟡 일부 · ⬜ 아직

| 기능 | API | 테이블 | 화면 | 상태 | 기다리는 결정 |
| --- | --- | --- | --- | --- | --- |
| 회원가입 · 로그인 | `GET /auth/me`(첫 호출 때 사용자 생성) | users, user_roles | 앱 · 웹 로그인, 관리자 로그인 | 🟡 서버만 | 로그인 방식(이메일 · Google · Apple · 카카오/네이버) |
| 사용자 · 전문가 역할 | `/auth/me`의 roles | user_roles | 앱 역할 전환 | 🟡 서버만 | — |
| 전문가 프로필 | `GET·POST·PATCH /experts/profile`, `POST /experts/profile/submit` | expert_profiles, expert_categories | 앱 전문가 › 프로필 | 🟡 서버만 | 전문가 인증 기준 |
| 경력 증빙 | (예정) `POST /experts/profile/verifications` | expert_verifications, media_files | 앱 전문가 › 증빙 | ⬜ | 전문가 인증 기준 |
| 카테고리 | `GET /categories`, `/categories/:id` | categories | 앱 · 웹 홈 | 🟡 서버만 | 카테고리 슬러그 · 허용 미디어 확정 |
| 전문가 검색 · 상세 | `GET /experts`, `/experts/:id`, `/experts/:id/services` | expert_profiles, expert_services | 앱 · 웹 검색 · 상세 | 🟡 서버만 | — |
| 서비스 등록 · 가격 | `POST /expert-services`, `PATCH /expert-services/:id`, `GET /experts/profile/services` | expert_services | 앱 전문가 › 서비스 | 🟡 서버만 | — |
| 주문 만들기 · 조회 · 결제 전 취소 | `POST /orders`, `GET /orders`, `/orders/:id`, `POST /orders/:id/cancel` | orders, order_status_history | 앱 · 웹 주문 | 🟡 서버만 | — |
| 결제(테스트) | (예정) `POST /payments/prepare·confirm·webhook` | payments, payment_events | 앱 · 웹 결제 | ⬜ 다른 PC 작업 중 | PG 중개형 지원, 앱 내 결제 정책 |
| 파일 업로드 | (예정) `POST /uploads/presign`, `/uploads/complete`, `GET /media/:id/access` | media_files, app_settings | 앱 · 웹 제출 | ⬜ 다음 작업 | 최대 용량 · 확장자 |
| 오디오 · 영상 · 이미지 제출 | (예정) `POST /orders/:id/submissions`, `GET /submissions/:id` | submissions | 앱 · 웹 제출 | ⬜ 다음 작업 | 재제출 횟수 |
| 텍스트 · 시간별 · 위치별 코멘트 | (예정) `POST·GET /submissions/:id/comments`, `PATCH·DELETE /comments/:id` | comments | 앱 전문가 › 검토, 사용자 › 피드백 보기 | ⬜ 다음 작업 | — |
| 음성 피드백 | 코멘트의 `voiceFileId`(업로드 API 재사용) | comments, media_files | 앱 전문가 › 검토 | ⬜ 다음 작업 | 음성 파일 보관 기간 |
| 주문 상태 관리 | 상태 전이표 + (예정) `POST /orders/:id/review/start·finish`, `/orders/:id/complete` | orders, order_status_history | 앱 주문 상세 | 🟡 표만 | 피드백 기한, 자동 취소 · 완료 |
| 파일 7일 만료 · 삭제 | (예정) 예약 작업 `POST /internal/jobs/expire-media` | media_files, app_settings | 관리자 › 삭제 실패 | ⬜ 다음 작업 | 버킷 Soft Delete 기간 |
| 정산 | (예정) `GET /settlements`, `/settlements/:id` | settlements, fee_policies, payout_accounts | 앱 전문가 › 정산 | ⬜ | 수수료율, 정산 주기 · 시점 |
| 관리자 기본 | `GET /admin/experts`, `POST /admin/experts/:id/approve·reject` 외 (예정) users · orders · payments · settlements · reports · audit-logs · media/deletion-failures | audit_logs 외 전부 | 관리자 웹 | 🟡 전문가 검토만 | — |
| 신고 | (예정) `POST /reports`, `/admin/reports` | reports | 앱 신고, 관리자 › 신고 | ⬜ | — |
| 기본 푸시 | (예정) `POST /devices` + 상태 변경 때 발송 | devices | 앱 알림 권한 | ⬜ | Firebase 앱 등록(앱 ID 확정 뒤) |

후순위(기획서 17장): 추천 · AI 분석 · 자동 채점 · 랭킹 · 커뮤니티 · 화상 통화 · 실시간 채팅 · 구독 · 통계. 넣지 않는다.

## 5. 백엔드 구조 (`backend/api`)

```text
src/
  index.ts            서버 시작(환경 변수 → createApp)
  app.ts              Hono 앱 조립: 오류 처리 · 모듈별 라우트 등록 순서
  lib/
    db/               migrate · pool · Db 타입
    errors.ts         ApiError
    http.ts           공통 응답 · 입력 검증(readBody · UUID · limit/cursor)
    firebase.ts       ID 토큰 확인(firebase-admin)
    storage.ts        (예정) 파일 저장소 인터페이스 — GCS 구현 · 테스트용 가짜
  modules/
    auth/             토큰 확인 미들웨어 · /auth/me
    users/            사용자 찾기 · 만들기
    categories/
    experts/          전문가 프로필 · 공개 목록
    services/         전문가 서비스(가격)
    orders/           주문 · 상태 전이표
    payments/         (자리만) 토스 결제 — 다른 PC 작업과 겹치지 않게 비워 둠
    uploads/          (예정) presign · complete · media access
    submissions/      (예정)
    comments/         (예정)
    admin/            관리자 API
    jobs/             (예정) 만료 파일 정리 등 예약 작업
tests/                PGlite(PC 안 Postgres) + 가짜 토큰 · 가짜 저장소
```

모듈마다 `service.ts`(DB · 규칙)와 `routes.ts`(입력 검증 · HTTP)를 나눈다. 라우트는 `app.ts`가 정한 순서로 등록한다
(`/experts/profile`이 `/experts/:id`보다 먼저).

## 6. 화면 목록

### 모바일 앱 (`apps/mobile`, 한 앱에서 사용자 · 전문가 역할 전환)

| 구분 | 화면 | 경로(가안) | 쓰는 API |
| --- | --- | --- | --- |
| 공통 | 시작 · 로그인 | `/login` | Firebase Auth, `/auth/me` |
| 공통 | 내 정보 · 역할 전환 | `/me` | `/auth/me` |
| 사용자 | 홈(카테고리) | `/` | `/categories` |
| 사용자 | 전문가 목록 | `/experts?category=` | `/experts` |
| 사용자 | 전문가 상세 · 서비스 | `/experts/:id` | `/experts/:id`, `/experts/:id/services` |
| 사용자 | 주문 · 결제 | `/orders/new?service=` | `/orders`, `/payments/*` |
| 사용자 | 내 주문 목록 · 상세 | `/orders`, `/orders/:id` | `/orders` |
| 사용자 | 결과물 제출 | `/orders/:id/submit` | `/uploads/*`, `/orders/:id/submissions` |
| 사용자 | 피드백 보기(재생 · 위치 강조) | `/submissions/:id` | `/submissions/:id`, `/comments`, `/media/:id/access` |
| 전문가 | 프로필 · 분야 · 증빙 | `/expert/profile` | `/experts/profile` |
| 전문가 | 서비스 관리 | `/expert/services` | `/expert-services` |
| 전문가 | 받은 주문 | `/expert/orders` | `/orders?role=expert` |
| 전문가 | 제출물 검토 · 코멘트 · 음성 | `/expert/review/:submissionId` | `/submissions/*`, `/comments/*`, `/uploads/*` |
| 전문가 | 정산 내역 | `/expert/settlements` | `/settlements` |

### 사용자 웹 (`apps/web`)

모바일 사용자 화면과 같은 흐름을 웹으로: 홈 · 로그인 · 전문가 목록 · 전문가 상세 · 주문 · 결제 · 내 주문 · 제출 · 피드백 보기.
라우팅은 해시(`#/experts/:id`) — Hosting에 따로 설정이 필요 없다. 정책 페이지(약관 · 개인정보 · 환불)도 여기에 둔다.

### 관리자 웹 (`apps/admin`, 관리자 역할만)

| 화면 | 경로 | API |
| --- | --- | --- |
| 로그인 | `#/login` | Firebase Auth, `/auth/me`(admin 역할 확인) |
| 전문가 검토 | `#/experts` | `/admin/experts`, approve · reject |
| 사용자 | `#/users` | `/admin/users` |
| 주문 · 결제 · 환불 | `#/orders`, `#/payments` | `/admin/orders`, `/admin/payments` |
| 정산 | `#/settlements` | `/admin/settlements` |
| 신고 | `#/reports` | `/admin/reports` |
| 파일 삭제 실패 | `#/media-failures` | `/admin/media/deletion-failures` |
| 카테고리 | `#/categories` | (예정) `/admin/categories` |
| 작업 기록 | `#/audit-logs` | `/admin/audit-logs` |

## 7. 남은 일 × 20일 일정

| 일정(기획서 18장) | 내용 | 지금 |
| --- | --- | --- |
| 1~3일 기반 구축 | 저장소 · DB 스키마 · 백엔드 뼈대 · 웹 · 앱 뼈대 · 워크스페이스 | ✅ |
| 4~6일 인증 · 데이터 구조 | 토큰 확인 · 사용자 · 역할 · 마이그레이션 | ✅ 서버 / ⬜ 클라이언트 로그인 |
| 7~9일 전문가 시스템 | 프로필 · 검토 · 서비스 · 공개 목록 | ✅ 서버 / ⬜ 화면 · 증빙 |
| 10~12일 주문 · 파일 | 주문 ✅, 업로드 · 제출 · 파일 보기 ⬜ | 진행 중 |
| 13~15일 피드백 | 코멘트 · 음성 · 검토 시작/완료 · 피드백 화면 | ⬜ |
| 16~17일 결제 · 운영 | 토스 테스트 결제 · 정산 행 · 관리자 화면 · 만료 작업 · 푸시 | ⬜ (결제는 다른 PC) |
| 18~19일 검증 | 통합 테스트 · 보안 점검 · 실제 기기 | ⬜ |
| 20일 통합 · 정리 | dev 배포 · 문서 | ⬜ |

## 8. 정해야 할 것

| 항목 | 막히는 일 |
| --- | --- |
| GCP 결제 계정 연결 | Cloud SQL · 버킷 · Cloud Run 배포 전부 |
| 서비스 이름(레슨노트) · 앱 패키지 ID(가안 `kr.lessonnote.app`) | Firebase 앱 등록, 스토어 등록, 푸시 |
| 로그인 방식(이메일 · Google · Apple · 카카오/네이버) | 앱 · 웹 로그인 화면 |
| 전문가 수락 단계(assignments) 필요 여부 | 주문 상태 · 테이블 |
| 재제출 횟수 · 완료 후 수정 요청 | 제출 · 상태 전이 |
| 피드백 기한 · 미응답 자동 취소 · 자동 완료 | 예약 작업 · 상태 전이 |
| 환불 조건 · 기한 | 환불 요청 상태 전이 · 관리자 화면 |
| 파일 최대 용량 · 확장자, 음성 파일 보관 기간 | 업로드 검증(`app_settings`) |
| 수수료율 · 정산 주기 · 정산 가능 시점 | 정산 행 만들기 |
| PG 중개형 결제 · 앱 내 디지털 결제 정책 | 결제 · 앱 출시 |
| Hosting 사이트 이름(가안 `project-masters-dev`, `project-masters-dev-admin`) | 웹 배포 |
| 전문가 인증 기준 | 증빙 검토 화면 |
