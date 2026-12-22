@echo off
chcp 65001 >nul
rem 페이플 결제(국내결제) 키를 Secret Manager에 넣고 API 서버(lessonnote-api)에 연결한다.
rem 키는 페이플 파트너관리자 > 상점 정보 > 기본정보에서 복사해 이 창에 붙여 넣는다(채팅 · 메일에 붙이지 않는다).
rem 사용법(레포 루트에서):  scripts\set-payple-keys.cmd           ← DEV(project-masters-dev, 페이플 테스트 계정)
rem                          scripts\set-payple-keys.cmd live      ← LIVE(project-masters-live, 운영 키) — 하기 전에 Claude/팀에 알릴 것
rem 다시 실행하면 같은 Secret에 새 버전을 추가하고 서버를 그 값으로 바꾼다.
setlocal EnableDelayedExpansion
set PROJECT=project-masters-dev
set PENV=test
set WEB=https://dev.lesson-link.co
if /i "%~1"=="live" (
  set PROJECT=project-masters-live
  set PENV=live
  set WEB=https://lesson-link.co
)
set REGION=asia-northeast3
set SERVICE=lessonnote-api
set SA=lessonnote-api@%PROJECT%.iam.gserviceaccount.com

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
for /f "delims=" %%a in ('gcloud.cmd config get-value account 2^>nul') do echo gcloud 계정: %%a  ^(%PROJECT% 권한이 있는 회사 계정이어야 해요^)

echo.
echo %PROJECT% 에 페이플 키를 넣어요(PAYPLE_ENV=%PENV%). 파트너관리자 기본정보의 값을 붙여 넣어 주세요.
set /p CST=  파트너 ID(cst_id):
set /p CUST=  파트너 키(custKey):
set /p CLIENT=  클라이언트 키(clientKey):
set /p REFUND=  취소 키(refund key, 없으면 엔터):
if "!CST!"=="" ( echo 파트너 ID가 비었어요. & goto :fail )
if "!CUST!"=="" ( echo 파트너 키가 비었어요. & goto :fail )
if "!CLIENT!"=="" ( echo 클라이언트 키가 비었어요. & goto :fail )

rem Secret Manager는 보통 이미 켜져 있다(LiveKit 비밀). 켜는 권한이 없어도 계속한다
call gcloud.cmd services enable secretmanager.googleapis.com --project %PROJECT% >nul 2>&1
call :secret payple-cst-id "!CST!" || goto :fail
call :secret payple-cust-key "!CUST!" || goto :fail
call :secret payple-client-key "!CLIENT!" || goto :fail
set SECRETS=PAYPLE_CST_ID=payple-cst-id:latest,PAYPLE_CUST_KEY=payple-cust-key:latest,PAYPLE_CLIENT_KEY=payple-client-key:latest
if not "!REFUND!"=="" (
  call :secret payple-refund-key "!REFUND!" || goto :fail
  set SECRETS=!SECRETS!,PAYPLE_REFUND_KEY=payple-refund-key:latest
)

for /f "delims=" %%u in ('gcloud.cmd run services describe %SERVICE% --region %REGION% --project %PROJECT% --format "value(status.url)"') do set API=%%u
if "!API!"=="" ( echo API 주소를 찾지 못했어요. & goto :fail )

echo 서버에 연결(새 리비전)…
rem PowerShell · cmd에서 쉼표로 이은 env 값이 붙는 문제가 있어 변수마다 따로 준다
call gcloud.cmd run services update %SERVICE% --region %REGION% --project %PROJECT% --quiet ^
  --update-secrets "!SECRETS!" ^
  --update-env-vars "PAYPLE_ENV=%PENV%" ^
  --update-env-vars "PAYPLE_REFERER=%WEB%" ^
  --update-env-vars "PAYPLE_RESULT_URL=!API!/payments/payple/result" ^
  --update-env-vars "PAYMENT_PROVIDER=payple" || goto :fail

echo.
echo 끝났어요. 남은 일:
echo  1) 페이플 파트너관리자 ^> 기본정보 ^> 웹훅 URL: !API!/payments/payple/webhook
echo  2) 관리자 ^> 설정 ^> 오픈 점검에서 결제 줄 확인, 정책 payment_test_mode 끄기
echo  3) %WEB% 에서 코멘트 결제 한 번(테스트 카드는 24시간 안에 자동 취소)
pause
endlocal
exit /b 0

:secret
rem %1 = Secret 이름, %2 = 값. 없으면 만들고, 있으면 새 버전. 서버 계정에 읽기 권한
call gcloud.cmd secrets describe %1 --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd secrets create %1 --replication-policy automatic --project %PROJECT% >nul || exit /b 1
<nul set /p "=%~2" | gcloud.cmd secrets versions add %1 --data-file=- --project %PROJECT% >nul || exit /b 1
call gcloud.cmd secrets add-iam-policy-binding %1 --member serviceAccount:%SA% --role roles/secretmanager.secretAccessor --project %PROJECT% >nul || exit /b 1
echo   %1 저장
exit /b 0

:fail
echo 실패했어요. 위 메시지를 Claude에게 보여 주세요.
pause
endlocal
exit /b 1
