@echo off
chcp 65001 >nul
rem 솔라피(알림톡 · 문자) 키를 Secret Manager에 넣고 API 서버(lessonnote-api)에 연결한다.
rem 키는 솔라피 콘솔 > 개발 / 연동 > API Key 관리에서 만든다. 이 창에만 붙여 넣는다(채팅 · 메일에 붙이지 않는다).
rem 사용법(레포 루트에서):  scripts\set-solapi-keys.cmd           ← DEV(정책의 시험 번호로만 실제로 나간다)
rem                          scripts\set-solapi-keys.cmd live      ← LIVE — 하기 전에 Claude/팀에 알릴 것
setlocal EnableDelayedExpansion
set PROJECT=project-masters-dev
if /i "%~1"=="live" set PROJECT=project-masters-live
set REGION=asia-northeast3
set SERVICE=lessonnote-api
set SA=lessonnote-api@%PROJECT%.iam.gserviceaccount.com

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
echo %PROJECT% 에 솔라피 키를 넣어요.
set /p KEY=  API Key:
set /p SECRET=  API Secret:
set /p SENDER=  발신번호(솔라피에 등록한 번호, 숫자만):
set /p PF=  카카오 채널 연동 ID(pfId, 아직 없으면 엔터 - 문자만 보내요):
if "!KEY!"=="" ( echo API Key가 비었어요. & goto :fail )
if "!SECRET!"=="" ( echo API Secret이 비었어요. & goto :fail )
if "!SENDER!"=="" ( echo 발신번호가 비었어요. & goto :fail )
call :secret solapi-api-key "!KEY!" || goto :fail
call :secret solapi-api-secret "!SECRET!" || goto :fail
set PFARG=
if not "!PF!"=="" set PFARG=--update-env-vars "SOLAPI_PF_ID=!PF!"
call gcloud.cmd run services update %SERVICE% --region %REGION% --project %PROJECT% --quiet ^
  --update-secrets "SOLAPI_API_KEY=solapi-api-key:latest,SOLAPI_API_SECRET=solapi-api-secret:latest" ^
  --update-env-vars "SOLAPI_SENDER=!SENDER!" !PFARG! || goto :fail
echo.
echo 끝났어요(%PROJECT%). 남은 일은 관리자 웹에서 해요.
echo  1) 정책 - 운영 스위치 - 알림톡 · 문자 자동 발송 켜기 (DEV는 시험 번호도 적기)
echo  2) 알림톡 · 문자 메뉴에서 문구를 복사해 솔라피에 템플릿으로 등록하고, 승인된 템플릿 id 넣기
pause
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
exit /b 1
