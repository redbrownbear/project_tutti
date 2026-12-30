# 바깥 업체 연결 (키만 넣으면 켜지는 것 · 빼는 법)

2026-12-29 사용자: DEV에서 API 키만 넣으면 작동하게 미리 만들고, 나중에 쓰지 않는 업체는 코드째 뺀다. 그래서 업체마다 파일 하나로 둔다.
키는 채팅 · 저장소에 두지 않고 아래 스크립트로 Secret Manager에 넣는다(인자 없음 = DEV, `live` = LIVE — 사용자 허락 뒤에만).

| 일 | 업체 | 지금 | 키 넣기 | 켜는 스위치 | 뺄 때 지울 것 |
|---|---|---|---|---|---|
| 알림톡 · 문자 | 솔라피 | 만듦, 실제 키로는 확인 전 | `set-solapi-keys.cmd` | 정책 `text_alerts_enabled` | `modules/texts/`, 관리자 `pages/texts.js`, 0105 표 |
| 본인인증 | KG이니시스 통합인증 | 만듦, 실제 키로는 확인 전 | `set-inicis-keys.cmd` | 정책 `payout_identity_required` | `payouts/inicis.ts`, `lib/seed.ts` |
| 자동 송금 | 하이픈 입금이체(송금대행) | 만듦, 실제 키로는 확인 전 | `set-hyphen-keys.cmd` | 정책 `bank_auto_transfer_enabled` | `payouts/hyphen.ts`, 0111 표 |
| 예금주 확인 | 볼타 | 만듦 | `set-bolta-key.cmd` | 키가 있으면 켜짐 | `payouts/accountHolder.ts` |

## 알림톡 · 문자 (솔라피)
- 화면 알림(`notifications`)이 생길 때 종류(`event`)가 있으면 `/jobs/push`(1분)가 한 번만 보낸다. 실패해도 다시 보내지 않는다(두 번 가는 것보다 안 가는 쪽).
- 문구 · 종류는 `modules/texts/events.ts` 한 곳. 카카오에 등록한 템플릿과 글자가 같아야 하므로 바꾸면 템플릿도 다시 승인받는다.
- 템플릿 id가 없으면 문자로, 있으면 알림톡으로 보내고 카카오가 안 되면 솔라피가 문자로 바꿔 보낸다.
- 받는 사람이 알림톡을 껐거나 번호가 없으면 보내지 않는다. 밤 9시 ~ 아침 8시는 야간 동의한 사람에게만.
- DEV는 키를 넣어도 정책 `text_test_numbers`에 적은 번호로만 나간다.
- 환경 변수: `SOLAPI_API_KEY`, `SOLAPI_API_SECRET`(Secret), `SOLAPI_SENDER`(등록한 발신번호), `SOLAPI_PF_ID`(카카오 채널, 없으면 문자만).

## 본인인증 (KG이니시스 통합인증)
- 규격 https://manual.inicis.com/sa/auth.html. 이름은 SEED-CBC로 잠겨 오고 IV는 규격 문서에 없어 이니시스에 물어야 한다(pdev@kggroup.co.kr).
- 환경 변수: `INICIS_SA_MID`, `INICIS_SA_API_KEY` · `INICIS_SA_SEED_IV`(Secret), `INICIS_SA_RETURN_URL`(스크립트가 채움). 흐름은 `self-settlement.md`.
- 이니시스에 확인할 것: 결과 받을 주소가 웹 주소(lesson-link.co)와 달라도 되는지, 서버 IP 등록이 필요한지.

## 자동 송금 (하이픈 입금이체)
- 규격 https://www.hyphen.im/product-api/view?seq=100 (송금 `/hb0081000748`, 테스트 `/hb0082000748`, 이체결과조회 `/hb0081000749`). 하이픈이 발급한 가상계좌에 미리 넣어 둔 돈에서 나간다.
- 하이픈은 거래를 '보낸 날 + 6자리 일련번호'로만 구분한다. 지급 id와의 짝을 `hyphen_transfers`(0111)에 먼저 저장하고 보내며, 같은 지급은 두 번 보내지 못한다.
- 일련번호는 이 DB에서만 매긴다. 같은 가상계좌를 다른 환경 · 프로그램이 함께 쓰면 번호가 겹치니 쓰지 않는다.
- 성공은 `successYn=Y`만 믿는다. N(전문 실패) · W(시간 초과) · R(재시도 필요) · 응답 없음은 '결과 모름'으로 두고 관리자가 은행 내역을 보고 넣는다.
  하이픈 공식 응답코드표(2026-12-30 받음, 「송금대행」 시트)에서 송금 전에 거절된 것이 분명한 KS 코드 14개(잔액 부족, 한도 초과, 서비스 시간 아님 등)는 자동으로 실패 처리한다(`hyphen.ts`의 `REJECTED`).
  은행별 코드(받는 계좌 없음 등)는 은행마다 뜻이 달라, 가상계좌 은행이 정해지고 하이픈이 확인해 준 것만 `HYPHEN_FAIL_CODES`(쉼표로 구분)에 넣는다.
- 환경 변수: `HYPHEN_ENV`(DEV = test, LIVE = live — 서로 바꿔 넣으면 연결되지 않는다), `HYPHEN_USER_ID`, `HYPHEN_BANK_CODE` · `HYPHEN_ACCOUNT`(발급받은 가상계좌), Secret `HYPHEN_HKEY` · `HYPHEN_EKEY` · `HYPHEN_MSALT` · `HYPHEN_KSCODE` · `HYPHEN_COMP_CODE`.
- 하이픈에 확인할 것: 실패로 봐도 되는 응답 코드, 서버 IP 등록(필요하면 `setup-payple-nat.cmd` 방식의 Cloud NAT), 1회 · 1일 한도, 송금할 수 없는 시간, 건당 수수료.
