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

## 보고 형식
변경 파일 / 구현 기능 / 실행한 테스트와 결과 / 미완료 사항 / 확인 필요한 정책 / 다음 작업
