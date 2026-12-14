@echo off
chcp 65001 >nul
rem LIVE(운영) 환경을 새 GCP 프로젝트 project-masters-live에 만든다. 2026-12-14 사용자 승인(월 약 $40~50).
rem DEV(project-masters-dev)는 읽기만 하고 바꾸지 않는다. 코드는 올리지 않는다(LIVE 코드는 live 브랜치 병합으로만).
rem 사용법(레포 루트에서):  scripts\setup-live.cmd        (시작 전에 확인을 묻는다)
rem                          scripts\setup-live.cmd /y     (묻지 않고 바로 — 사용자가 이미 승인했을 때)
rem 여러 번 실행해도 된다(이미 있는 것은 "already exists"가 나오고 넘어간다).
rem 끝나면 live-setup-result.txt가 생긴다(비밀값 없음). 그 내용을 Claude에게 보내 주세요.
setlocal
set DEV=project-masters-dev
set PROJECT=project-masters-live
set REGION=asia-northeast3
set SQL=lessonnote-live
set BUCKET=%PROJECT%-lessonnote-media
set SA_NAME=lessonnote-api
set SA=%SA_NAME%@%PROJECT%.iam.gserviceaccount.com
set OUT=%~dp0..\live-setup-result.txt

cd /d "%~dp0.."
echo.
echo LIVE 프로젝트(%PROJECT%)를 만들고 요금이 나가기 시작합니다(Cloud SQL db-g1-small 등, 월 약 $40~50).
if /i not "%~1"=="/y" (
  echo 멈추려면 Ctrl+C, 계속하려면 아무 키나 누르세요.
  pause >nul
)

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )
call npx.cmd --yes firebase-tools projects:list >nul 2>&1
if errorlevel 1 ( echo firebase 로그인이 만료됐어요. npx firebase-tools login --reauth 후 다시 실행해 주세요. & goto :fail )

echo [1/10] 프로젝트 만들기
call gcloud.cmd projects describe %PROJECT% >nul 2>&1
if errorlevel 1 (
  call gcloud.cmd projects create %PROJECT% --name="project-masters-live" || ( echo 프로젝트를 못 만들었어요. ID가 이미 쓰이고 있을 수 있어요. & goto :fail )
)

echo [2/10] 결제 계정 연결(DEV와 같은 계정)
for /f %%b in ('gcloud.cmd billing projects describe %DEV% --format^=value^(billingAccountName^)') do set BILLING=%%b
if "%BILLING%"=="" ( echo DEV의 결제 계정을 못 읽었어요. & goto :fail )
echo       %BILLING%
call gcloud.cmd billing projects link %PROJECT% --billing-account=%BILLING:billingAccounts/=% || goto :fail

echo [3/10] API 켜기(몇 분 걸려요)
call gcloud.cmd services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com cloudscheduler.googleapis.com fcm.googleapis.com firebase.googleapis.com firebasehosting.googleapis.com identitytoolkit.googleapis.com iamcredentials.googleapis.com sts.googleapis.com storage.googleapis.com --project %PROJECT% || goto :fail

echo [4/10] Firebase 붙이기 + 웹 앱 등록
call npx.cmd --yes firebase-tools projects:addfirebase %PROJECT%
call npx.cmd --yes firebase-tools apps:create WEB "LessonLink Web" --project %PROJECT%
call npx.cmd --yes firebase-tools hosting:sites:create %PROJECT% --project %PROJECT%

echo [5/10] Cloud SQL(%SQL%, db-g1-small, 자동 백업 03:00 KST + 시점 복구) — 10분쯤 걸려요
for /f %%v in ('gcloud.cmd sql instances describe lessonnote-dev --project %DEV% --format^=value^(databaseVersion^)') do set DBVER=%%v
if "%DBVER%"=="" set DBVER=POSTGRES_16
echo       DEV와 같은 버전: %DBVER%
call gcloud.cmd sql instances describe %SQL% --project %PROJECT% >nul 2>&1
if errorlevel 1 (
  call gcloud.cmd sql instances create %SQL% --project %PROJECT% --region %REGION% --database-version %DBVER% --edition ENTERPRISE --tier db-g1-small --storage-type SSD --storage-size 10 --storage-auto-increase --backup-start-time 18:00 --enable-point-in-time-recovery --retained-backups-count 7 --ssl-mode ENCRYPTED_ONLY || goto :fail
)
call gcloud.cmd sql databases create lessonnote --instance %SQL% --project %PROJECT%
for /f "usebackq" %%p in (`powershell -NoProfile -Command "[guid]::NewGuid().ToString('N')"`) do set DBPW=%%p
call gcloud.cmd sql users create api --instance %SQL% --password %DBPW% --project %PROJECT% 2>nul || call gcloud.cmd sql users set-password api --instance %SQL% --password %DBPW% --project %PROJECT%
set CONN=%PROJECT%:%REGION%:%SQL%

