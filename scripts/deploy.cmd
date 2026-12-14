@echo off
chcp 65001 >nul
rem 어느 Windows PC에서든 LessonLink를 배포한다(BEAR가 아니어도 됨).
rem 사용법(레포 루트나 아무 곳에서):  scripts\deploy.cmd          API + 웹·어드민
rem                                  scripts\deploy.cmd api      API만
rem                                  scripts\deploy.cmd web      웹·어드민(호스팅)만
rem 로그인이 만료됐으면 그 자리에서 브라우저 로그인 창을 띄운다.
rem media-worker는 여기서 배포하지 않는다(infra/media-worker/README.md).
setlocal
set PROJECT=project-masters-dev
set REGION=asia-northeast3
set WHAT=%1
if "%WHAT%"=="" set WHAT=all

cd /d "%~dp0.."
echo [1/4] main 최신으로 받기
git checkout main || goto :fail
git pull --ff-only origin main || goto :fail
for /f %%h in ('git rev-parse --short HEAD') do echo       지금 커밋: %%h

echo [2/4] 로그인 확인
if /i not "%WHAT%"=="web" (
  call gcloud.cmd auth print-access-token >nul 2>&1
  if errorlevel 1 (
    echo       gcloud 로그인이 만료돼서 로그인 창을 엽니다.
    call gcloud.cmd auth login || goto :fail
  )
)
if /i not "%WHAT%"=="api" (
  call npx.cmd --yes firebase-tools projects:list >nul 2>&1
  if errorlevel 1 (
    echo       firebase 로그인이 만료돼서 로그인 창을 엽니다.
    call npx.cmd --yes firebase-tools login --reauth || goto :fail
  )
)

if /i "%WHAT%"=="web" goto :web
echo [3/4] API 배포(lessonnote-api, 마이그레이션은 시작할 때 자동 적용)
call gcloud.cmd run deploy lessonnote-api --source . --region %REGION% --project %PROJECT% --quiet || goto :fail
call gcloud.cmd run services describe lessonnote-api --region %REGION% --project %PROJECT% --format="value(status.latestReadyRevisionName,status.url)"
if /i "%WHAT%"=="api" goto :done

:web
echo [4/4] 웹 + 어드민 호스팅 배포
call npx.cmd --yes firebase-tools deploy --only hosting --project %PROJECT% || goto :fail

:done
echo 배포 끝.
exit /b 0

:fail
echo 배포 실패: 위 메시지를 확인하세요.
exit /b 1
