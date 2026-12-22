@echo off
chcp 65001 >nul
rem 볼타(예금주 조회) API 키를 Secret Manager에 넣고 API 서버(lessonnote-api)에 연결한다.
rem 키는 https://developers.bolta.io 에서 만든다. 이 창에만 붙여 넣는다(채팅 · 메일에 붙이지 않는다).
rem DEV에는 테스트 키(무료, 정해진 계좌 1000000001 홍길동 등만 조회), LIVE에는 라이브 키(찾은 계좌당 50원)를 쓴다.
rem 사용법(레포 루트에서):  scripts\set-bolta-key.cmd           ← DEV
rem                          scripts\set-bolta-key.cmd live      ← LIVE — 하기 전에 Claude/팀에 알릴 것
setlocal EnableDelayedExpansion
set PROJECT=project-masters-dev
if /i "%~1"=="live" set PROJECT=project-masters-live
set REGION=asia-northeast3
set SERVICE=lessonnote-api
set SECRET=bolta-api-key
set SA=lessonnote-api@%PROJECT%.iam.gserviceaccount.com

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
echo %PROJECT% 에 볼타 API 키를 넣어요.
set /p KEY=  볼타 API 키:
if "!KEY!"=="" ( echo 키가 비었어요. & goto :fail )
call gcloud.cmd secrets describe %SECRET% --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd secrets create %SECRET% --replication-policy automatic --project %PROJECT% >nul || goto :fail
<nul set /p "=!KEY!" | gcloud.cmd secrets versions add %SECRET% --data-file=- --project %PROJECT% >nul || goto :fail
call gcloud.cmd secrets add-iam-policy-binding %SECRET% --member serviceAccount:%SA% --role roles/secretmanager.secretAccessor --project %PROJECT% >nul || goto :fail
call gcloud.cmd run services update %SERVICE% --region %REGION% --project %PROJECT% --quiet --update-secrets "BOLTA_API_KEY=%SECRET%:latest" || goto :fail
echo 끝났어요(%PROJECT%). 이제 정산 계좌를 등록할 때 은행에 등록된 예금주와 비교해요.
pause
exit /b 0

:fail
echo 실패했어요. 위 메시지를 Claude에게 보여 주세요.
pause
exit /b 1
