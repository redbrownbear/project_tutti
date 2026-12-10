# web v4 시안 ↔ 현재 코드 갭 분석

- 시안: 공유 아티팩트 「레슨링크 프로젝트」 `mock/web_v4.html` (2815줄, 제목 "LessonLink · 웹 시안 v4 (앱 v12 반영)")
- 시안 구조: web v3 본체 → `웹 v2` 패치(앱 v9 라벨 54개 `W2FIX` + 추가분 A~G `W2EXT`) → **`웹 v4` 패치 3블록**(1/3 홈 · 2/3 수강생 · 3/3 선생님) + 오른쪽 라벨 `W4FIX` **30개**("앱 v12(태환 v11 복사본)에서 바뀐 것"). 이 문서는 v4 라벨 30개가 기준이다. (인덱스 설명의 "29개"와 실제 라벨 수 30이 1개 다름 — 30번째 「사전 컨택 구역 삭제」는 '빼기' 항목이라 그렇게 센 듯.)
- 시안 기준일: `W4T = 2026-12-10`
- 코드 기준: `/home/user/project_tutti` main `8aa862a` (2026-12-10), 마이그레이션 0001~0019
- 판정: **DONE** 있음 · **PARTIAL** 일부 · **MISSING** 없음. "BE"=백엔드/DB 변경 필요, "WEB"=웹만.

---

## 0. 한눈에 보기

| # | 라벨 (시안 문구) | 판정 | BE 필요? |
|---|---|---|---|
| 1 | 큰 분류 5개 | PARTIAL | 데이터(마이그레이션) |
| 2 | 국악 장르 | MISSING | 데이터 + 분류 단계 결정 |
| 3 | 「전공 레슨」 하나로 | MISSING | 선생님 목표 태그 필요 |
| 4 | 홈 큐레이션 줄 | MISSING | 집계 · 필터 API |
| 5 | 맞춤 추천 3문항 | MISSING | 추천 정렬 API |
| 6 | 필터 막대 · 찜 | PARTIAL | 정렬 2종 · 지역 · 찜 필터 |
| 7 | 새로 합류한 선생님 노출 | MISSING | 승인일 · 필터 |
| 8 | 서비스 안내 3종 | PARTIAL | 거의 WEB |
| 9 | 커리큘럼 | MISSING | 컬럼 추가 |
| 10 | 수업하는 나이 | MISSING | 컬럼 추가 |
| 11 | 취미 카드 · 취미 코멘트 가격 | MISSING | 컬럼 · 가격 정책 |
| 12 | 누적 코멘트 | PARTIAL | WEB(문구) |
| 13 | 실용음악 편곡 · 작곡 악보 판매 | PARTIAL | `comment_notes` 확장 |
| 14 | 유튜브 링크 먼저 | MISSING | submissions 스키마 |
| 15 | 한 영상에 한 곡 | PARTIAL | WEB(안내) + 기존 보완 요청 재사용 |
| 16 | 온라인 레슨 다시 | PARTIAL | 가능 시간(슬롯) API |
| 17 | 레슨 취소 3일 규칙 | PARTIAL | 정책값 · 취소 사유 |
| 18 | 온라인 레슨 입장 · 미리 볼 자료 | PARTIAL | 레슨 자료 업로드 |
| 19 | 레슨 기간 종료 안내 | MISSING | **새 개념(정기 레슨 기간)** |
| 20 | 코멘트 보완 요청 (학생) | MISSING | 새 테이블 · 상태 |
| 21 | 같은 곡 재신청 10% | MISSING | 할인 · 정산 |
| 22 | 공통 로그인 · 구글 | PARTIAL | 구글(Firebase) · 14세 미만 |
| 23 | 로그아웃 · 탈퇴 | PARTIAL | 정산 미지급 검사 · 파일 삭제 |
| 24 | 사전 컨택 구역 삭제 | DONE(해당 없음) | — |
| 25 | 클래시카서울 쿠폰 → 예약 링크 | MISSING | 쿠폰 기능 전체 없음 |
| 26 | 학생 보완 요청 · 보완 도착 (선생님) | PARTIAL | #20과 같음 |
| 27 | 마감 하루 미루기 | MISSING | 컬럼 · API |
| 28 | 레슨 달력 하나 | MISSING | 겹침 검사 · 외부 일정 · 일괄 변경 |
| 29 | 내 정보: 커리큘럼 · 나이 · 취미 카드 | MISSING | #9 #10 #11 + 카드 순서 · 학교 상태 |
| 30 | 상품: 온라인 레슨 가격 · 내 악보 판매 | PARTIAL | 1천 원 단위 검증 · #13 |

DONE 1 · PARTIAL 13 · MISSING 16.

---

## 1. 홈 · 검색 (웹 v4 1/3)

### #1 큰 분류 5개 — PARTIAL
- 시안: 큰 분류를 **음악 · 체육 · 아나운서 · 연기 · 입시컨설팅** 순서 5개로(`W2CATS=['music','sport','ann','act','consult']`). **무용 · CEO 빠짐.** 입시컨설팅은 새로 생김, 오픈예정: "입시컨설팅은 오픈예정이에요. 학교 · 전형 · 포트폴리오를 전문 컨설턴트에게 봐 달라고 할 수 있게 준비하고 있어요." 음악 말고는 `오픈예정` 표시.
- 코드: `database/migrations/0004_categories_from_mock.sql`가 6개(음악 · 연기 · 무용 · 아나운서·방송 · 체육 · CEO·발표)를 넣고 `is_open`으로 오픈예정 처리. 관리자 분류 편집 `backend/api/src/modules/ops/routes.ts:179-225` (`/admin/categories`), 오픈 알림 `open_waitlist`(0017).
- 할 일 (BE 데이터): 새 마이그레이션 — `dance`, `ceo`(+하위) `is_active=false`; `consult`(입시컨설팅) 추가 `is_open=false`; `sort_order` 음악1 · 체육2 · 아나운서3 · 연기4 · 입시컨설팅5. 운영에서 관리자 화면으로도 가능하지만 시드 맞추는 게 안전. 입시컨설팅 하위 분야는 시안에 없음 → **확인 필요**.
- WEB: `apps/web/js/pages/home.js`의 장르 탭이 지금 최상위 분류를 그대로 그림 → 큰 분류 바(`w2cat`)로 바꾸기.

### #2 국악 장르 — MISSING
- 시안: 음악 안 장르 탭 **클래식 · 실용음악 · 국악**. 국악 탭 악기 `가야금 · 해금 · 대금 · 판소리`, 전체 목록(계열별) `현악: 가야금 · 거문고 · 해금 · 아쟁 / 관악: 대금 · 피리 · 단소 / 성악: 판소리 · 민요 · 정가 / 타악: 장구 · 북`. 국악 목표는 `전공 레슨 · 취미`.
- 코드: 분류는 2단계(부모 · 자식)뿐. 음악 아래 바로 `music-piano · voice · violin · cello` 4개(0004). **클래식/실용음악 장르 단계 자체가 없음**(v2 시안의 클래식 23 · 실용 14 악기도 아직 미반영). 국악 0건(`grep 국악` 결과 없음).
- 할 일 (BE): 분류 3단계(큰 분류 → 장르 → 악기)를 어떻게 둘지 결정 필요.
  - 안 A: `categories`는 그대로 2단계 + 하위 분류에 `genre text`(cl · pr · gk) 컬럼. 단순, 검색 API에 `genre` 필터만 추가.
  - 안 B: `parent_id`로 3단계 트리. 범용이지만 `listCategories`·관리자 화면·검색(하위 포함) 모두 수정.
  - 어느 쪽이든 클래식 23 · 실용 14 · 국악 13 악기 시드 마이그레이션.
