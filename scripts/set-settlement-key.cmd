@echo off
chcp 65001 >nul
rem 자체 정산(회사 계좌에서 선생님에게 직접 이체)용 계좌번호 암호화 키를 만들어 API 서버(lessonnote-api)에 연결한다.
rem 키는 이 PC에서 무작위로 만들어 Secret Manager에만 넣고 화면에 보이지 않는다.
rem 키를 바꾸면 이미 등록한 계좌번호를 풀 수 없다. 그래서 이미 있으면 새로 만들지 않고 그대로 연결만 한다.
rem 사용법(레포 루트에서):  scripts\set-settlement-key.cmd           ← DEV
rem                          scripts\set-settlement-key.cmd live      ← LIVE — 사용자 허락 뒤에만(docs/architecture/self-settlement.md)
setlocal
set PROJECT=project-masters-dev
if /i "%~1"=="live" set PROJECT=project-masters-live
set REGION=asia-northeast3
set SERVICE=lessonnote-api
set SECRET=settlement-account-key
set SA=lessonnote-api@%PROJECT%.iam.gserviceaccount.com

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
call gcloud.cmd run services describe %SERVICE% --region %REGION% --project %PROJECT% --format "value(status.url)" || goto :fail

call gcloud.cmd secrets describe %SECRET% --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd secrets create %SECRET% --replication-policy automatic --project %PROJECT% || goto :fail
call gcloud.cmd secrets versions describe latest --secret %SECRET% --project %PROJECT% >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "$b=New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Console]::Out.Write(-join($b | ForEach-Object { $_.ToString('x2') }))" | gcloud.cmd secrets versions add %SECRET% --data-file=- --project %PROJECT% >nul || goto :fail
  echo   새 키 저장
) else (
  echo   이미 있는 키를 그대로 써요
)
call gcloud.cmd secrets add-iam-policy-binding %SECRET% --member serviceAccount:%SA% --role roles/secretmanager.secretAccessor --project %PROJECT% >nul || goto :fail
call gcloud.cmd run services update %SERVICE% --region %REGION% --project %PROJECT% --quiet --update-secrets "SETTLEMENT_ACCOUNT_KEY=%SECRET%:latest" || goto :fail

echo 끝났어요(%PROJECT%). 이제 관리자 ^> 정책에서 '자체 정산 사용'을 켜면 선생님이 정산 계좌를 등록할 수 있어요.
if not defined NO_PAUSE pause
exit /b 0

:fail
echo 실패했어요. 위 메시지를 Claude에게 보여 주세요.
if not defined NO_PAUSE pause
exit /b 1
