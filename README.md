# tutti (뚜띠)

전문가 피드백 플랫폼. 사용자가 결과물(오디오·영상·이미지·문서)을 제출하면 해당 분야 전문가가 시간·위치를 짚어 텍스트/음성 피드백을 남깁니다.

- 기준 기획서: [docs/planning/tutti-mvp-plan.md](docs/planning/tutti-mvp-plan.md)
- MVP 전체 구조(기능 지도 · 화면 · 남은 일): [docs/architecture/mvp-structure.md](docs/architecture/mvp-structure.md)
- Firebase / GCP 설정: [docs/architecture/firebase-setup.md](docs/architecture/firebase-setup.md)
- 개발 지침(Claude 포함): [CLAUDE.md](CLAUDE.md)

## 저장소 구조

```text
apps/mobile      Flutter 앱 (iOS/Android)
apps/web         사용자 웹 (HTML/CSS/Vanilla JS, Firebase Hosting)
apps/admin       관리자 웹 (HTML/CSS/Vanilla JS, 웹과 같은 사이트의 /admin)
backend/api      Cloud Run API (Node.js + TypeScript + Hono)
database/migrations  PostgreSQL 마이그레이션 (Cloud SQL)
docs/            planning / architecture / api / policies
scripts/         개발·배포 스크립트
```

각 앱/백엔드 프로젝트 파일은 해당 도구의 공식 초기화 절차(`flutter create`, `npm init` 등)로 생성합니다. 아직 생성 전입니다.

## 상태

1~3일차(기반 구축) 진행 중.