- **사용자 확인 필요**: 분류 단계 설계(A/B).

### #3 「전공 레슨」 하나로 — MISSING
- 시안: 목표 칩을 `입시 · 콩쿠르 · 연주회 준비` → **`전공 레슨` · `취미`** 2개로(클래식 · 실용 · 국악 모두). 매칭: 선생님 태그에 `입시|콩쿠르|연주회|오디션|공연` 중 하나가 있으면 전공 레슨(`W4MAJ`).
- 코드: 선생님 쪽 목표/태그 필드가 없음. `student_profiles.goals`(0012)는 수강생 자기 목표. 검색 필터에 goal 없음(`experts/routes.ts:70-77`).
- 할 일 (BE): `expert_profiles.lesson_goals text[]`(값: `major`, `hobby`) 또는 태그 테이블 + 검색 필터 `goal=major|hobby`. 수강생 `student_profiles.goals` 값 목록도 2개로 맞출지 결정. 선생님 가입/내 정보에서 고르는 UI(WEB).

### #4 홈 큐레이션 줄 — MISSING
- 시안: 장르 탭 아래 가로 스크롤 줄 5개, 줄마다 최대 12명 + 「N명 모두」 + 「줄 숨기기」(숨긴 줄은 "숨긴 줄 N개 · 다시 보기"):
  1. `입시 · 콩쿠르 · 유학 준비` — 전공 태그 또는 해외 음대 경력(줄리아드 · 쾰른 등 정규식)
  2. `새로 합류한 선생님` — "첫 코멘트를 기다려요 · 순서가 매일 바뀌어요" (#7)
  3. `대면 레슨도 가능해요` — 대면 가격 · 장소 있는 선생님
  4. `후기가 많은 선생님` — "수강생 후기 100개 이상"
  5. `초보자에게 잘 맞는 선생님` — 취미 태그. 맞춤 추천에서 전공을 고르면 이 줄은 빠짐
  - 카드: 사진 · 이름 · 역할(출강 학교 + 직함 또는 "피아노 연주자") · `★ 4.9 · 후기 N` / 후기 없으면 `첫 후기 전`.
- 코드: 없음. `GET /experts`(`experts/routes.ts:101`)는 단일 목록 + 정렬 5종.
- 할 일 (BE): `GET /experts`에 `segment=major|new|offline|loved|beginner` 필터 추가(또는 `GET /home/curation` 한 번에 5줄). "후기 100개" 기준은 **설정값**(`home_loved_min_reviews`)으로. "해외 음대" 판정은 학교 마스터 `schools.region='overseas'` + `expert_schools`로 가능(정규식 대신). 줄 숨기기는 클라이언트 localStorage로 충분(WEB).

### #5 맞춤 추천 3문항 — MISSING
- 시안: "맞춤 추천 받기 · 단계 · 곡 · 방식 · 모두 선택 · 1분이면 돼요" 버튼 → 모달 3문항(모두 선택 사항):
  1. 단계: `전공생 · 현역` / `전공 준비 중` / `취미로 배워요`
  2. 곡: 자유 입력 30자 "예) 쇼팽 발라드 1번" — "그 작곡가를 많이 지도한 선생님이 먼저 보여요"
  3. 방식(복수): `악보 코멘트만` / `온라인 레슨도` / `대면 레슨도`
  - 적용 후 배너 "맞춤 추천 중 · …" + 「다시 고르기」「해제」. 줄과 목록이 점수순 정렬(단계 일치 +40/불일치 −20, 방식 일치 +20/불일치 −30, 작곡가 일치 +30, + 평점). 대면만 고르면 대면 가능 선생님만 남김.
- 코드: 없음.
- 할 일 (BE): `GET /experts?fit.level=&fit.piece=&fit.modes=` → 서버에서 점수 정렬. "작곡가를 많이 지도" 데이터 원천이 필요: 주문 곡명(`service_snapshot`/신청 곡명) 에서 작곡가 추출 집계 테이블(`expert_repertoire(expert_id, composer, count)`) 또는 선생님이 직접 적는 레퍼토리. 시안은 해시로 가짜 생성 → **데이터 원천 확인 필요**. 가중치(40/20/30)는 하드코딩 말고 설정값 또는 서버 상수로 문서화.
- 비로그인 사용 가능해야 함(퀴즈 결과는 세션/로컬 저장, 로그인 시 `student_profiles`에 저장할지 결정).

### #6 필터 막대 · 찜 — PARTIAL
- 시안: 목록 바로 위 한 줄 `w4bar`: ① `대면 지역 전체` 셀렉트(선생님 대면 장소 목록) ② 정렬 6종 `추천순 · 평점 높은 순 · 후기 많은 순 · 회신 빠른 순 · 가격 낮은 순 · 가격 높은 순` ③ `♡ 찜 N` 토글(찜한 선생님만) ④ `조건 지우기`.
- 코드: `apps/web/js/pages/home.js:48` 정렬 `최신 등록 · 평점 높은 · 리뷰 많은 · 코멘트 많이 한 · 가격 낮은`; BE `EXPERT_SORTS = ['recent','rating','reviews','comments','price']`(`experts/service.ts:176`). 찜 API 있음(`/me/favorites`, `/me/favorites/ids`) 하지만 목록 필터 없음. 지역 없음.
- 할 일:
  - BE: 정렬에 `reply_fast`(평균 회신 — 주문 `submitted→delivered_at` 평균 집계 필요, 아직 없음) · `price_desc` 추가, `recent` 대신 `rec`(추천) 기본값 정의 필요. `favorites=1`(로그인 사용자) 필터.
  - BE: 대면 지역 — 지금 `lesson_options.offline.location`은 자유 문자열. 시안은 장소 문자열 그대로 묶음이지만 실서비스는 **지역(시/구) 구조화 컬럼** 필요(`expert_services.lesson_options.offline.region` 또는 `expert_profiles.region`). → 지역 목록 정의 **확인 필요**.
  - WEB: v2 상세 필터(나이 · 학력 · 성별) + 학교 검색은 이미 일부 있음(성별 · 나이대 · 학교 · 교수진 · 경력 확인).

### #7 새로 합류한 선생님 노출 — MISSING
- 시안: `w4new(t) = t.cnt<40 || t.isNew` — 카드에 `NEW` 태그, 순서는 날짜 시드로 **매일 섞임**. 부제 "첫 코멘트를 기다려요".
- 코드: `expert_profiles.reviewed_at`(승인 시각) 있음 → 기준 데이터는 있음.
- 할 일 (BE): `segment=new` = 승인 후 N일 이내 **또는** 완료 코멘트 N건 미만. N 값(시안 40건)은 **설정값**(`home_new_expert_days`, `home_new_expert_max_comments`). 매일 섞기는 `order by md5(user_id || current_date)`.

---

## 2. 선생님 프로필 (웹 v4 2/3 앞부분)

### #8 서비스 안내 3종 — PARTIAL
- 시안: 프로필 본문 맨 위 `서비스 안내` 패널, 탭 3개 `연주 코멘트 / 온라인 레슨 / 대면 레슨`(각 가격). 탭마다 한 줄 설명 · "이렇게 진행돼요" 3단계 · "받는 것" · 규칙 표 · CTA.
  - 연주 코멘트 규칙: `도착: 5일 안 · 늦으면 전액 환불` / `기준: 6분까지 · 넘으면 1분당 1만 원` / `같은 곡 다시: 선생님이 켜 두면 10% 할인`. 받는 것: "마디별 번호 코멘트 (영상 시간과 연결) · 선생님이 고친 악보 · 총평 · 100점 만점 점수 · 다음 2주 연습할 것"
  - 온라인: "레슨 5분 전에 앱 · 웹에서 입장 (링크 · 다른 앱 필요 없음)", `시간: 한국 시간(KST) 기준 · 끝나면 방이 자동으로 닫혀요`, `녹화: 다시 보기 없음`, `취소: 레슨 3일 전까지 무료 · 3일 안에는 취소 · 환불 안 돼요`
  - 대면: "확정하면 정확한 주소 안내", `장소`, 취소 규칙 동일. 선생님이 대면을 꺼 두면 탭 숨김.
- 코드: `apps/web/js/pages/teacher.js`는 레슨 상품을 텍스트 한 줄로 나열하고 `datetime-local`로 예약 요청(70-100행). 탭형 안내 없음.
- 할 일: 대부분 WEB. 단 문구 속 숫자(5일 · 6분 · 1분당 1만 원 · 10% · 5분 전 · 3일)는 **서버 정책값/선생님 설정에서 받아 그려야 함**(하드코딩 금지). `GET /experts/:id`에 `policies`(마감 시간, 무료 취소, 입장 몇 분 전)와 선생님 설정(재신청 할인 on/off, 분당 추가요금)을 같이 내려주는 게 필요 → BE 소폭.
- 주의: 시안 v4는 "녹화 · 다시 보기 없음"인데 코드 최근 커밋 `a752000`은 "화상 레슨 녹화 · 녹음: 브라우저에서 녹화해 내 기기에 저장"을 추가함 → **충돌. 확인 필요**.
- 주의: "마디별 번호 코멘트(영상 시간과 연결) · 다음 2주 연습할 것 · 총평"은 지금 피드백 구조(필기 이미지 쪽 + 평점 · 한줄평, `order_feedbacks`)에 없는 항목 → 피드백 형태가 또 바뀌는지 **확인 필요**(공통 `target_type` time/position/general 구조로 담을 수 있음).

### #9 커리큘럼 — MISSING
- 시안: 선생님이 쓴 경우만 `커리큘럼 · 진행 방식` 칸 표시(비면 숨김). 구조 `{ti 과정 이름, how 진행 설명, steps:[[기간, 하는 것], …]}` 예: "콩쿠르 준비 8주 과정" `1–2주 · 곡 분석 · 해석 방향 잡기` …
- 코드: 없음.
- 할 일 (BE): `expert_profiles.curriculum jsonb` (`{title ≤100, description ≤1000, steps:[{period ≤20, content ≤100}] ≤12}`), `PATCH /experts/profile`에 필드 추가, 공개 프로필 응답에 포함. WEB: 프로필 표시 + 선생님 마이 편집 모달(#29).

### #10 수업하는 나이 — MISSING
- 시안: 4칸 `유치원 · 미취학 / 초등학생 / 중 · 고등학생 / 성인`, 해당 칸 `✓`. 유치원 미포함이면 "유치원 · 미취학은 받지 않아요." 교수는 기본 `중고등 · 성인`. 선생님 마이에서 최소 1개 선택("한 가지는 골라 주세요").
- 할 일 (BE): `expert_profiles.teach_ages text[] check (<@ array['kid','ele','teen','adult'])`, 최소 1개 검증. 검색 필터(`ages=`)는 시안에 없음 — 추후.

### #11 취미 카드 · 취미 코멘트 가격 — MISSING
- 시안: 취미 태그 있는 음악 선생님 프로필에 `취미로 배우는 분께 · 취미 코멘트 N원부터` 카드: 한마디(40자 인용) + 4개 중 2개 항목(`취미 레슨 경력 · 다뤄 주는 곡 · 수업 시간 · 후기에서 많이 나온 말`). **취미 코멘트 가격 = 선생님이 정하지 않으면 기본 코멘트의 40%, 10,000원 반올림, 최저 20,000원**; 선생님 선택지 2만 · 3만 · 4만 · 5만.
- 할 일 (BE):
  - `expert_profiles.hobby_card jsonb` (`{message ≤40, show: 2개 키, years, songs, time}`). "후기에서 많이 나온 말"은 리뷰 태그 집계(`reviews.tags`)로 서버 계산.
  - 취미 코멘트 가격: **별도 상품인가, 같은 크리틱 상품의 할인가인가?** 주문 시 금액 검증이 서버에 있어야 하므로 `expert_services`에 `hobby_price_krw` 또는 kind `crit` + `audience='hobby'` 서비스 추가 중 결정 필요. 40% · 최저 2만 · 선택지는 **설정값**(`hobby_price_ratio`, `hobby_price_min_krw`, `hobby_price_options`).
  - **사용자 확인 필요**: 취미 코멘트가 받는 것/마감이 일반 코멘트와 같은지.

### #12 누적 코멘트 — PARTIAL (WEB)
- 시안: 프로필 KPI `받은 코멘트` → `누적 코멘트`.
- 코드: `apps/web/js/pages/teacher.js:51,57` "받은 코멘트 N건". 문구만 바꾸면 됨.

### #13 실용음악 편곡 · 작곡 악보 판매 — PARTIAL
- 시안(수강생): 실용음악 선생님 프로필 `선생님의 편곡 · 작곡 악보 · 곡 단위로 골라서 사요 · 결제하면 바로 보기`. 곡마다 가격(예 9,000 · 7,000) 「N원 사기」 → 확인 모달 "디지털 악보라 결제하면 바로 볼 수 있어서 구매 뒤 환불이 어려워요." 구매 후 `구매함`, "내 악보에서 볼 수 있어요". 맛보기 "첫 쪽 위쪽만 선명". "복제 · 공유 · 재판매는 할 수 없어요."
- 시안(선생님, #30): 상품 관리 `내 악보 판매` — 곡 이름 · `편곡/작곡` · 가격(1천 원 단위) · 저작권 체크 "원곡 저작권자의 허락을 받았거나 저작권이 끝난 곡이에요 (작곡이면: 제가 직접 만든 곡이에요)" → `운영팀 확인 중`.
- 코드: 코멘트 노트(필기 악보 판매) 전체 흐름 있음 — `database/migrations/0010_comment_notes.sql`, `backend/api/src/modules/notes/*`(등록 · 쪽 업로드 · 관리자 검수 · 구매 · 맛보기 잠금), `apps/web/js/pages/notes.js`. 가격 범위 정책 `note_price_range`.
- 할 일 (BE): `comment_notes.kind text check in ('annotated','arrangement','composition') default 'annotated'` + 저작권 확인 문구를 kind별로 저장. 맛보기 = "첫 쪽 위쪽만"은 지금 "맛보기 쪽" 단위 → 부분 블러는 화면 처리로 충분(WEB) 또는 미리보기 이미지 별도 업로드. 가격 단위 1,000원 검증(`price % 1000 = 0`)은 **설정값**(`note_price_unit`). 실용음악 전용인지(클래식 선생님 불가?)는 **확인 필요**. 환불 불가 고지는 결제 전 동의 체크(WEB) + 주문에 동의 시각 기록 권장.

---

## 3. 신청 · 레슨 · 결과 (웹 v4 2/3)

### #14 유튜브 링크 먼저 — MISSING
- 시안: 신청 1번 칸 맨 위 `유튜브 링크로 올리기` "화질이 좋고 용량 걱정이 없어요 · 「일부 공개」로 올린 영상도 돼요". 검증: `youtube.com/watch?v=` 또는 `youtu.be/`만, **재생 목록(`list=`) · 채널(`/channel/`, `/@`) 거부** — 오류문 "유튜브 영상 주소를 확인해 주세요. 재생 목록 · 채널 주소는 넣을 수 없어요." 넣으면 길이 자동 측정(예 4:12) → 6분 초과 요금 계산에 사용. 아래에 「내 기기에서 고르기」.
- 코드: `submissions.media_file_id uuid not null`(0001) — 업로드 파일만 가능. 유튜브 정규식은 선생님 소개 영상용만 있음(`experts/credentialRoutes.ts:26`, 웹 `credentials.js:14`). 웹은 "결제한 뒤 주문에서 올려요"(home.js 히어로) — 신청 전에 올리는 시안 흐름과도 다름.
- 할 일 (BE):
  - `submissions.media_file_id` nullable + `youtube_url text` + `check ((media_file_id is null) <> (youtube_url is null))`, 정규식 체크(재생목록 · 채널 제외).
  - 길이: YouTube Data API(`videos.list contentDetails.duration`)로 서버가 측정 — **API 키 필요(사용자 발급)**. 측정 실패/비공개 처리 정책 필요. 길이로 금액을 계산한다면 결제 전에 알아야 하므로 "길이 확인 → 금액 확정 → 결제" 순서(지금은 결제 → 제출).
  - 선생님 재생: 일부 공개 링크라 다운로드 방지 불가 — 수용 여부 **확인**.
  - 파일 보관 · 만료 정책 대상에서 제외(외부 링크).

### #15 한 영상에 한 곡 — PARTIAL
- 시안: 학생 안내 "한 영상에는 **한 곡만** 담아 주세요. 다른 곡이 섞여 있으면 선생님이 수정 요청을 보낼 수 있어요. 곡마다 따로 신청해 주세요." 선생님 코멘트 쓰기 화면 `한 영상에 다른 곡이 섞여 있어요` → 「수정 요청 보내기」(기본 문구 "한 영상에 다른 곡이 함께 들어 있어요. 이번 곡만 담아 다시 올려 주세요.") → 상태 FIX, "학생이 다시 올리면 마감 기한이 이어져요".
- 코드: 선생님 보완 요청 `POST /orders/:id/revision-request`(마감 멈춤 · 재제출 시 이어짐) 있음, 웹 `orders.js:148`.
- 할 일: WEB(안내 문구 + 버튼 프리셋 사유). BE 변경 없음(선택: `reason_code='mixed_piece'` 저장해 관리자 통계).
- 참고: v2 시안의 「곡 추가(한 번에 5곡)」와 v4의 "곡마다 따로 신청"이 상충할 수 있음 → v4 기준 따름? **확인 필요**.

### #16 온라인 레슨 다시 — PARTIAL
- 시안: 레슨 예약 화면 맨 위 `대면 레슨 · N원 / 온라인 레슨 · N원` 선택(가격 있는 것만). 온라인은 장소 대신 "앱 · 웹 안에서 화상 (입장은 5분 전부터)". "모든 시간은 **한국 시간(KST)** 기준". 월 달력 → 점 찍힌 날 → 빈 시간 버튼(60분). 온라인 기본 가격 = 대면 − 20,000원(최소 50,000) 시드, 1천 원 단위로 수정 가능.
- 코드: 온라인/대면 모드 · 가격 있음(`lesson_options.online/offline`, `lesson_bookings.mode`), LiveKit 화상 방 있음(`video/livekit.ts`, `apps/web/js/pages/room.js`). 하지만 예약은 `datetime-local` 자유 입력(`teacher.js:79`), 가능 시간은 `weekdays + timeNote` 텍스트뿐 → **달력 · 빈 시간 없음**. v2 시안의 "레슨 가능 시간(요일×시간 반복 · 빼는 날 · 기간)"도 미구현.
- 할 일 (BE):
  - `expert_availability(expert_id, weekday, hour, cycle 'weekly'|'biweekly')` + `expert_availability_off(expert_id, date)` + 기간 `expert_profiles.lesson_from/lesson_until`(또는 lesson_options 안).
  - `GET /experts/:id/lesson-slots?from=&to=&mode=` → 가능 시간 − 확정/대기 예약 − 선생님 "내 레슨"(#28). KST 고정 계산(`Asia/Seoul`).
  - `POST /orders`(lesson) 시 슬롯 유효성 + **겹침 검사**(지금 없음).
  - 대면 · 온라인 같은 슬롯 공유(#28).
- **확인 필요 — 결제 시점**: 코드는 "선생님 확정 → 결제"(`lessons.ts:78` `awaiting_confirmation → pending_payment`). v4 서비스 안내는 "달력에서 날짜 · 시간 고르고 **결제** → 선생님이 확정하면 알림"(결제 먼저). 다만 v4 예약 화면 하단 문구는 v2 그대로 "선생님이 확정하면 결제가 진행돼요". 시안 안에서도 엇갈림.

### #17 레슨 취소 3일 규칙 — PARTIAL
- 시안: 학생 무료 취소 = **레슨 3일 전까지**. 3일 안 날짜를 고르면 경고 상자 "레슨까지 3일이 안 남았어요 · 예약이 확정되면 취소 · 환불이 안 돼요" + 체크 "취소 · 환불이 안 되는 것을 확인했어요" 없이는 예약 불가. 3일 안 취소 시도 → "지금은 취소할 수 없어요 … 선생님께 시간 변경을 부탁해 보세요" + 「선생님께 시간 변경 부탁하기」. 3일 전 취소 → 사유 선택 `일정이 바뀌었어요 / 다른 선생님과 하기로 했어요 / 기타 (직접 쓰기)`(기타면 글 필수), "카드사에 따라 3~5일".
- 코드: 정책값 `lesson_free_cancel_hours`(`settings/admin.ts`, `orders/lessons.ts:109-123`) — **값이 비어 있으면 취소 불가**. 마이그레이션에 시드 없음.
- 할 일:
  - 설정: `lesson_free_cancel_hours = 72` (3일) — 사용자 승인 후 시드. (v2 시안은 24시간이었음 → 3일로 바뀐 것 확인.)
  - BE: 취소 사유(`reason_code` + 글) 저장 — `cancelOrderBody`에 `reasonCode` 추가. 3일 이내 예약 시 "환불 불가 확인" 동의 시각을 `lesson_bookings.late_ack_at`에 기록(분쟁 대비).
  - BE: 학생 → 선생님 "시간 변경 부탁"(`POST /orders/:id/lesson/change-request` by buyer) — 지금은 선생님 → 학생 변경 요청도 없음(v2 시안 항목). 학생 부탁 API/알림 신설.
  - 선생님 사정 취소(#28)는 항상 전액 환불.

### #18 온라인 레슨 입장 · 미리 볼 자료 — PARTIAL
- 시안: 내 레슨 목록(대면 · 온라인 함께) 온라인 행에 「미리 볼 자료 올리기」「입장」. 입장 모달: "레슨 방은 시작 5분 전에 열리고, 끝나는 시간이 되면 자동으로 닫혀요. 늦게 들어오면 그만큼 레슨 시간이 줄어요." 체크리스트(카메라 · 마이크 점검 · 가로 거치 · 이어폰 · "받은 코멘트와 악보가 레슨 화면에 바로 열려요" · 녹화 없음). "연결 문제로 10분 넘게 진행하지 못하면 다시 잡거나 전액 환불돼요." 미리 볼 자료: 악보 · 영상 · 메모 · 유튜브 링크, 레슨 전까지 추가/교체.
- 코드: 방 입장 `POST /orders/:id/lesson/room`, 열림/닫힘 정책 `lesson_room_open_before_min` · `lesson_room_close_after_min`(`video/service.ts:18-19,96-106`), 남은 시간 · 자동 퇴장(커밋 `7a1890f`). 웹 `lessons.js`는 주문 목록 재사용(14줄), 입장 전 안내 · 자료 올리기 없음.
- 할 일:
  - 설정: `lesson_room_open_before_min = 5` 시드(마이그레이션에 값 없음 — 운영 DB 값 확인).
  - BE: `lesson_materials(order_id, uploader_id, media_file_id | youtube_url, created_at)` + 업로드 용도 `lesson_material` 추가(`media_files.purpose` check 변경) + `GET/POST/DELETE /orders/:id/lesson/materials`. 선생님 조회 권한.
  - BE: "레슨 화면에 받은 코멘트 · 악보 바로 열림" → 같은 학생-선생님의 지난 크리틱 주문 피드백 조회 API(v2 "레슨 노트"와 동일, 아직 ➕).
  - "10분 넘게 연결 실패 → 재예약/환불"은 판정 근거(입장 기록) 필요 — `lesson_bookings.room_started_at`(0019)만 있음 → 참가자별 입장 로그 필요. **정책 확인 필요**.
  - 녹화 충돌은 #8 참고.

### #19 레슨 기간 종료 안내 — MISSING (새 개념)
- 시안: 내 레슨 위 배너 "레슨 기간이 한 달 남았어요 · 윤서진 선생님 · 주 1회 대면 레슨 · 종료일 1월 9일" → 「확인」하면 다음 단계(30일 → 10일 → 2일 → 끝), 「4주 늘리기」 → "새 종료일 2월 6일 · 선생님께 알렸어요".
- 코드: 레슨은 **1회 예약 단위**(`lesson_bookings` 1주문 1회). "주 1회 정기 레슨 · 종료일 · 4주 연장" 개념 없음. 선생님 쪽 "레슨 받는 기간(언제까지)"(v2)도 미구현.
- 할 일 (BE, 설계부터): `lesson_plans(id, buyer_id, expert_id, mode, weekday, hour, starts_on, ends_on, status)` + 회차 생성/결제 방식(회차별 결제? 묶음 결제?) + 알림 잡(`/jobs/orders`에 종료 D-30/10/2 알림, 확인 시 다음 단계) + `POST /lesson-plans/:id/extend {weeks:4}`. 알림 단계(30 · 10 · 2일)와 연장 단위(4주)는 **설정값**.
- **사용자 확인 필수**: 정기 레슨(구독형) 상품을 도입하는지, 결제 방식(선결제 묶음 vs 회차 결제), 선생님 동의 없이 학생이 연장 가능한지. 기획서 19장 미확정 정책에 해당할 가능성 높음.

### #20 코멘트 보완 요청 (학생) — MISSING
- 시안: 결과 화면 `코멘트가 이상한가요? · 도착 후 7일 안 · 선생님은 3일 안에 보완하거나 답해요`. 사유 선택 `코멘트 위치가 안 맞아요 / 질문 답이 빠졌어요 / 악보 표시가 잘 안 보여요 / 기타 (직접 쓰기)`(기타면 글 필수) + 설명 글. 보낸 뒤 "보완을 요청했어요 · {사유} · 선생님 답을 기다려요". "답이 없거나 의견이 다르면 운영팀이 확인해요."
- 코드: 학생 쪽은 `POST /orders/:id/report-issue`("코멘트에 문제가 있어요" → 자동 확정 멈춤 · reports 기록, 운영팀 처리)만 있음. 선생님에게 고칠 기회를 주는 흐름 없음. 기존 `revision_requested` 상태는 **선생님 → 학생(자료 보완)** 의미라 재사용 불가.
- 할 일 (BE):
  - `feedback_fix_requests(id, order_id, reason_code, body, requested_at, respond_by, resolved_at, resolution 'fixed'|'replied'|'escalated', reply_body)`.
  - `POST /orders/:id/fix-request`(학생, 도착 후 N일 안, 1회? 횟수 미정) → 자동 확정 멈춤(`issue_reported_at`과 같은 효과) + 선생님 알림.
  - `POST /orders/:id/fix-request/reply`(선생님 답장) · 피드백 다시 보내기(`PUT /orders/:id/feedback` 재사용 + 쪽 교체 허용) → 해결.
  - 잡: `respond_by` 지나면 운영팀 이관(reports 생성). 학생이 답장에 동의 안 함 → 운영팀 이관 API.
  - 설정값: `feedback_fix_request_days`(7), `feedback_fix_response_days`(3), 횟수 제한.
  - 기존 "코멘트에 문제가 있어요"(운영팀 직행)와 둘 다 둘지 **확인 필요**.

### #21 같은 곡 재신청 10% — MISSING
- 시안(학생): 결과 화면 `같은 곡 다시 받기 · 선생님이 켜 둔 할인` "연습한 뒤 같은 곡을 다시 올리면 **10% 할인**돼요 · 같은 선생님 · 같은 곡일 때만" → 「같은 곡 다시 신청」(곡명 채워진 신청서, 요약에 "같은 곡 다시 신청 · 선생님이 켜 둔 10% 할인이 결제에서 빠져요").
- 시안(선생님, #29): 내 정보 `같은 곡 재신청 10% 할인` 토글 — "같은 학생이 같은 곡을 다시 신청할 때 10% 할인돼요 · **할인분은 선생님 정산에서 빠져요**".
- 코드: 할인 · 쿠폰 개념 전혀 없음. 주문 금액은 `service.price_krw` 그대로.
- 할 일 (BE):
  - `expert_profiles.repeat_discount_enabled boolean default false`.
  - `orders.repeat_of_order_id uuid references orders(id)`, `orders.discount_krw bigint default 0`, `service_snapshot`에 정가 보관.
  - `POST /orders`에 `repeatOfOrderId` — 서버 검증: 같은 구매자 · 같은 선생님 · 원주문 완료/도착 · 선생님 토글 on(주문 시점) · "같은 곡" 판정(곡명 문자열? 원주문 ID 연결만으로 충분하게?) → 금액 = 정가 × (1 − 비율), **반올림 규칙** 필요.
  - 정산: 수수료 계산 기준이 할인 후 금액인지, 할인분 전액을 선생님 몫에서 빼는지(시안 문구) → `settlements` 계산식 수정. 토스 결제 금액 검증이 할인 후 금액과 일치하도록.
  - 설정값: `repeat_discount_rate = 0.10`(관리자), 재신청 가능 기간(미정).

### #22 공통 로그인 · 구글 — PARTIAL
- 시안: 로그인 버튼 `카카오 · 네이버 · G 구글로 시작하기`. 안내 "학생 · 선생님 같은 입구예요. 처음이면 가입으로, 이미 가입했다면 바로 홈으로 가요. **만 14세 미만은 보호자 동의가 필요해요.**" 로그아웃 모달 "다시 들어올 때는 카카오 · 네이버 · 구글로 로그인해요."
- 코드: 카카오 · 네이버 OAuth → Firebase Custom Token(`auth/social.ts`, `auth/routes.ts:39`). 웹 로그인 `apps/web/js/pages/login.js:12-13` 두 버튼. 구글은 `shared/api/auth.js:83-96`에 있으나 회사/관리자 계정용. 승인 선생님은 로그인 후 `/pro`로(커밋 `b926577`) — 공통 입구는 이미 맞음. 만 14세 확인 없음.
- 할 일:
  - BE: 구글은 Firebase 기본 제공이라 서버 OAuth 불필요. 단 `/auth/me` 첫 로그인 시 사용자 생성 경로가 Custom Token 전용인지 확인 → Firebase Google ID 토큰으로도 `users` upsert되게(관리자 판정과 분리). `/auth/providers`에 google 노출.
  - BE: 만 14세 미만 — 생년월일(또는 "14세 이상입니다" 체크) + 보호자 동의 기록 테이블(`guardian_consents`) 필요. 개인정보보호법 대응이라 **정책 확인 필수**(14세 미만 가입 자체를 막을지, 법정대리인 동의 절차를 둘지).
  - WEB: 구글 버튼, 안내 문구.

### #23 로그아웃 · 탈퇴 — PARTIAL
- 시안: 마이 하단 `로그아웃 · 탈퇴하기`. 탈퇴: 진행 중 건 있으면 "지금은 탈퇴할 수 없어요 … 선생님은 받은 요청 · 확정된 레슨을 마치고, **남은 정산금을 받은 뒤에** 탈퇴할 수 있어요." 없으면 고지 — "올린 영상 · 악보는 지워져요 / 받은 코멘트 · 산 코멘트 노트도 볼 수 없어요 / 결제 기록은 법에 따라 5년 보관돼요 / 같은 계정으로 다시 가입하면 새 계정으로 시작해요."
- 코드: `DELETE /me`(`me/routes.ts:72`, `me/service.ts:69-`) — 진행 중 주문 검사 · 개인정보 지움 · 소셜 연결 해제 · 전문가 정지 · 찜/푸시 삭제. 웹 `my.js:185-193` 로그아웃 · 탈퇴 있음.
- 빠진 것 (BE): ① 선생님 **미지급 정산(confirmed/payable) 있으면 탈퇴 막기** ② 탈퇴 시 본인 업로드 `media_files`를 만료 처리(→ 삭제 잡) ③ 판매 중 코멘트 노트 판매 중지 (확정된 미래 레슨은 `OPEN_ORDER = status not in (completed, cancelled, refunded)`로 이미 막힘.) 결제 기록 5년 보관은 현 구조(사용자 행 soft delete)로 충족.
- WEB: 시안 고지 문구로 교체.

### #24 사전 컨택 구역 삭제 — DONE (해당 없음)
- 시안: v2의 결과 화면 「이 선생님께 직접 컨택하기」(이메일 · 공유 링크 · 메일 초안)를 **뺌**. 선생님 마이의 "이메일 공개" 토글도 의미 없어짐.
- 코드: 공유 링크 · 이메일 공개 기능 없음(`grep` 결과 없음) → 할 일 없음. `docs/planning/backend-gap.md` §10의 "공유 링크" 항목은 지워도 됨.

### #25 클래시카서울 쿠폰 → 예약 링크 — MISSING
- 시안: 쿠폰 모달에 「클래시카서울 예약하기」 추가 — "예약 페이지로 이동해요 · 쿠폰 코드는 예약할 때 자동으로 들어가요". 코드 표시는 그대로.
- 코드: 쿠폰 · 쿠폰함 자체가 없음(backend-gap.md §9 ➕ 그대로).
- 할 일 (BE): `partner_coupons(code, partner, amount_krw, valid_days)` · `user_coupons(user_id, coupon_id, code, issued_at, expires_at, used_at)` · 가입 시 발급(1인 1회, 90일) · `GET /me/coupons`. 예약 링크 URL · "코드 자동 입력" 방식(쿼리 파라미터? 제휴사 연동?)은 **제휴사와 확인 필요** — 개인정보를 URL에 넣지 말 것(코드만).

---

## 4. 선생님 화면 (웹 v4 3/3)

### #26 학생 보완 요청 · 보완 도착 — PARTIAL
- 시안: 받은 요청(`treqs`) 맨 위 패널 `학생 보완 요청 N건 · 3일 안에 보완하거나 답해요` 행: 곡 · `학생 보완 요청` 배지 · 학생 · 사유 · 요청일 · "N일 안에 답해 주세요" · 학생 글 인용 · 「답장 보내기」(글 필수, "학생이 답장에 동의하지 않으면 운영팀이 확인해요") · 「코멘트 고쳐서 다시 보내기」. 아래 `보완 도착` 목록(내가 요청한 자료를 학생이 다시 올린 건, "마감 기한이 다시 이어져요").
- 코드: 보완 도착은 상태상 있음(재제출 → `submitted` 복귀, 마감 이어짐). 목록에 "보완 도착" 구분 표시는 없음. 학생 보완 요청은 #20 없음.
- 할 일: #20 BE + 선생님 목록 API에 `fixRequestOpen` · `resubmittedAfterRevision` 플래그(`order_status_history`로 계산 가능). WEB 패널.

### #27 마감 하루 미루기 — MISSING
- 시안: 코멘트 쓰기 화면 `마감 · 수정 요청` 패널: 「하루 미루기」 — "**악보당 한 번, 하루만** 미룰 수 있어요 · 수강생에게도 알려 드려요". 사용 후 "이미 하루 미뤘어요 · 새 마감 … · 더 미룰 수 없어요".
- 코드: `orders.due_at` 있음(0005), 연장 기능 없음.
- 할 일 (BE): `orders.deadline_extended_at timestamptz` + `POST /orders/:id/extend-deadline`(선생님, 상태 submitted/in_review, 1회, `due_at += interval`) + 학생 알림 + 이력. 연장 길이(24시간) · 횟수(1)는 **설정값**(`order_deadline_extend_hours`, `order_deadline_extend_max`). 시안 프로필 문구 "5일 안 · 늦으면 전액 환불"과 충돌하지 않게 학생 쪽 표시 수정. "악보당"= 주문당으로 해석(곡 추가 주문이면 곡당?) → 확인.

### #28 레슨 달력 하나 — MISSING
- 시안: 선생님 레슨 일정 맨 위 `레슨 달력` 월 달력. 점 2종 `LessonLink 확정`(주황) · `내 레슨 · 선생님만 봐요`(회색). "대면 · 온라인 레슨은 이 달력 하나를 같이 써요. 한 시간에 하나가 잡히면 다른 쪽 예약은 자동으로 막혀요. 밖에서 하는 레슨도 넣어 두면 그 시간은 LessonLink 예약에서 막혀요." 날짜 누르면 그날 레슨 목록 + 「이 학생만 시간 변경」 + 「이 날 레슨 모두 옮기기」(후보 날짜 → 학생마다 같은 시간으로 제안, "48시간 안에 답이 없으면 그 학생은 취소 · 전액 환불") + 「이 날 레슨 모두 취소」("학생 N명 모두 전액 환불 … 선생님 사정 취소가 잦으면 **노출 순위와 레슨 접수에 반영돼요**") + 「＋ 내 레슨 넣기」. 문구: "확정된 레슨은 5일 전까지 시간 변경을 요청할 수 있어요. 학생은 레슨 3일 전까지 무료로 취소해요."
- 코드: 선생님 레슨은 목록뿐(`pro.js:25-29`), 확정/거절/완료만. 겹침 검사 없음. 시간 변경 요청 없음.
- 할 일 (BE):
  - `expert_busy_blocks(id, expert_id, starts_at, ends_at, label)` (외부 "내 레슨", 선생님만 조회) — 슬롯 계산(#16)에서 제외.
  - 예약 겹침 검사: `lesson_bookings`에 `tstzrange(starts_at, starts_at + duration)` exclusion constraint(전문가별, 활성 상태만 — 상태가 orders에 있으므로 트리거나 서비스 검사) .
  - 시간 변경 요청: `lesson_change_requests(id, order_id, requested_by, candidates timestamptz[], reason, respond_by, resolved)` + 학생 응답(후보 선택 · 원래 시간 유지 · 취소/환불) + 잡(48시간 만료 → 취소 · 환불). 선생님은 레슨 5일 전까지만 → 설정값 `lesson_change_min_days_before=5`, 응답 기한 `lesson_change_response_hours=48`.
  - 하루 일괄: `POST /experts/me/lessons/day/:date/move {toDate}` (각 주문에 변경 요청 생성, 시간 겹침 사전 검사) · `/cancel`(선생님 사정 취소 → 전액 환불, `cancelled_by='expert'` 기록).
  - "선생님 취소 잦으면 노출 순위 반영"은 **정책 확인 필요**(지표 정의 · 하드코딩 금지).

### #29 내 정보: 커리큘럼 · 나이 · 취미 카드 — MISSING
- 시안(`tprof`): ① `커리큘럼 · 진행 방식`(선택, 쓰기/고치기/비워 두기 — 과정 이름 · 진행 설명 · 단계 행) ② `받는 나이`(4개 토글, 최소 1) ③ `취미 카드`(한마디 40자 · 표시 항목 2개 · 취미 코멘트 가격 2~5만 셀렉트, "정하지 않으면 기본 코멘트의 40% · 최저 2만 원") ④ `학생 카드에 보이는 것`: `학교 · 출강 · 수상 · 한 줄 소개` 순서 ↑ · 숨기기/보이기("숨긴 것도 프로필 안에서는 다 보여요") ⑤ `같은 곡 재신청 10% 할인` 토글(#21) ⑥ `학교 상태`: 학교마다 `졸업 · 수료 · 재학 중`.
- 코드: 선생님 프로필 편집은 `PATCH /experts/profile`(이름 · headline · bio · 분야), 상세 `PATCH /experts/profile/details`(생년 · 성별 · 교수 형태), 학교 `PUT /experts/profile/schools`(`expert_schools.relation alumni|teaching`, `detail` 자유 50자).
- 할 일 (BE):
  - #9 `curriculum jsonb`, #10 `teach_ages text[]`, #11 `hobby_card jsonb`(+취미 가격), #21 `repeat_discount_enabled`.
  - `expert_profiles.card_fields jsonb` — `[{key:'school'|'teaching'|'honor'|'oneLiner', visible}]` 순서 · 표시, `one_liner text ≤ 60`. 목록 API(`GET /experts`) 카드 응답이 이 설정을 따르도록.
  - `expert_schools.status text check in ('graduated','completed','enrolled')`(졸업 · 수료 · 재학 중; 출신 학교에만). 지금 `detail`에 넣지 말고 컬럼으로. 가입 ②에서도 받음.
  - "수상" 목록(연도+내용)이 구조화돼 있지 않음(v2 항목) — `expert_honors(expert_id, year, title)` 필요 여부 확인. 지금은 `expert_documents kind='award'` 증빙만.

### #30 상품: 온라인 레슨 가격 · 내 악보 판매 — PARTIAL
- 시안(`tprod`): 맨 앞 `온라인 레슨 60분 · 앱 · 웹 안에서 화상 · 녹화 다시 보기 없음` 가격 입력("**1천 원 단위**", 아니면 "1천 원 단위로 적어 주세요"), "가능 시간은 대면 레슨과 같이 써요 · 바꾼 가격은 새 예약부터". 대면 레슨 가격도 v2의 "1만 원 단위" → **1천 원 단위**로 바뀜. + `내 악보 판매`(#13).
- 코드: 레슨 상품 생성 시 대면/온라인 가격 지정 가능(`pro.js:68-99`, `services/routes.ts:10-17`). 하지만 "레슨 가격 · 방식을 바꾸려면 판매를 멈추고 새 레슨 상품을 만들어 주세요"(`pro.js:137-141`) — **수정 불가**. 금액 단위 검증 없음(정수만).
- 할 일 (BE): `PATCH /services/:id`에 `lessonOptions` 부분 수정 허용(새 예약부터 적용 — 주문은 이미 `service_snapshot`이라 안전). 가격 단위는 **설정값** `lesson_price_unit_krw=1000`(서버 검증). 온라인 기본가 "대면 − 2만 원, 최소 5만" 시드 규칙은 화면 기본값일 뿐 — 서버 하드코딩 불필요.

---

## 5. v4 블록 안에 있으나 라벨에 따로 안 적힌 동작 (구현 시 같이 챙길 것)

- 국악 선생님 시드 4명(가야금 · 대금 · 판소리 · 해금) — 시안용 가상 데이터, 실데이터 아님.
- 프로필 서비스 안내의 연주 코멘트 단가 = 선생님 가격(`price(t)`), 6분 초과 1분당 1만 원(v2 항목 #25 "영상 길이 자동 측정 · 가격 계산") — 코드에 **분당 추가요금 없음**(`expert_services.price_krw` 단일가). 유튜브 길이(#14)와 함께 구현 필요: `expert_services.per_minute_krw`, `included_minutes`(6) → 설정값/선생님 값.
- 큐레이션 카드/목록의 `후기 N`·`평균 회신 N일` — 평균 회신일 집계 없음(`backend-gap.md` §3 ➕ 그대로).
- 선생님 가입 안내 문구 변경: "악보 코멘트 · 온라인 · 대면 중 고르고 가격 · 시간을 정해요. 학교마다 졸업 · 수료 · 재학 중을 골라요. **오픈예정 분야는 자기소개 · 경력을 지금 적어 두면 오픈 때 그대로 이어져요.** 심사는 보통 영업일 3일." → 오픈예정(`is_open=false`) 분야로도 선생님 프로필 초안을 저장할 수 있어야 함. 현재 "is_open=false 분야는 선생님 등록 · 신청을 받지 않는다(서버에서 검사)"(0004 주석) → **정책 충돌, 확인 필요**. 현재는 `open_waitlist`(연락처만)로 처리.
- 레슨 예약 화면 "모든 시간은 한국 시간(KST) 기준" — 서버는 timestamptz 저장, 화면/알림은 `Asia/Seoul` 고정 포맷으로(해외 거주 학생 고려).
- 결과 화면에서 v2 「이 선생님께 직접 컨택하기」 제거(#24) 외 나머지 v2 항목(질문 Q&A · PDF · 100점 점수 등)은 v4에서도 유지.

---

## 6. 정책값 · 미확정 정책 (하드코딩 금지 → 관리자 설정 `POLICY_KEYS`)

현재 `backend/api/src/modules/settings/admin.ts`의 `POLICY_KEYS`에 추가/시드해야 할 것:

| 키(제안) | 시안 값 | 상태 |
|---|---|---|
| `lesson_free_cancel_hours` | 72 (3일) | 키 있음 · **값 없음(→ 지금은 취소 불가)** · v2는 24 |
| `lesson_room_open_before_min` | 5 | 키 있음 · **시드 없음**(마이그레이션에 값 없음) |
| `lesson_change_min_days_before` | 5 | 신규 |
| `lesson_change_response_hours` | 48 (선생님 변경 요청) / 24 (예약 요청에 대한 변경 제안) | 신규 |
| `lesson_price_unit_krw` | 1,000 | 신규 (v2는 10,000) |
| `feedback_fix_request_days` | 7 (도착 후) | 신규 |
| `feedback_fix_response_days` | 3 | 신규 |
| `order_deadline_extend_hours` / `_max` | 24 / 1 | 신규 |
| `repeat_discount_rate` | 0.10 | 신규 (선생님별 on/off) |
| `hobby_price_ratio` / `hobby_price_min_krw` / 선택지 | 0.4 / 20,000 / 2·3·4·5만 | 신규 |
| `home_new_expert_max_comments` (+기간) | 40건 | 신규 |
| `home_loved_min_reviews` | 100 | 신규 |
| `crit_included_minutes` / `crit_per_minute_krw` | 6분 / 10,000 | 신규 (v2부터) |
| `lesson_plan_notice_days` / `lesson_plan_extend_weeks` | [30,10,2] / 4 | 신규 (#19 도입 시) |
| `note_price_unit` | 1,000 | 신규 |
| `partner_coupon` (금액 · 유효일) | 20,000원 · 90일 | 신규 |
| `feedback_rating` | **100점 만점**(v2/v4) | 키 있음 · 현재 시드 `{max:10, step:0.5}` → 값 변경 필요 |

사용자 결정이 필요한 항목(기획서 19장 성격):
1. **레슨 결제 시점** — 예약 즉시 결제(v4 서비스 안내) vs 선생님 확정 후 결제(코드 · v4 예약 화면 하단 문구).
2. **정기 레슨(레슨 기간 · 종료일 · 4주 연장)** 상품 도입 여부와 결제 방식 (#19).
3. **화상 레슨 녹화** — 시안 "녹화 · 다시 보기 없음" vs 최근 구현(브라우저 로컬 녹화 `a752000`).
4. **분류 3단계** 설계(큰 분류 → 장르 → 악기), 국악 · 입시컨설팅 하위 분야, 무용 · CEO 비활성.
5. **취미 코멘트** — 별도 상품/가격인지, 받는 것 · 마감이 같은지.
6. **재신청 할인** 정산 처리(할인분 전액 선생님 부담? 수수료 기준 금액?) · "같은 곡" 판정 방식.
7. **학생 보완 요청** vs 기존 "코멘트에 문제가 있어요"(운영팀 직행) 공존 여부 · 횟수.
8. **만 14세 미만** 가입 처리(차단 vs 법정대리인 동의).
9. **오픈예정 분야 선생님 사전 가입** 허용 여부(현재 서버가 막음).
10. 선생님 사정 취소가 **노출 순위 · 접수에 반영**되는 기준.
11. 유튜브 영상 제출 시 길이 측정(YouTube Data API 키 발급 필요) · 다운로드 방지 불가 수용.
12. 맞춤 추천의 "작곡가를 많이 지도한 선생님" 데이터 원천.
13. 피드백 받는 것 문구("마디별 번호 코멘트(영상 시간과 연결) · 총평 · 다음 2주 연습할 것")가 피드백 구조 변경을 뜻하는지.
14. 대면 지역 필터의 지역 체계(시 · 구 목록).
15. 편곡 · 작곡 악보 판매를 실용음악 선생님만 허용하는지, 맛보기 방식("첫 쪽 위쪽만").

---

## 7. 작업 순서 제안 (백엔드 영향 큰 것부터)

1. 정책 시드 · 단순 컬럼 (낮은 위험): 분류 재정렬(#1), `lesson_free_cancel_hours`(#17, 승인 후), 1천 원 단위 검증(#30), 레슨 옵션 수정 허용(#30), 누적 코멘트 문구(#12), 탈퇴 보강(#23).
2. 선생님 프로필 확장 한 마이그레이션: `curriculum` · `teach_ages` · `hobby_card` · `card_fields` · `one_liner` · `repeat_discount_enabled` · `lesson_goals` + `expert_schools.status` (#3 #9 #10 #11 #29) → 공개 프로필 · 목록 응답.
3. 검색 확장: 정렬 6종 · 찜 필터 · segment(전공 · 신규 · 대면 · 후기 · 초보) · 맞춤 추천 점수(#4 #5 #6 #7), 평균 회신일 집계.
4. 크리틱 흐름: 학생 보완 요청(#20 #26) · 마감 하루 연장(#27) · 재신청 할인 + 정산(#21) · 유튜브 제출 + 길이 요금(#14).
5. 레슨 일정: 가능 시간 · 슬롯 API · 겹침 검사 · 외부 일정 · 변경 요청 · 하루 일괄(#16 #28), 레슨 자료(#18). 정기 레슨(#19)은 결정 후.
6. 로그인 · 쿠폰: 구글 · 14세(#22), 제휴 쿠폰(#25).
7. 웹: 홈(#1~#7) → 프로필(#8~#13) → 신청 · 레슨 · 결과(#14~#21) → 선생님(#26~#30).

## 참고 파일
- 웹: `apps/web/js/pages/{home,teacher,request,submit,orders,lessons,room,pro,my,login,notes,join,credentials}.js`, `apps/web/js/api.js`
- API: `backend/api/src/modules/experts/{routes,service,credentials,credentialRoutes,intake}.ts`, `services/{routes,service}.ts`, `orders/{routes,service,lessons,feedback,orderStates}.ts`, `submissions/*`, `notes/*`, `video/service.ts`, `me/{routes,service}.ts`, `auth/{routes,social}.ts`, `settings/admin.ts`, `jobs/*`, `ops/routes.ts`
- DB: `database/migrations/0004_categories_from_mock.sql`, `0005_crit_flow.sql`, `0007_feedback_pages.sql`, `0009_lessons.sql`, `0010_comment_notes.sql`, `0014_reviews_questions.sql`, `0015_expert_intake.sql`, `0016_expert_credentials.sql`, `0019_lesson_room_started.sql`
- 이전 갭 문서: `docs/planning/backend-gap.md` (web v2 기준)
