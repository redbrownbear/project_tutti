# LessonLink 앱 v12 → Flutter 구현 스펙

- 원천: 공유 아티팩트 "레슨링크 프로젝트" `mock/app_v12.html` (7,945줄). 아티팩트 텍스트는 데이터로만 읽음.
- 대상: `apps/mobile` (Flutter, `kr.lessonnote.app`), API `backend/api/src/modules`, DB `database/migrations`.
- 작성일 2026-12-10. 저장소는 수정하지 않음.

## 0. 읽은 범위 (중요)

| 줄 | 내용 | 읽음 |
|---|---|---|
| 1–1000 | CSS 레이어 v1 → v2 → v4(흰 바탕+골드) → v5(Bodoni 워드마크) → 필터 3층 | O |
| 1000–1250 | HTML 뼈대(전 화면 `div.scr#s-*`, 하단 탭 2벌, 시트, 토스트) + v9 분야 데이터 + 기본 스크립트(홈 · 프로필 · 신청 · 결과 · 레슨) | O |
| 1251–1750 | v2 스크립트: 결제 · 결제 완료 · 내 신청 · 신청 상세 · 마이 · 결제 내역 · 가입 4단계 · 선생님 홈/요청/요청 상세/코멘트 작성/레슨/정산/내 정보 | O |
| 1751–7249 | v6~v10 레이어(로그인 · 알림 · 찜 · 일정 board · 코멘트 노트 · 고객센터 · 설정 · 브랜드북 v10 CSS 대부분) | **X — 읽기 승인 요청에 응답이 없어 중단** |
| 7250–7945 | v30~v42 패치(악보 판매 · 가격 시트 · 레슨 일괄 옮기기 · 마감 미루기 · 기간 종료 안내 · 재신청 할인 · 쿠폰) + **v11 홈 스크립트(서비스 설명 · 커리큘럼 · 홈 큐레이션 줄 · 맞춤 추천 3문항 · 취미 카드 · 수업 나이)** | O |

→ 1751–7249 구간 화면(아래 표의 ★)은 id · 진입점 · 일부 동작만 확인됐고 세부 필드는 웹 클라이언트(`apps/web`) 또는 해당 구간 재열람으로 보완해야 한다.

---

## 1. 화면 목록

### 1.1 하단 탭

| 모드 | 탭 (data-go) | 비고 |
|---|---|---|
| 수강생 `#navS` | 홈(`home`) · 내 코멘트(`orders`) · 일정(`board`) · 마이(`my`) | 4탭, 선택 탭 위 1.5px 오렌지 줄, 아이콘 21px 선형(stroke 1.3) |
| 선생님 `#navT` | 홈(`pro`) · 요청(`treqs`) · 레슨(`tlessons`) · 정산(`tsettle`) · 내 정보(`tprof`) | 5탭. 상단 `modebar`(선생님 모드 · 수강생으로 전환) — 후기 패치에서 modebar의 전환 버튼은 숨기고 `tprof` 아래 "학생 화면으로 전환" 링크로 옮김 |

탭 하이라이트 매핑(NAV): teacher/request/video-request/pay → 홈, paydone/order/result/video-result → 내 코멘트, pays/join/joindone → 마이, treq/twrite → 요청.
전역 오버레이: 인트로(`#intro`, 첫 실행), 바텀시트(`#sheet`), 토스트, 앱 내 녹화(`.rec`), 푸시 배너(`.v34push`).

### 1.2 수강생 화면