echo [6/10] 비밀값(Secret Manager): database-url, jobs-token
set /p "=postgresql://api:%DBPW%@localhost/lessonnote?host=/cloudsql/%CONN%" <nul > "%TEMP%\ll-db.txt"
call gcloud.cmd secrets create database-url --replication-policy automatic --project %PROJECT% 2>nul
call gcloud.cmd secrets versions add database-url --data-file "%TEMP%\ll-db.txt" --project %PROJECT% || goto :fail
del "%TEMP%\ll-db.txt"
set DBPW=
call gcloud.cmd secrets describe jobs-token --project %PROJECT% >nul 2>&1
if errorlevel 1 (
  for /f "usebackq" %%t in (`powershell -NoProfile -Command "[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')"`) do set /p "=%%t" <nul > "%TEMP%\ll-jt.txt"
  call gcloud.cmd secrets create jobs-token --replication-policy automatic --data-file "%TEMP%\ll-jt.txt" --project %PROJECT% || goto :fail
  del "%TEMP%\ll-jt.txt"
)

echo [7/10] 파일 버킷(비공개) + CORS
call gcloud.cmd storage buckets create gs://%BUCKET% --location %REGION% --uniform-bucket-level-access --public-access-prevention --project %PROJECT%
call gcloud.cmd storage buckets update gs://%BUCKET% --cors-file=infra/gcs/cors.live.json --project %PROJECT% || goto :fail

echo [8/10] 서버 서비스 계정(%SA%)과 권한
call gcloud.cmd iam service-accounts create %SA_NAME% --display-name="LessonLink API" --project %PROJECT%
for %%r in (roles/cloudsql.client roles/secretmanager.secretAccessor roles/firebasecloudmessaging.admin roles/firebaseauth.viewer) do (
  call gcloud.cmd projects add-iam-policy-binding %PROJECT% --member=serviceAccount:%SA% --role=%%r --condition=None --quiet >nul || echo   권한 실패: %%r
)
call gcloud.cmd storage buckets add-iam-policy-binding gs://%BUCKET% --member=serviceAccount:%SA% --role=roles/storage.objectAdmin --project %PROJECT% >nul || echo   권한 실패: 버킷
rem 키 파일 없이 서명(파일 주소 · 카카오 · 네이버 커스텀 토큰)
call gcloud.cmd iam service-accounts add-iam-policy-binding %SA% --member=serviceAccount:%SA% --role=roles/iam.serviceAccountTokenCreator --project %PROJECT% >nul || echo   권한 실패: tokenCreator
rem 소스 배포 빌드 계정(새 프로젝트는 Compute 기본 계정으로 빌드한다)
for /f %%n in ('gcloud.cmd projects describe %PROJECT% --format^=value^(projectNumber^)') do set PNUM=%%n
call gcloud.cmd projects add-iam-policy-binding %PROJECT% --member=serviceAccount:%PNUM%-compute@developer.gserviceaccount.com --role=roles/run.builder --condition=None --quiet >nul || echo   권한 실패: run.builder

rem 소스 배포 이미지 저장소(배포 계정 github-deploy는 저장소를 새로 만들 권한이 없어 여기서 미리 만든다)
call gcloud.cmd artifacts repositories describe cloud-run-source-deploy --location %REGION% --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd artifacts repositories create cloud-run-source-deploy --repository-format=docker --location %REGION% --project %PROJECT% --quiet || goto :fail

