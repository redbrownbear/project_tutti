# tutti (뚜띠) — 전문가 피드백 플랫폼 1차 통합 기획서

**문서 목적:** 신규 Claude 프로젝트의 개발 기준 문서
**서비스명:** tutti (뚜띠)
**개발 목표:** 20일 내 MVP 구축
**서비스 범위:** 국내 우선 출시
**개발 방식:** Claude 중심 구현, 기획·아키텍처 검토 및 테스트 병행

## 1. 서비스 개요
tutti는 사용자가 자신의 작업물이나 결과물을 제출하면, 해당 분야의 전문가가 검토하고 구체적인 피드백을 제공하는 전문가 피드백 플랫폼이다. 음악에 한정하지 않고 다양한 분야에서 전문가와 사용자를 연결한다. 전문가는 결과물을 검토한 뒤 시간이나 위치 등 구체적인 지점을 지정하여 의견을 남길 수 있다. 단순한 상담이나 질문·답변 서비스가 아니라 실제 결과물을 중심으로 피드백과 개선 과정을 기록하는 서비스를 지향한다.

핵심 가치: 결과물 중심의 피드백 / 특정 구간이나 위치를 지정하는 상세 피드백 / 텍스트 및 음성 피드백 / 전문가와 사용자의 지속적인 관계 형성 / 과거 제출물과 피드백 기록 관리 / 분야와 관계없이 공통된 피드백 시스템

초기 지원 분야: 음악(보컬, 악기 연주, 작곡), 운동(헬스, 필라테스, 요가, 골프, 스포츠), 스피치(아나운싱, 발표, 발성, 말하기), 취미(그림, 공예, 사진, 요리), 웹툰(콘티, 작화, 연출, 스토리), 연기(연기, 독백, 오디션, 보이스). 향후 디자인, 글쓰기, 개발, 외국어 등으로 확장.

중요: 분야별로 별도의 피드백 엔진이나 데이터 구조를 만들지 않는다. 공통 제출물과 피드백 구조를 사용하고 카테고리 및 미디어 유형에 따라 기능을 설정한다.

## 2. 사용자 및 권한
하나의 계정에서 일반 사용자와 전문가 역할을 모두 사용할 수 있도록 설계한다.
- 일반 사용자: 전문가 검색, 프로필 확인, 서비스 및 가격 확인, 전문가 선택 및 결제, 결과물 제출, 피드백 확인, 과거 제출물 및 피드백 기록 확인
- 전문가: 프로필 관리, 전문 분야 등록, 서비스 및 가격 설정, 사용자 연결 관리, 피드백 요청 확인, 제출물 검토, 구간별·위치별 코멘트, 음성 피드백, 완료 작업 관리, 정산 내역 확인
- 관리자: 사용자 관리, 전문가 승인 및 검증, 카테고리 관리, 신고 및 제재, 주문 및 결제 관리, 환불 관리, 정산 관리, 수수료 정책 관리, 운영 로그 및 감사 기록 확인

## 3. 주요 서비스 흐름
- 사용자: 회원가입/로그인 → 카테고리 선택 → 전문가 검색 → 프로필 확인 → 서비스 선택 → 결제 → 결과물 제출 → 피드백 대기 → 피드백 확인 → 과거 기록 확인
- 전문가: 회원가입/로그인 → 프로필 작성 → 전문 분야 및 경력 등록 → 관리자 검증 → 서비스 및 가격 등록 → 요청 확인 → 제출물 검토 → 피드백 작성 → 피드백 제출 및 주문 완료 → 정산 가능 금액 확인
- 거래: 중개형 구조. 전문가가 서비스와 가격 등록, 사용자가 선택·결제 후 제출, 전문가 피드백, 완료 조건 충족 시 주문 완료, 전문가 정산 금액 발생, 플랫폼 수수료 차감. 결제금 보관 및 지급 방식은 PG 계약과 정산 구조에 따라 확정하며 플랫폼이 임의로 자금을 보관하거나 지급할 수 있다고 가정하지 않는다.

## 4. 제출물 및 피드백 시스템
제출물 유형: Audio(시간 구간별 코멘트), Video(시간 구간별 코멘트), Image(위치별 코멘트), Document(일반 코멘트), Other(일반 코멘트). MVP에서는 지원 파일 형식과 용량을 제한한다.
- 오디오/비디오: 재생, 위치 이동, 진행률, 특정 시간 코멘트 등록, 코멘트 선택 시 해당 시간으로 이동, 텍스트·음성 피드백
- 이미지: 표시, 특정 위치 코멘트, 선택 시 위치 강조, 텍스트·음성 피드백. 위치는 정규화 좌표(x, y) 사용
- 문서/기타: 업로드, 다운로드/미리보기, 일반 텍스트·음성 피드백. 페이지별 주석은 MVP 제외
- 공통 코멘트 구조: target_type = time | position | general. 필드 예시: id, submission_id, expert_id, target_type, at_ms, position_x, position_y, body, voice_file_id, created_at