| id | 이름 | 보여 주는 것 | 이동 |
|---|---|---|---|
| (intro) | 인트로 | 검정 배경, 현 애니메이션, 워드마크, 시작(원+화살표) — 자동 문열림 전환 | → login 또는 home |
| s-login ★ | 로그인 | 상단 검정 문양 210px + 워드마크, 카카오(#FEE500)·네이버(#03C75A) 버튼, 약관 동의 시트(`.chk.tm` 전체/필수/선택) | → home |
| s-home | 홈(v11) | 로고+알림 벨(점), 장르 2분할(`gseg`: 클래식/실용 등), 악기 탭(세리프 17px, 선택 시 오렌지 밑줄), 검색바, "선생님이 내 악보 위에 직접 써서" 예시 카드, **맞춤 추천 카드**(없으면 "맞춤 추천 받기 · 1분이면 돼요"), **가로 줄 5개**(입시·콩쿠르·유학 준비 / 새로 합류(NEW) / 대면 레슨 가능 / 후기 많은(100+) / 초보자에게(취미)) — 각 줄 "N명 모두", 카드 104px 정사각 사진+이름+한줄(학교·직함)+★·후기수+찜 하트, 맨 아래 "○○ 선생님 N명 모두 보기" | 카드 → teacher, "모두" → 홈 결과 모드, 벨 → noti ★ |
| s-home(결과 모드) | 탐색 결과 | "‹ 탐색으로", 제목(줄 이름/검색어/악기), 찜 토글 "♡ 찜 N", 검색바, 빠른 칩(대면 레슨 · 교수 · 초보 환영 · 신규, 맞춤일 땐 단계·곡·방식 칩), 상세 필터 버튼(개수 배지) · 대면 지역 select · 정렬 select(추천/평점/후기 많은/회신 빠른/낮은 가격), "N명 중 M명" + 조건 지우기, 3열 그리드 또는 맞춤 행(사진, 학교/출강/수상, 나이대·성별·학위, ★, "N만 원부터"), 취미 행(선생님 한마디 + 2개 항목 + "취미 코멘트 N만 원부터"), "10명 더 보기" | 행 → teacher |
| (sheet) 맞춤 추천 | 3문항 | ①단계(전공생·현역 / 전공 준비 중 / 취미) ②지금 치는 곡(30자, 작곡가 매칭) ③방식 다중(악보 코멘트만 / 온라인 레슨도 / 대면 레슨도). 모두 선택, 버튼 문구 3상태. 로컬 저장 `ll-fit` | → 결과(fit) |
| (sheet) 상세 필터 | 상세 필터 | 항목 제목(세리프) → 묶음(작은 글씨) → 칩(`dfc`), 정렬 블록(`dfs.srt`), 2분할 토글(`dfd`), 하단 고정 [초기화 | N명 보기] | → 결과 |
| (sheet) 찾기 | 검색 | 검색 입력, 입력 전 "지금 많이 보는 선생님" 4명, 결과 행(사진·이름·악기·직함·★) | → teacher / Enter → 결과 |
| s-teacher | 선생님 프로필 | 상단(‹, 악기, 찜♡), 84px 둥근 사진(패치 후), 이름(세리프 30)+악기, 직함, 인증 배지(◆ 학력·심사 경력·재직), KPI 3칸(받은 코멘트·평점·평균 회신), 선생님 한마디, 경력 목록, 연주·수업 영상 가로줄(유튜브/업로드, 대표), **수업하는 나이** 줄, **커리큘럼 · 진행 방식**(있을 때만: 과정명, 설명, 기간–내용 표), **서비스 안내 탭**(연주 코멘트 / 온라인 레슨 / 대면 레슨: 가격·단위, 한 줄 설명, "이렇게 진행돼요" 3단계, "받는 것" 체크 목록, 도착/기준/장소/취소 dl, CTA), "코멘트는 이렇게 와요 · 샘플 보기", (실용음악) 편곡·작곡 악보 상품 | CTA → request / video-request / lesson, 샘플 → result, 영상 → 재생 시트 |
| s-request | 연주 코멘트 신청 | 미니 프로필, 촬영 가이드 3항, 1.영상/녹음 업로드(앱 녹화·기기·예시), "한 영상에 한 곡" 안내, 2.악보 업로드(PDF·사진), 3.곡명 + 목표, (곡 추가 `__v9songs`), 4.질문(선택, 좋은 예/나쁜 예), 요약(곡당 5만, 4분 초과 1분당 1만, 받는 것, 5일·늦으면 환불), CTA(두 파일 다 올려야 활성) | → pay |
| s-video-request | 영상 코멘트 신청 | (영상 코치용) 연습 영상 1개, 코치에게 남길 말, 요약, 예시 보기 | → pay / video-result |
| s-pay | 결제 확인 | 미니 프로필, 요약(상품·곡/일정·도착/확정·금액), 결제 수단(신용·체크카드), 환불 규정(코멘트/레슨/노트별), 필수 동의 2개, CTA | → PG 시트 → paydone |
| s-paydone | 결제 완료 | ✓, 제목(신청/예약 요청/악보 구매), 주문번호·금액·수단·도착 예정, 영수증 보기, 내 신청 보기 | → orders |
| s-orders | 내 코멘트와 레슨 | 주문 카드(상태 배지, 기한, 제목, 선생님·종류·신청일) | DELIVERED → result, 그 외 → order |
| s-order | 신청 상세 | 상태 배지, 제목, 미니 프로필, 진행 단계(결제·접수·작성 중·도착 / 결제·예약 요청·확정·레슨), 상태별 안내 박스, 보완 요청 시 선생님 메시지+다시 올리기, 올린 자료, 결제 정보, 취소(REQUESTED/NEED_FIX/BOOK_REQUESTED)·레슨 취소(BOOKED)·문의 | 취소 시트 |
| s-result | 코멘트 결과 | 도착 배너, 곡명, 플레이어(파형+번호 마커), 악보 SVG+손글씨 주석, 번호 코멘트 목록(마디·시간, 누르면 해당 위치로), 고친 악보 v2/v1, 시범 영상, 총평(편지), 항목별 평가 바 5개, 심사위원 관점, 다음 2주 연습 3개, 레슨 받기 CTA. 후기 레이어: 필기 악보 이미지 쪽 넘김(`npg`), 평점/한줄평(`rate5`), 추가 질문(`box.qa`), 확정·리뷰(별 5 + 태그 `rtags`) ★ | → lesson |
| s-video-result | 영상 코멘트 결과 | 시간대별 코멘트, 다음 연습 | → lesson |
| s-lesson | 1:1 레슨 예약 | 미니 프로필, 방식(대면/온라인 + 장소·가격), 달력(2026-12~2027-02, 일요일·마감일 비활성), 시간 8칸(마감 취소선), "받은 코멘트·악보가 자료로 전달", KST 안내, 24시간 전 무료 취소, CTA | → pay |
| s-board ★ | 일정 | 대회·입시·오디션 일정 목록(구독) — 세부 미확인 | |
| s-my | 마이 | 내 미니 프로필, 선생님 배너(가입 / 심사 중 / 선생님 모드 전환), 내 활동(내 신청, 결제 내역, 찜), 설정(알림, 내 파일, 고객센터) | → orders/pays/fav★/set★/files★/help★/join |
| s-pays | 결제 내역 | 건별 제목·날짜·카드·주문번호·금액·승인/취소 | |
| s-noti ★ | 알림함 | `.li.nt`(새 알림 점, 종류 라벨, 본문) | |
| s-fav ★ | 찜한 선생님 | 선생님 목록 | |
| s-uprof ★ | 내 프로필(수강생) | 생년월일(나이 → 수업 나이 필터), 관심 분야 등 | |
| s-files ★ | 내 파일 관리 | 올린 영상·악보 목록/삭제 | |
| s-help ★ | 고객센터 | FAQ 아코디언(`.faq details`), 1:1 문의 | |
| s-set ★ | 설정 | 알림 토글, 로그아웃/탈퇴 | |
| s-notes ★ | 코멘트 노트 | 선생님이 판매하는 코멘트 노트(곡별 구매) | → pay(kind=notes) |
| s-shop ★ | (패치에 id만 보임) | 악보 구매 목록 추정 | |
| s-join | 선생님 가입 1–4 | 진행 바 4칸. 1 기본 정보(활동명·악기·직함·소개·경력), 2 학력/재직 서류 업로드(+학교 선택 `schrow`), 3 소개 영상(유튜브 링크/직접 업로드, 6개, 순서·대표·숨김·삭제), 4 가격(비워도 됨)+약관 → 심사 신청 | → joindone |
| s-joindone | 심사 신청 완료 | 서류·영상·프로필 공개 상태 3줄 | → my |

### 1.3 선생님 화면

| id | 이름 | 보여 주는 것 | 이동 |
|---|---|---|---|
| s-pro | 선생님 홈 | "○○ 선생님, 오늘 할 일이에요", **할 일 카드**(새 레슨 예약 요청 N · 마감 하루 안 코멘트 N · 수정 요청 답하기 N), 기간 종료 배너(`v34b`: N일 남음, 알았어요/기간 늘리기), 새 예약 요청 행(거절/시간·장소 변경/확정), 다가오는 레슨 2, 요청 그룹(수정 요청 · 새 요청 · 작성 중, 각 3개+모두 보기), 접수 잠시 막기 토글 | → treqs / treq / tlessons |
| s-treqs | 받은 요청 | 탭: 할 일 · 대기 · 완료 (개수). 카드: 라벨(수정 요청/새 요청/작성 중/자료 요청/보냄), 마감 D-n(5일 이내 빨강), 제목, 학생·목표·매체 | → treq |
| s-treq | 요청 상세 | 상태+D-n, 제목, 학생·목표, 보완 요청 중 메시지, 학생 질문, 연주 재생(다운로드 불가), "한 영상 한 곡" 안내, 악보 v1(내려받기)+내 수정본들, 이 학생 지난 코멘트, **마감 하루 미루기(악보당 1회)**, 자료 보완 요청(사유 칩 4 + 메모), 코멘트 쓰기 | → twrite |
| s-twrite | 코멘트 작성 | 자동 저장 배지, 마감, 플레이어(현재 시간), 악보 버전 탭(v1 원본/v2.. 내 수정본), 악보 SVG 탭→번호 핀 시트(마디·영상 시간·코멘트), 고친 악보 올리기/내려받기, 번호 코멘트 목록(삭제), 시범 영상·음성(≤3, 5분), 총평, 항목별 평가 슬라이더 5(0–10, 0.5), 다음 2주 연습 3칸, 임시 저장/미리 보기/보내기. 후기 레이어: 필기 이미지 업로드(`nimgs`), 평점·한줄평 선택 | |
| s-tlessons | 레슨 | 예약 요청(확정/거절/시간·장소 변경 제안 + 주소 입력), 확정된 레슨(지난 건 "완료 처리"), 주간 가능 시간(`__v8sch`), 달력에서 **하루 레슨 일괄 옮기기**(날짜 선택 → 겹침 확인 → 학생별 시간 변경 → 확인 → 학생 N명에게 제안, 48시간 무응답 시 취소·환불), 하루 전체 취소/개별 취소(재확인) | |
| s-tsettle | 정산 | 이번 달 정산 예정 카드(금액, 지급일, 코멘트 N건/레슨 N건 소계), 이번 달 내역(예정/확정/제외), 지난 정산(월, 지급일, 금액, 확정/지급 완료), 정산 계좌(마스킹, 변경 → 운영 확인) | |
| s-tprof | 내 정보 | 미니 프로필+인증 배지, 내 프로필 미리보기, 소개 영상 관리, **내 가격**(연주 코멘트 곡당 + 4분 초과 분당, 대면 60분, 온라인 60분 — 1천 원 단위 수정 시트), 내 악보 판매(실용음악), **수업하는 나이**(4체크, 최소 1), **커리큘럼 · 진행 방식**(선택, 과정명·설명·단계 ≤8 편집 시트, 비우기), **취미 카드**(한마디 40자, 보일 항목 2개 선택: 취미 레슨 경력/다뤄 주는 곡/수업 시간/후기 키워드, 취미 코멘트 가격 2–5만), 접수 설정(주간 한도/무제한, 잠시 막기), 프로필(소개·경력 수정, 인증 서류, 받은 리뷰), 학생 화면으로 전환 | |
| s-tnotes / s-tnup ★ | 내 코멘트 노트 / 노트 올리기 | 판매 노트 관리 | |

시트형 보조 흐름(화면 아님): PG 결제창, 파일 고르기(앱 녹화/기기/예시), 가격 수정, 재신청 10% 할인(시안에서 비활성 `return;`), 레슨 기간 종료(30/10/2일 전) 연장 제안, 클래시카서울 쿠폰, 편곡·작곡 악보 구매/미리보기/올리기.

---

## 2. 화면별 데이터 · 동작 → API 매핑

표기: ✅ 있음 · ⚠️ 있으나 필드/쿼리 부족 · ❌ NEEDS-API

### 2.1 공통 · 인증
| 동작 | API |
|---|---|
| 카카오/네이버 로그인 | ✅ `POST /auth/kakao`, `POST /auth/naver` → Firebase custom token (앱 `Api.loginKakao/Naver`는 아직 notReady) |
| 지원 로그인 목록 | ✅ `GET /auth/providers` |
| 내 정보 | ✅ `GET /auth/me`, `GET/PATCH/DELETE /me` |
| 푸시 토큰 | ✅ `POST/DELETE /me/push-tokens` |
| 약관 동의 기록 | ❌ `POST /me/consents {terms:[{key,version,agreed}]}` — 동의 이력 테이블 없음(확인 필요) |

### 2.2 홈 · 탐색 (v11)
| 데이터/동작 | API |
|---|---|
| 장르·악기 탭 | ✅ `GET /categories` (부모=장르, 자식=악기) |
| 선생님 목록·검색·정렬 | ⚠️ `GET /experts?categoryId&q&schoolId&relation&gender&ageBand&professor&verified&sort(recent|rating|reviews|comments|price)&cursor&limit` — 시안 정렬 "회신 빠른 순", "추천순" 없음 |
| 카드 필드: 사진, 이름, 직함/학교·역할, ★평균, 후기 수, 최저가 | ⚠️ 목록 응답에 평균 평점·후기 수·최저가·대표 사진 포함 여부 확인 필요(`/experts/:id/reviews`는 상세 전용) |
| 큐레이션 줄 5개 + 맞춤 줄 | ❌ `GET /home/rows?categoryId&level&piece&modes=c,on,off` → `{rows:[{key:'major'|'new'|'face'|'loved'|'beg'|'fit', title, desc, total, experts:[ExpertCard]}]}`. 대안: `/experts`에 `tag=major|new|face|loved|beg` 필터 + `hasOffline/hasOnline` 추가. 줄 기준값(후기 100+, 신규=<60건, 유학 학교 목록)은 하드코딩 말고 `app_settings` |
| 빠른 칩(대면·교수·초보 환영·신규) | ⚠️ 교수 ✅(`professor=1`), 대면/초보/신규 ❌ → `/experts`에 `offline=1`, `beginner=1`, `new=1` |
| 대면 지역 select | ❌ `region` 필터 + 지역 목록(`GET /experts/regions?categoryId`). 지금 장소는 `expert_services.lesson_options` 자유 텍스트 |
| 수업 나이 필터(내 나이로 자동) | ❌ `expert_profiles.teach_ages text[]` (kid/ele/teen/adult) + `/experts?age=…`; 학생 생년은 `student_profiles`에 없음 → `birth_date` 추가 필요 |
| 곡/작곡가 매칭(맞춤 순서만) | ❌ `expert_repertoire`(작곡가) 또는 `GET /experts?piece=` 가중치. 시안도 고정 가짜값 — 정책 확인 필요 |
| 맞춤 추천 저장 | 로컬 우선(`shared_preferences`). 서버 동기화는 ⚠️ `student_profiles.level/goals` 재사용 가능(`PATCH /me`?) — 방식(modes)·곡 필드 없음 |
| 찜 토글 / 찜 개수 / 찜만 보기 | ✅ `PUT/DELETE /me/favorites/:expertId`, `GET /me/favorites/ids`, `GET /me/favorites` |
| 오픈 알림 받기(선생님 없는 분야) | ✅ `POST /categories/:id/notify-open` |
| 취미 행(한마디, 항목 2개, 취미 코멘트 가격) | ❌ `expert_profiles.hobby_card jsonb {msg, show[2], yrs, song, time}` + 취미 가격(서비스 별도 or 필드). "후기 키워드"는 `reviews.tags` 집계로 가능 |

### 2.3 선생님 프로필 · 신청
| 데이터/동작 | API |
|---|---|
| 프로필 기본·KPI | ✅ `GET /experts/:id`, ✅ `GET /experts/:id/reviews`(평균·수), ⚠️ 평균 회신일 집계 없음 |
| 인증 배지·학교 | ✅ `GET /experts/:id/credentials` |
| 소개 영상 | ✅ (credentials 응답 / `expert_media`) — 재생은 `GET /media/:id/access` |
| 접수 가능 여부 | ✅ `GET /experts/:id/intake` |
| 서비스 탭(코멘트/온라인/대면 가격·장소) | ✅ `GET /experts/:id/services` (`kind=crit|lesson|note`, `lesson_options{offline{priceKrw,location},online{priceKrw}}`). 진행 단계·받는 것 문구는 앱 상수(종류별 고정) |
| 4분 초과 분당 요금 | ❌ crit 서비스에 `extraPerMinKrw`, `baseMinutes` 없음 — 정책(19장) 확인 필요 |
| 커리큘럼 | ❌ `expert_profiles.curriculum jsonb {title, how, steps:[[period,text]] ≤8}` 또는 서비스별. 읽기는 `/experts/:id`, 쓰기 `PATCH /experts/profile` |
| 수업하는 나이 | ❌ 위 `teach_ages` |
| 찜 | ✅ |
| 신청 생성 | ✅ `POST /orders {serviceId}` → ✅ `POST /uploads/presign` → 업로드 → ✅ `POST /uploads/complete` → ✅ `POST /orders/:id/submissions {mediaId, scoreMediaId, note}` |
| 곡명·목표·질문·여러 곡 | ⚠️ submission `note`만. `pieceTitle`, `goal`, 곡 여러 개(곡당 과금) 필드 없음 |
| 영상 길이 기반 금액 | ❌ 서버가 업로드 길이로 금액 계산하려면 media 길이 메타 + 주문 금액 재계산 필요 |

### 2.4 결제
| 동작 | API |
|---|---|
| 결제 준비 / 승인 / 웹훅 | ✅ `POST /payments/prepare`, `POST /payments/confirm`, `POST /payments/webhook` (Toss). 앱은 Toss 결제위젯/브라우저 결제 → confirm. `Api.pay`는 notReady |
| 결제 내역 | ✅ `GET /me/payments` |
| 영수증 | ⚠️ Toss receipt URL을 응답에 넣는지 확인 |

### 2.5 내 신청 · 결과
| 데이터/동작 | API |
|---|---|
| 목록 | ✅ `GET /orders?role=buyer&kind&status&cursor` |
| 상세·진행 단계 | ✅ `GET /orders/:id` (+ status history?) |
| 취소·환불 | ✅ `POST /orders/:id/cancel` |
| 보완 요청 후 다시 올리기 | ✅ `POST /orders/:id/submissions` (새 버전) |
| 결과: 번호 코멘트(마디·시간·위치) | ✅ `GET /submissions/:id/comments` (`target_type` time/position/general) |
| 필기 악보 이미지(쪽) · 평점 · 한줄평 | ✅ comments(첨부+쪽 번호) + `order_feedbacks`; 앱 `feedbackPages` notReady |
| 고친 악보 버전 · 시범 영상 | ⚠️ comments 첨부로 표현 가능한지 확인(버전 v1/v2 개념 없음) |
| 총평 · 항목별 5점수 · 다음 2주 연습 · 심사위원 관점 | ⚠️ 총평=general 코멘트 가능, **항목별 점수 5개·연습 과제 3개 구조 없음** → `order_feedbacks`에 `scores jsonb`, `todo text[]` 추가 or general 코멘트로 단순화(사용자 확인) |
| 확정 · 리뷰 | ✅ `POST /orders/:id/complete`, `POST /orders/:id/review {stars,tags,body}` |
| 추가 질문 | ✅ `POST /orders/:id/question` / 답 `.../question/answer` |
| 문제 신고 | ✅ `POST /orders/:id/report-issue` |
| 문의하기 | ✅ `POST /me/inquiries` |

### 2.6 레슨 예약 (수강생)
| 데이터/동작 | API |
|---|---|
| 예약 생성 | ✅ `POST /orders {serviceId, lesson:{mode, startsAt, ...}}` |
| **예약 가능 날짜·시간 슬롯** | ❌ `GET /experts/:id/availability?mode&from&to` → `{tz:'Asia/Seoul', days:[{date, slots:[{start, available}]}]}`. 선생님 주간 가능 시간 저장 `PUT /experts/profile/availability {weekly:[{dow, start, end}], exceptions}` 도 없음 |
| 화상 레슨 입장 | ✅ `POST /orders/:id/lesson/room` (LiveKit, 이미 앱에 화면 있음) |
| 레슨 취소 | ✅ `POST /orders/:id/cancel` (24시간 규칙은 서버 정책값) |
| 기간 종료 안내 · 연장 | ❌ "레슨 기간" 개념(패키지/주 단위) 자체가 없음 — 정책 확인 후 `lesson_packages` 설계 |

### 2.7 마이 · 기타
| 화면 | API |
|---|---|
| 알림함 | ✅ `GET /me/notifications`, `POST /me/notifications/read` (`link`가 웹 해시 → 앱 딥링크 매핑 필요) |
| 알림 설정 | ✅ `GET/PUT /me/notification-settings` |
| 내 파일 | ✅ `GET /me/files`, `DELETE /me/files/:id` |
| 고객센터 | ✅ `GET /faqs`, `GET/POST /me/inquiries`, `POST /reports` |
| 일정(board) | ✅ `GET /schedules`, `GET /me/schedules`, `PUT/DELETE /me/schedules/:id` |
| 코멘트 노트 | ✅ `GET /notes`, `/notes/:id`, `/notes/:id/pages`, `/notes/purchased` (구매는 `POST /orders` kind=note) |
| 편곡·작곡 악보 판매(실용음악) | ⚠️ `notes`로 수용 가능한지 확인(종류 작곡/편곡, 형태, 저작권 체크) — 아니면 ❌ |
| 쿠폰(제휴) | ❌ 쿠폰 테이블·API 없음 (확인 필요, MVP 밖일 수 있음) |
| 수강생 생년월일 | ❌ (`PATCH /me` 필드 추가) |

### 2.8 선생님 모드
| 데이터/동작 | API |
|---|---|
| 가입 1–4 | ✅ `POST/PATCH /experts/profile`, `PATCH /experts/profile/details`, `PUT /experts/profile/schools`, `GET /schools`, `POST/DELETE /experts/profile/documents`, `POST/DELETE /experts/profile/media`, `POST /experts/profile/submit` |
| 소개 영상 순서·대표·숨김 | ❌ `PATCH /experts/profile/media/:id {sortOrder, isMain, hidden}` |
| 홈 할 일 카운트 | ⚠️ `GET /orders?role=expert&status=…` 여러 번 호출로 가능. 권장: ❌ `GET /experts/profile/dashboard` → `{lessonRequests, dueToday, revisionAnswers, upcoming[]}` |
| 접수 막기 · 주간 한도 | ✅ `GET/PUT /experts/profile/intake` |
| 요청 목록/상세 | ✅ `GET /orders?role=expert`, `GET /orders/:id`, `GET /orders/:id/submissions` |
| 마감 D-n | ⚠️ 주문에 `due_at` 노출 여부 확인 |
| 마감 하루 미루기(1회) | ❌ `POST /orders/:id/extend-deadline` (1회 · 1일, 학생 알림) — 정책 확인 |
| 보완 요청 | ✅ `POST /orders/:id/revision-request {reason}` |
| 작성 시작/완료 | ✅ `POST /orders/:id/review/start`, `/review/finish` |
| 번호 코멘트 CRUD | ✅ `POST /submissions/:id/comments`, `PATCH/DELETE /comments/:id` |
| 평점·한줄평 | ✅ `PUT /orders/:id/feedback` |
| 항목 점수·연습 과제·고친 악보 버전·시범 영상 | ⚠️/❌ 위 2.5와 동일 |
| 이 학생 지난 코멘트 | ❌ `GET /orders?role=expert&buyerId=` 필터 없음 |
| 레슨 확정/거절/완료 | ✅ `POST /orders/:id/lesson/confirm|reject|complete` |
| 시간·장소 변경 제안 / 일괄 옮기기 | ❌ `POST /orders/:id/lesson/propose {startsAt, location?}` + 학생 수락 `.../lesson/accept-proposal`; 일괄은 앱에서 반복 호출 |
| 정산 | ✅ `GET /settlements`, `GET /settlements/:id` (지급일은 설정값 `settlement_payout_day`) |
| 정산 계좌 조회/변경 | ❌ `payout_accounts` 테이블은 있으나 선생님용 API 없음 → `GET/PUT /experts/profile/payout-account` |
| 가격 수정 | ✅ `POST /expert-services`, `PATCH /expert-services/:id`, `GET /experts/profile/services` |
| 받은 리뷰 | ✅ `GET /experts/:id/reviews` |
| 커리큘럼 · 수업 나이 · 취미 카드 | ❌ (2.2/2.3 참조) |
| 재신청 10% 할인 | ❌ (시안에서도 꺼 둠 — 구현 보류) |

---

## 3. 디자인 토큰 (브랜드북 레이어 기준)

v10 CSS 본체(1751–7249)를 못 읽어서, 아래는 v4/v5 레이어 + 마지막 패치(v30–v42, v11)에서 **실제로 최종 적용되는 값**으로 정리했다. v10 원본과 대조 필요.

### 3.1 색
| 토큰 | 값 | 용도 |
|---|---|---|
| ink | `#191917` | 본문, 기본(검정) 버튼, 선택 칩/탭 배경 |
| paper / soft | `#F3F2ED` | 박스·요약 배경, 검정 버튼 글자색 |
| bg | `#EBEAE4` | 바깥 배경, 사진 placeholder |
| line | `#D8D8D1` | 테두리·구분선 (v11 카드: `#EBEAE5`, `#E2E1DB`) |
| sub | `#4A4A45` | 보조 글자 |
| mute | `#6B6B65` (v11: `#8A8A83`, `#77776F`) | 3차 글자 |
| faint | `#94948D` / `#C9C8C1` | 비활성, 체크 테두리 |
| orange (au/pen/gold) | `#FB4913` | 브랜드 포인트: 선택 탭 밑줄, 찜 on, NEW·긴급 숫자, 수정 요청 강조, 녹화 버튼 |
| orangeDeep (au2) | `#C4360A` | 텍스트용 오렌지(라벨·링크·작은 강조) |
| orangeSoft (penS) | `#FFF0E9` / `#FFF7F4` | 도착 배너, 수정 요청 카드 배경 |
| peach | `#FFD2BF` | 어두운 배경 위 강조(인트로, 썸네일) |
| ok / okSoft | `#4F6B3A` / `#F1F4EA` (v11 태그 `#2F6B4F`) | 완료 상태 |
| danger | `#E5322D` | 마감 임박 D-n |
| kakao / naver | `#FEE500`(글자 `#191919`) / `#03C75A`(흰 글자) | 로그인 버튼 |
| overlay | `#19191799` | 시트 배경 |

### 3.2 글꼴
- 본문: **Pretendard** (fallback Noto Sans KR). `word-break: keep-all`, line-height 1.5 (긴 글 1.65–1.75).
- 워드마크·숫자·로마자 라벨: **Bodoni Moda** (`--wm`, `--lat`), lining nums. 로고 27px/500.
- 제목 세리프: Noto Serif KR (`--serif`, h2 23px/500, 프로필 이름 30px). v11 홈은 산세리프 16.5px/700로 회귀 — v10 브랜드북에서 세리프 유지 범위 확인 필요.
- 손글씨: Nanum Pen Script (악보 주석, 서명).
- 크기 스케일: 10.5 · 11.5 · 12 · 12.5 · 13.5 · 14 · 15 · 16.5 · 17 · 21 · 23 · 30.
- 섹션 머리(h3): 12px/600, letter-spacing .14em, 오렌지(`#C4360A`), 오른쪽 1px 선.

### 3.3 모서리 · 간격
- 최종 패치 기준 radius: 칩/필 `999`, 버튼·카드 `12`, 작은 버튼 `8`, 입력 `12`, 박스 `14`, 홈 카드 이미지 `12`, 스포트라이트 `20`, 프로필 사진 `20`(84×84), 상태 태그 `6`. (v4는 0px 각진 스타일이었으나 v30 이후 패치·v11은 둥근 값 — v10 브랜드북 확인 후 하나로 고정)
- 화면 좌우 패딩 22, 섹션 간 24–30, 카드 내부 14–16, 리스트 행 높이 패딩 12–16, 가로 스크롤 카드 간격 10.

### 3.4 버튼
| 종류 | 스타일 |
|---|---|
| Primary(CTA, 단 하나) | 배경 `#191917`, 글자 `#F3F2ED`, 높이 56(화면 하단 sticky) / 48–50(시트), 15px/600, letter-spacing .06em, 위로 흰 그림자 페이드. 비활성: 배경 `#D8D8D1`, 흰 글자 |
| Secondary(btn2) | 흰 배경, 1px `#D8D8D1`(v11 `#191917` 외곽선 변형: "모두 보기"), 높이 50, 14px/600 |
| Danger(btn2.rd) | Secondary + 글자 `#FB4913` |
| 작은 버튼(sbtn/req) | 흰 배경, 1px `#D8D8D1`, radius 8, 12px/600, 패딩 6×11 |
| 텍스트 링크(chg/tlink) | 12–12.5px, `#C4360A` 또는 밑줄 |
| 칩(선택형) | 기본 흰 배경+1px line, 선택 시 ink 배경+흰 글자 |
| 탭(밑줄형) | 글자 mute, 선택 시 ink+600, 1.5–2px 오렌지 밑줄 |
| 토글(tg) | 44×26, off `#D8D8D1`, on ink(일부 패치 `#FB4913`) |

### 3.5 카드 · 컴포넌트
- 홈 미니 카드: 폭 104, 1:1 이미지 r12, 좌하단 태그(흰/검정/초록, 10px/700), 우상단 찜 26px 원형, 이름 13.5/700, 한줄 11.5 sub, 메타 11.5 mute.
- 결과 행(`lnrr`): 높이 144, 사진 58×74, dl 2열(라벨 26px), 칩 배경 `#F3F2ED`, 곡 매칭 칩 `#FBEEE8`/`#C4360A`.
- 맞춤 추천 CTA 카드: `#F3F2ED` r16, 오른쪽 검정 작은 버튼.
- 서비스 탭: 3분할 세그먼트(r12, 선택 ink), 패널 r14 1px line, 단계 원형 번호(20px soft), 받는 것 ✓(오렌지).
- 요청 카드(v32q): r12, 1px `#E5E5E5`; 수정 요청 = 오렌지 테두리 + 왼쪽 4px + `#FFF7F4`; 작성 중 = 점선 + `#F6F6F6`; 라벨 칩 11px/700 r6.
- 상태 배지(st): 10.5px/600, 1px 테두리, 변형 g(초록)/r(빨강)/k(검정 채움)/y(오렌지).
- 바텀시트: 상단 1px 오렌지 선, 위쪽 눈금 패턴, 제목 18px, 닫기 ×, 최대 86% 높이.
- 토스트: ink 배경, 13px, 하단 100px.
- 진행 단계(steps): 7px 점 + 1px 선, 완료 오렌지.
- 아이콘: 선형 21px stroke 1.3 (이모지 아이콘은 v1 잔재 — 쓰지 않음).

---

## 4. 현재 Flutter 앱과 비교

### 4.1 있는 것 (apps/mobile/lib, 1,715줄)
| 파일 | 내용 | v12 대비 |
|---|---|---|
| `app/theme.dart` | Palette: **v4 골드+짙은 초록(#23473D) 버튼** | ❌ 브랜드북과 다름 → 전면 교체 |
| `app/shell.dart` | 수강생 4탭/선생님 5탭 + 초록 modebar | ✅ 구조 일치, 스타일·modebar 위치 교체 |
| `app/routes.dart` | teacher, request, order, submit, result, lesson, join, notifications, lessonRoom | 부분 |
| `core/api/api_client.dart`, `api.dart` | Firebase ID 토큰 헤더 클라이언트, 다수 `notReady` | ⚠️ 서버에 이미 있는 API가 notReady로 남음(아래 4.3) |
| `core/auth/auth_state.dart` | 사용자·teacherMode | ✅ |
| `core/ui/widgets.dart` | AsyncView, EmptyState, SectionTitle, Headline, LineCard, SoftBox, StatusTag | 재스킨 필요 |
| `features/home/home_screen.dart` | 로고, 벨, 가짜 검색, 카테고리 칩, 3단계 안내, 세로 목록 ExpertCard | ❌ v11 홈(줄·맞춤·결과 모드) 아님 |
| `features/experts/teacher_screen.dart` | 프로필 + 서비스 | ⚠️ 커리큘럼·서비스 탭·나이·영상·KPI 없음 |
| `features/request/request_screen.dart` | 주문 생성 + 업로드 자리(notReady) | ⚠️ 파일 선택/녹화 패키지 없음 |
| `features/orders/order_screens.dart` | OrdersScreen(role), OrderScreen, SubmitScreen, ResultScreen | ⚠️ 결과 화면 기본형 |
| `features/my/my_screens.dart` | MyScreen(로그인 이미지 버튼), JoinScreen | ⚠️ 가입 4단계 중 일부 |
| `features/pro/pro_screens.dart` | ProHome, ProLessons, ProSettlement, ProProfile (뼈대) | ⚠️ |
| `features/lesson/lesson_screens.dart` | LessonScreen, ScheduleScreen, NotificationsScreen (뼈대) | ⚠️ |
| `features/lesson/lesson_room_screen.dart` | LiveKit 화상 레슨 | ✅ (시안에 없는 추가 화면) |

의존성: `material_ui`, `cupertino_icons`, `livekit_client`만. 폰트 에셋 없음(Pretendard/Bodoni 미등록).

### 4.2 없는 것 (만들어야 할 화면/부품)
- 인트로, 로그인(카카오/네이버 실제 연결 + 약관 시트).
- 홈 v11 전체: 장르 세그먼트, 악기 탭, 검색 시트, 예시 카드, 가로 줄 5개 + 맞춤 줄, 결과 모드(빠른 칩, 상세 필터 시트, 지역·정렬, 페이지네이션), 맞춤 추천 3문항 시트(로컬 저장), 취미 행.
- 선생님 프로필: KPI, 영상 줄 + 재생, 수업 나이, 커리큘럼, 서비스 탭 패널, 샘플 보기, 찜.
- 영상 코멘트 신청/결과(코치형), 신청 화면의 곡·목표·질문·가이드, 파일 선택/앱 녹화.
- 결제 확인 → Toss 결제 → 결제 완료, 결제 내역.
- 신청 상세 진행 단계·보완 재업로드·취소 시트, 결과 화면(플레이어+번호 마커, 필기 악보 쪽 넘김, 총평, 평가 바, 연습 과제, 추가 질문, 확정·리뷰 시트).
- 레슨 예약 달력·시간 슬롯.
- 마이 하위: 찜, 알림 설정, 내 파일, 고객센터(FAQ/문의), 설정, 수강생 프로필, 일정(board), 코멘트 노트.
- 선생님: 홈 할 일 카드, 요청 탭 3분류, 요청 상세(마감 미루기·보완 요청), 코멘트 작성(악보 탭 핀, 버전, 시범 영상, 슬라이더), 레슨 확정/거절/변경 제안/일괄 옮기기, 정산 카드·계좌, 내 정보(가격 시트, 수업 나이, 커리큘럼 편집, 취미 카드, 접수 설정, 영상 관리).
- 공통 부품: BrandButton(primary/secondary/danger/small), ChipTab/UnderlineTab, StatusBadge, BottomSheet 스타일, Toast, ExpertMiniCard(104), ExpertRow(144), SectionHeader(오렌지 레터스페이싱), StepsIndicator, Toggle.

### 4.3 바로 연결 가능한데 앱에서 notReady인 것
`notifications` → `GET /me/notifications` · `favorites` → `GET /me/favorites` · `expertReviews` → `GET /experts/:id/reviews` · `askFollowUp` → `POST /orders/:id/question` · `writeReview` → `POST /orders/:id/review` · `loginKakao/Naver` → `POST /auth/kakao|naver` · `settlements` → `GET /settlements` · `schedule` → `GET /schedules` · `expertLessons`/`lessons` → `GET /orders?kind=lesson&role=…` · `pay` → `/payments/prepare` + `/payments/confirm` · `feedbackPages` → `GET /submissions/:id/comments` + `GET /orders/:id`(feedback).

### 4.4 패키지 (도입 전 사용자 승인 필요 — 스택 변경 아님, 의존성 추가)
`firebase_core`/`firebase_auth`/`firebase_messaging`(이미 계획 스택), `kakao_flutter_sdk_user`, `flutter_naver_login`, `tosspayments_widget_sdk_flutter`(또는 webview 결제), `file_picker`, `image_picker`/`camera`, `video_player`, `shared_preferences`, `pdfx`(악보 보기). 폰트: Pretendard, Bodoni Moda, Noto Serif KR, Nanum Pen Script(OFL) 에셋 등록.

---

## 5. NEEDS-API 요약 (우선순위)

1. **레슨 가능 시간/슬롯** — `GET /experts/:id/availability`, `PUT /experts/profile/availability` (예약 흐름 막힘)
2. **홈 큐레이션 필터** — `/experts`에 `offline/online`, `new`, `beginner`, `region`, `age`, `sort=fast`, 카드용 평균 평점·후기 수·최저가 포함(또는 `GET /home/rows`)
3. **프로필 확장 필드** — `curriculum jsonb`, `teach_ages text[]`, `hobby_card jsonb`(+취미 코멘트 가격), 학생 `birth_date`
4. **코멘트 결과 구조** — 항목별 점수 5개 · 다음 연습 3개 · 고친 악보 버전 · 시범 영상(첨부 종류) 저장 위치
5. **선생님 운영** — 마감 1일 연장, 레슨 시간·장소 변경 제안/수락, 대시보드 카운트, 정산 계좌 조회·변경, 소개 영상 정렬·대표·숨김, `buyerId` 필터
6. 낮음/정책 대기 — 4분 초과 분당 요금, 레슨 기간(패키지)·종료 안내·연장, 재신청 할인, 쿠폰, 편곡·작곡 악보 판매(notes 재사용 여부), 약관 동의 이력

## 6. 확인 필요한 정책 (기획서 19장 성격 — 하드코딩 금지, 설정값으로)
- 코멘트 기본 길이(4분)·초과 분당 금액, 도착 기한(5일)·지연 시 전액 환불, 보완 요청 시 기한 정지.
- 마감 미루기 횟수/일수(1회·1일), 선생님 답변 기한(수정 요청 3일, 예약 확정 18–24시간), 일괄 옮기기 무응답 48시간 → 취소·환불.
- 레슨 무료 취소 24시간 전, 레슨 가격 단위(1천 원 vs 1만 원 — 시안 안에서도 두 값 혼재).
- 홈 줄 기준(신규 <60건, 후기 많은 ≥100, 유학 학교 목록), 취미 코멘트 기본가(기본가의 40%, 최저 2만).
- 교수 선생님은 중·고등부터만 받는다는 기본값(시안의 가정) 여부.
- 디자인: 각진(0px, v4) vs 둥근(8–14px, v30+·v11) 최종안, 세리프 제목 유지 범위 → v10 브랜드북 원문 확인.

## 7. 다음 작업 제안 (Flutter)
1. 테마 교체(Palette → 3.1 토큰, 폰트 에셋, 버튼/칩/탭/시트 테마) + 공통 부품.
2. 4.3의 notReady 연결(서버 변경 없이 가능) + 위젯 테스트.
3. 홈 v11(서버 필터 생길 때까지 `/experts` + 클라이언트 필터, 맞춤은 로컬 저장).
4. 프로필 서비스 탭 · 신청 · Toss 결제 · 결제 완료 · 내 신청 상세.
5. 결과 화면 · 리뷰/추가 질문 → 선생님 요청/작성 화면.
6. 레슨 예약(슬롯 API 이후) · 선생님 레슨/정산/내 정보.
