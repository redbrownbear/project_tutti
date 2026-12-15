# tutti 개발 지침

기준 문서는 `docs/planning/tutti-mvp-plan.md`이다. 충돌 시 사용자의 최신 지시가 우선한다.

## 원칙
- 기술 스택(Flutter / Vanilla JS 웹 / Node+TS+Hono on Cloud Run / Cloud SQL PostgreSQL / GCS / Firebase Auth·FCM / Toss Payments)을 사용자 승인 없이 바꾸지 않는다.
- 요청하지 않은 기능(랭킹·점수·게이미피케이션 등)을 추가하지 않는다.
- 구현 전에 데이터 구조와 API 관계를 먼저 검토한다.
- 클라이언트는 DB에 직접 접근하지 않는다. 모든 권한 검증은 서버에서 Firebase ID Token 검증 후 수행한다.
- 결제·정산은 서버에서 금액 검증, 웹훅 검증, 멱등 처리를 한다.
- 파일 원본은 GCS 비공개 버킷, 메타데이터는 PostgreSQL. 만료(API 접근 차단)와 실제 삭제(스케줄 작업)를 분리한다.
- 피드백은 공통 구조(`target_type`: time / position / general)를 유지하고 카테고리별 별도 시스템을 만들지 않는다.
- 미확정 정책(기획서 19장)은 하드코딩하지 않고 설정값으로 두며, 구현에 영향이 생기면 사용자에게 묻는다.
- 테스트 없이 완료라고 보고하지 않는다. 실행하지 않은 테스트를 통과했다고 하지 않는다.

## 브랜치
- 브랜치는 둘뿐이다: `main` = 개발(DEV, project-masters-dev에 자동 배포), `live` = 운영(LIVE, project-masters-live에 배포).
- 모든 작업은 main에 바로 커밋하고 push한다(도구가 제안하는 claude/* 같은 브랜치 이름도 쓰지 않는다).
- live에는 코드를 직접 커밋하지 않는다. main을 병합만 한다. 병합 · push는 매번 사용자 허락을 받은 뒤에만 한다.
- LIVE에 손대는 모든 작업(배포, 설정, 데이터, 콘솔)은 하기 전에 사용자에게 알린다.
- 그 밖의 브랜치가 정말 필요하면 만들기 전에 사용자에게 먼저 묻는다.

## 환경(DEV / LIVE)
- 자세한 내용은 `docs/architecture/environments.md`. 개발은 DEV(dev.lesson-link.co)에서만 하고, LIVE(lesson-link.co)는 공개 전까지 '준비 중'으로 닫아 둔다.
- LIVE DB는 빈 상태로 시작한다. DEV에서 옮기는 것은 관리자 공용 데이터(분야 · FAQ · 정책값 · 수수료 정책 · 학교 · 일정 · 콩쿠르 출처)뿐이고 `/jobs/shared-data`로 한다. 사용자 · 주문 · 결제는 옮기지 않는다.
- 환경별 값은 코드에 분기로 넣지 않는다: 웹은 `scripts/hosting-env.mjs`, 서버는 Cloud Run 환경 변수 · Secret, 앱은 `APP_ENV` dart-define.

## 커밋 메시지
- 첫 줄은 `[브랜치] YYYYMMDD 내용` — 날짜는 한국 시간. 예: `[main] 20261206 백엔드 뼈대 추가`
- 한 커밋에는 한 가지 변경만 담고, 성격이 다른 변경은 커밋을 나눈다.
- 이미 push한 커밋 메시지는 고치지 않는다.

## 보고 형식
변경 파일 / 구현 기능 / 실행한 테스트와 결과 / 미완료 사항 / 확인 필요한 정책 / 다음 작업
