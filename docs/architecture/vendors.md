# 바깥 업체 연결 (키만 넣으면 켜지는 것 · 빼는 법)

2026-12-29 사용자: DEV에서 API 키만 넣으면 작동하게 미리 만들고, 나중에 쓰지 않는 업체는 코드째 뺀다. 그래서 업체마다 파일 하나로 둔다.
키는 채팅 · 저장소에 두지 않고 아래 스크립트로 Secret Manager에 넣는다(인자 없음 = DEV, `live` = LIVE — 사용자 허락 뒤에만).

| 일 | 업체 | 지금 | 키 넣기 | 켜는 스위치 | 뺄 때 지울 것 |
|---|---|---|---|---|---|
| 알림톡 · 문자 | 솔라피 | 만듦, 실제 키로는 확인 전 | `set-solapi-keys.cmd` | 정책 `text_alerts_enabled` | `modules/texts/`, 관리자 `pages/texts.js`, 0105 표 |
| 본인인증 | KG이니시스 통합인증 | 만듦, 실제 키로는 확인 전 | `set-inicis-keys.cmd` | 정책 `payout_identity_required` | `payouts/inicis.ts`, `lib/seed.ts` |
| 자동 송금 | 하이픈 또는 기업은행 | **업체 규격서가 있어야 만들 수 있음**(받을 자리 `BankTransferClient`는 있음) | 규격서를 받은 뒤 | 정책 `bank_auto_transfer_enabled` | 해당 없음 |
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

## 자동 송금
- 규격서를 받으면 `send` · `lookup` 두 가지만 만들어 `index.ts`의 `transfer`에 넣는다. 승인 · 중복 방지 · 결과 확인 · 대량이체 파일은 이미 있다.
- 규격서 없이 전문을 추측해 만들지 않는다(돈이 나가는 기능). 고정 IP를 요구하면 `setup-payple-nat.cmd` 방식의 Cloud NAT를 쓴다.