echo [9/10] Cloud Run 서비스 자리 만들기(설정만, 코드는 live 브랜치 병합 때 올라감)
call gcloud.cmd run services describe lessonnote-api --region %REGION% --project %PROJECT% >nul 2>&1
if errorlevel 1 (
  rem call은 ^를 두 번 붙여 "^|^" 구분자가 깨진다 → 환경변수는 파일로 넘긴다
  > "%TEMP%\live-env.yaml" (
    echo FIREBASE_PROJECT_ID: "%PROJECT%"
    echo GCS_BUCKET: "%BUCKET%"
    echo MIGRATE_ON_START: "1"
    echo CORS_ORIGINS: "https://lesson-link.co,https://www.lesson-link.co"
    echo WEB_BASE_URL: "https://lesson-link.co/"
  )
  rem marketmile 조직 정책이 allUsers 공개를 막는다 → 호출자 IAM 검사만 끈다(인증은 서버가 Firebase 토큰으로 한다)
  call gcloud.cmd run deploy lessonnote-api --image us-docker.pkg.dev/cloudrun/container/hello --region %REGION% --project %PROJECT% --quiet --no-invoker-iam-check --service-account %SA% --add-cloudsql-instances %CONN% --set-secrets DATABASE_URL=database-url:latest,JOBS_TOKEN=jobs-token:latest --env-vars-file "%TEMP%\live-env.yaml" || goto :fail
)
for /f %%u in ('gcloud.cmd run services describe lessonnote-api --region %REGION% --project %PROJECT% --format^=value^(status.url^)') do set APIURL=%%u

echo [10/10] 예약 작업(Cloud Scheduler) — 코드가 올라가기 전이라 일단 멈춰 둠
for /f %%t in ('gcloud.cmd secrets versions access latest --secret jobs-token --project %PROJECT%') do set JT=%%t
call :job lessonlink-jobs-orders "*/5 * * * *" orders
call :job lessonlink-jobs-push "* * * * *" push
call :job lessonlink-jobs-files "0 * * * *" files
call :job lessonlink-jobs-payouts "*/30 * * * *" payouts
call :job lessonlink-jobs-competitions "0 6 * * *" competitions
set JT=

echo [끝] GitHub 배포 연결(live 브랜치만)
call "%~dp0setup-github-deploy.cmd" live > "%TEMP%\ll-gh.txt"
type "%TEMP%\ll-gh.txt"

> "%OUT%" echo # LIVE 설정 결과(비밀값 없음) — Claude에게 보내 주세요
>> "%OUT%" echo API_URL=%APIURL%
>> "%OUT%" echo SQL_INSTANCE=%SQL%
>> "%OUT%" echo SQL_CONNECTION=%CONN%
>> "%OUT%" echo BUCKET=%BUCKET%
findstr /b "LIVE_" "%TEMP%\ll-gh.txt" >> "%OUT%"
del "%TEMP%\ll-gh.txt"
>> "%OUT%" echo # Firebase 웹 설정
call npx.cmd --yes firebase-tools apps:sdkconfig WEB --project %PROJECT% >> "%OUT%"
echo.
echo 끝. %OUT% 내용을 Claude에게 보내 주세요.
echo 콘솔에서 할 일: Firebase(%PROJECT%) Authentication에서 Google · 이메일/비밀번호 로그인 켜기,
echo               프로젝트 설정 ^> 클라우드 메시징 ^> 웹 푸시 인증서 만들기(키 값도 보내 주세요).
exit /b 0

:job
call gcloud.cmd scheduler jobs describe %1 --location %REGION% --project %PROJECT% >nul 2>&1
if not errorlevel 1 exit /b 0
call gcloud.cmd scheduler jobs create http %1 --location %REGION% --project %PROJECT% --schedule %2 --time-zone Asia/Seoul --uri %APIURL%/jobs/%3 --http-method POST --headers X-Jobs-Token=%JT% --attempt-deadline 300s >nul || echo   예약 작업 실패: %1
call gcloud.cmd scheduler jobs pause %1 --location %REGION% --project %PROJECT% >nul
exit /b 0

:fail
echo 실패: 위 메시지를 확인하세요. 고친 뒤 다시 실행하면 이어서 진행해요.
exit /b 1
