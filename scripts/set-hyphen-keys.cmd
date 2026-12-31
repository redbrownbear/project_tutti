@echo off
chcp 65001 >nul
rem 하이픈 입금이체(송금대행) 값을 Secret Manager에 넣고 API 서버(lessonnote-api)에 연결한다.
rem 값은 하이픈 계약 담당자 · 가입 메일로 받는다. 이 창에만 붙여 넣는다(채팅 · 메일에 붙이지 않는다).
rem 사용법(레포 루트에서):  scripts\set-hyphen-keys.cmd           ← DEV(하이픈 테스트용 주소 - 돈이 나가지 않는다)
rem                          scripts\set-hyphen-keys.cmd live      ← LIVE(진짜 송금) — 하기 전에 Claude/팀에 알릴 것
setlocal EnableDelayedExpansion
set PROJECT=project-masters-dev
set MODE=test
if /i "%~1"=="live" set PROJECT=project-masters-live
if /i "%~1"=="live" set MODE=live
set REGION=asia-northeast3
set SERVICE=lessonnote-api
set SA=lessonnote-api@%PROJECT%.iam.gserviceaccount.com

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
echo %PROJECT% 에 하이픈 값을 넣어요(%MODE%).
set /p HID=  하이픈 회원 아이디:
set /p HKEY=  Hkey:
set /p EKEY=  Ekey:
set /p MSALT=  msalt:
set /p KSCODE=  kscode:
set /p COMP=  compCode:
set /p BANK=  발급받은 가상계좌 은행코드(숫자 3자리):
set /p ACCT=  발급받은 가상계좌 번호(숫자만):
for %%V in (HID HKEY EKEY MSALT KSCODE COMP BANK ACCT) do if "!%%V!"=="" ( echo %%V 값이 비었어요. & goto :fail )
call :secret hyphen-hkey "!HKEY!" || goto :fail
call :secret hyphen-ekey "!EKEY!" || goto :fail
call :secret hyphen-msalt "!MSALT!" || goto :fail
call :secret hyphen-kscode "!KSCODE!" || goto :fail
call :secret hyphen-comp-code "!COMP!" || goto :fail
call gcloud.cmd run services update %SERVICE% --region %REGION% --project %PROJECT% --quiet ^
  --update-secrets "HYPHEN_HKEY=hyphen-hkey:latest,HYPHEN_EKEY=hyphen-ekey:latest,HYPHEN_MSALT=hyphen-msalt:latest,HYPHEN_KSCODE=hyphen-kscode:latest,HYPHEN_COMP_CODE=hyphen-comp-code:latest" ^
  --update-env-vars "HYPHEN_ENV=%MODE%,HYPHEN_USER_ID=!HID!,HYPHEN_BANK_CODE=!BANK!,HYPHEN_ACCOUNT=!ACCT!" || goto :fail
echo.
echo 끝났어요(%PROJECT%, %MODE%). 관리자 웹 정책의 자동 송금을 켜면, 지급을 승인할 때 하이픈으로 보내요.
pause
exit /b 0

:secret solapi-api-key "!KEY!" || goto :fail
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