## 5. 파일 보관 및 삭제 정책
- 제출 파일은 업로드 시점부터 7일간 보관, 이후 접근 차단 및 실제 삭제. 설정값으로 관리.
  - 보완(2026-12-29, 사용자 확인 대기): 주문에 낸 파일은 주문이 진행 중인 동안 지우지 않고, 주문이 끝난 날(완료 · 취소 · 환불)부터 보관 일수를 센다. 수락 기한 3일 + 작성 기한 5일이 보관 7일보다 길어 선생님이 코멘트를 쓰기 전에 영상이 지워질 수 있었기 때문이다. 주문에 내지 않은 파일은 그대로 올린 날부터 센다.
- 원본은 Google Cloud Storage(비공개 버킷, Signed URL), 메타데이터만 PostgreSQL. 필드 예시: id, owner_id, storage_path, file_type, mime_type, file_size, uploaded_at, expires_at, status, deleted_at
- 삭제 처리: 업로드 시 expires_at 설정 → API는 만료 파일 접근 거부 → Cloud Scheduler가 주기적 확인 → Cloud Run 작업이 Storage 객체 삭제 → DB 상태 삭제 완료로 변경 → 삭제 시각 기록 → 실패 시 재시도 → 반복 실패는 관리자 화면에 노출
- Lifecycle 정책만으로 구현하지 않는다. Soft Delete 설정 확인.
- 파일 삭제 후에도 주문, 결제, 정산, 거래 이력, 감사 로그, 운영 기록은 보존. 원본 삭제 후 재생 불가를 사용자에게 안내.

## 6. 전문가 신뢰 및 검증
입력 경력을 무조건 사실로 간주하지 않는다. 기본 프로필 / 직접 입력 경력 / 증빙 자료 / 관리자 확인 상태 / 검증 완료 여부를 구분. 관리자가 승인·반려. 미검증 정보를 검증 완료로 표시하지 않는다. 분야별 검증 기준은 정책으로 확장 가능하게.

## 7. 주문 및 환불
주문 상태 예시: pending_payment, paid, waiting_submission, submitted, in_review, feedback_completed, completed, cancelled, refund_requested, refunded. 상태 전이 규칙을 서버에서 검증.
환불 고려: 미제출, 전문가 기한 초과, 작업 시작 전/후 취소, 서비스 불일치, 주관적 불만. 단순 불만족으로 자동 환불하지 않는다. 조건과 기한은 운영 정책 및 법률 검토 후 확정.

## 8. 결제 및 정산
토스페이먼츠 우선 검토, 초기 테스트 모드, 실결제는 계약·심사 이후. 서버가 금액과 주문 검증, 클라이언트 금액 불신, 승인·취소·환불은 서버 처리, 웹훅 서명 검증 및 중복 안전. 정산: 주문 금액, 플랫폼 수수료, 지급 예정 금액, 지급 가능 시점, 지급 완료 상태, 실패 사유. 플랫폼 직접 지급을 가정하지 않는다.

## 9. 앱스토어 및 플랫폼 정책
앱 내 디지털 결제 정책을 Apple, Google 각각 사전 확인. 웹 결제를 앱에서 그대로 쓸 수 있다고 가정하지 않는다. 결제 모듈은 플랫폼별로 교체·분기 가능하게 추상화. 출시가 어려우면 내부 테스트 및 웹 검증 우선.

## 10. 기술 스택 (사용자 승인 없이 교체 금지)
- 모바일: Flutter, Dart, Firebase Authentication, Firebase Cloud Messaging (단일 코드베이스)
- 웹: HTML, CSS, Vanilla JavaScript, Firebase Hosting (프레임워크 미추가)
- 관리자 웹: HTML, CSS, Vanilla JavaScript, 별도 경로, 권한 및 경로 분리
- 백엔드: Google Cloud Run, Node.js, TypeScript, Hono, REST API
- DB: PostgreSQL (Cloud SQL). 클라이언트 직접 접근 금지
- 파일: Google Cloud Storage, Private Bucket, Signed URL
- 인증: Firebase Authentication, ID Token 백엔드 검증. 클라이언트 전달 사용자 ID만으로 권한 판단 금지
- 알림/백그라운드: FCM, Cloud Scheduler, Cloud Run, 필요 시 Cloud Tasks
- 결제: Toss Payments (테스트 모드)

