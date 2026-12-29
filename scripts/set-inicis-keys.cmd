@echo off
chcp 65001 >nul
rem KG이니시스 통합인증(선생님 정산 계좌 본인인증 · PASS 포함) 키를 Secret Manager에 넣고 API 서버(lessonnote-api)에 연결한다.
rem 상점아이디 · apikey는 통합인증 계약 때 받고, SEED IV(16글자)는 이니시스에 따로 물어본다(pdev@kggroup.co.kr).
rem 이 창에만 붙여 넣는다(채팅 · 메일에 붙이지 않는다). 넣으면 DEV의 연습용 인증 대신 진짜 인증 창이 뜬다.
rem 사용법(레포 루트에서):  scripts\set-inicis-keys.cmd           ← DEV
rem                          scripts\set-inicis-keys.cmd live      ← LIVE — 하기 전에 Claude/팀에 알릴 것
setlocal EnableDelayedExpansion
set PROJECT=project-masters-dev
if /i "%~1"=="live" set PROJECT=project-masters-live
set REGION=asia-northeast3
set SERVICE=lessonnote-api
set SA=lessonnote-api@%PROJECT%.iam.gserviceaccount.com

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
echo %PROJECT% 에 KG이니시스 통합인증 키를 넣어요.
set /p MID=  상점아이디(MID):
set /p KEY=  apikey:
set /p IV=  SEED IV(16글자):
if "!MID!"=="" ( echo 상점아이디가 비었어요. & goto :fail )
if "!KEY!"=="" ( echo apikey가 비었어요. & goto :fail )
if "!IV:~15,1!"=="" ( echo SEED IV는 16글자여야 해요. & goto :fail )
if not "!IV:~16,1!"=="" ( echo SEED IV는 16글자여야 해요. & goto :fail )
call :secret inicis-sa-api-key "!KEY!" || goto :fail
call :secret inicis-sa-seed-iv "!IV!" || goto :fail
for /f "delims=" %%u in ('gcloud.cmd run services describe %SERVICE% --region %REGION% --project %PROJECT% --format "value(status.url)"') do set API=%%u
if "!API!"=="" ( echo API 주소를 찾지 못했어요. & goto :fail )
call gcloud.cmd run services update %SERVICE% --region %REGION% --project %PROJECT% --quiet ^
  --update-secrets "INICIS_SA_API_KEY=inicis-sa-api-key:latest,INICIS_SA_SEED_IV=inicis-sa-seed-iv:latest" ^
  --update-env-vars "INICIS_SA_MID=!MID!" ^
  --update-env-vars "INICIS_SA_RETURN_URL=!API!/settlements/identity/return" || goto :fail
echo.
echo 끝났어요(%PROJECT%). 남은 일
echo  1) 관리자 - 오픈 점검에서 '정산 계좌 본인인증' 줄 확인
echo  2) 선생님 계정으로 정산 - 계좌 등록 - 본인인증 하기를 눌러 PASS로 한 번 인증해 보기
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