## 11. 디렉터리 구조
apps/mobile, apps/web, apps/admin, backend/api(src, tests, package.json), database/migrations, docs(planning, architecture, api, policies), scripts, .gitignore, README.md. 실제 Flutter/Node 프로젝트는 공식 초기화 절차로 생성.

## 12. 데이터베이스 초안
users, user_roles / categories(계층형) / expert_profiles, expert_categories, expert_verifications, expert_services / user_expert_links / orders, assignments, submissions / media_files, comments / payments, payment_events, settlements, payout_accounts, fee_policies / devices, reports, audit_logs. 마이그레이션 전 관계와 제약 검토.

## 13. API 설계 초안 (REST, OpenAPI)
- 인증: POST /auth/verify, GET /auth/me
- 카테고리: GET /categories, GET /categories/:id
- 전문가: GET /experts, GET /experts/:id, POST /experts/profile, PATCH /experts/profile
- 전문가 서비스: GET /experts/:id/services, POST /expert-services, PATCH /expert-services/:id
- 주문: POST /orders, GET /orders, GET /orders/:id, POST /orders/:id/cancel
- 제출물: POST /orders/:id/submissions, GET /submissions/:id
- 파일: POST /uploads/presign, POST /uploads/complete, GET /media/:id/access
- 피드백: POST /submissions/:id/comments, GET /submissions/:id/comments, PATCH /comments/:id, DELETE /comments/:id
- 결제: POST /payments/prepare, POST /payments/confirm, POST /payments/webhook
- 정산: GET /settlements, GET /settlements/:id
- 신고: POST /reports
- 관리자: /admin/users, /admin/experts, /admin/orders, /admin/payments, /admin/settlements, /admin/reports, /admin/audit-logs

## 14. 보안 및 개인정보
ID Token 서버 검증, 사용자별 접근 권한 검증, 전문가/일반 권한 구분, 관리자 별도 검증, Private Storage, Signed URL 만료 제한, 확장자 및 MIME 검증, 용량 제한, 결제 금액 서버 검증, 웹훅 검증, 중복 처리 방지, API 요청 제한, 관리자 감사 로그, DB 백업 및 복구, 비밀키·환경변수 분리. 개인정보 처리방침·이용약관·환불 정책은 별도 준비.

## 15. 관리자 기능 (MVP 최소)
사용자 조회·상태 관리, 전문가 조회·승인·반려, 카테고리 관리, 전문가 서비스 조회, 주문 조회, 결제·환불 상태, 정산 상태, 신고 처리, 파일 삭제 실패 내역, 관리자 작업 로그.

## 16. 수익 구조
거래 수수료. 수수료율과 정산 주기는 운영 및 PG 계약 이후 확정.

## 17. MVP 범위
필수: 회원가입/로그인, 사용자·전문가 역할, 전문가 프로필, 카테고리, 전문가 검색·상세, 서비스 등록·가격, 주문 생성, 결제 테스트, 파일 업로드, 오디오·영상·이미지 제출, 텍스트 피드백, 시간별·위치별 코멘트, 음성 피드백, 주문 상태 관리, 파일 7일 만료·삭제, 관리자 기본 기능, 기본 푸시.
후순위: 추천 알고리즘, AI 분석, 자동 채점, 랭킹·점수, 커뮤니티, 화상 통화, 실시간 채팅, 구독제, 복잡한 통계, 분야별 분석 도구. 게이미피케이션은 임의로 추가하지 않는다.

## 18. 20일 일정
1~3일 기반 구축 / 4~6일 인증 및 데이터 구조 / 7~9일 전문가 시스템 / 10~12일 주문 및 파일 / 13~15일 피드백 / 16~17일 결제 및 운영 / 18~19일 검증 / 20일 통합 및 정리. 목표는 내부 테스트 가능한 MVP.

## 19. 미확정 사항 (임의 확정 금지, 필요 시 사용자에게 질문)
1. 피드백 완료 기한 2. 미응답 시 자동 취소·환불 조건 3. 재제출 횟수와 조건 4. 완료 후 수정 요청 가능 여부 5. 음성 피드백 파일 보관 기간 6. 정산 방식 및 지급 주기 7. PG 중개형 결제 지원 여부 8. 앱 내 디지털 결제 정책 9. 파일 최대 용량 및 확장자 10. 전문가 인증 기준 11. 수수료율 12. 주문 완료 및 정산 가능 시점.
원칙: 확정되지 않은 정책을 코드에 하드코딩하지 않는다.

## 20. Claude 개발 지침
CLAUDE.md 참조. 우선순위: 핵심 데이터 구조 → 인증·권한 → 전문가-사용자 연결 → 주문·제출물 → 피드백 → 결제 → 파일 만료·삭제 → 관리자 → UI·부가 기능.
