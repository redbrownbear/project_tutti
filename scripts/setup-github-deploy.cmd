@echo off
chcp 65001 >nul
rem GitHub Actions 자동 배포(.github/workflows/deploy.yml)를 GCP에 연결한다. 처음 한 번만 실행.
rem 키 파일을 만들지 않는다(Workload Identity Federation): 이 저장소의 main 브랜치에서 돈 작업만 배포 계정을 쓸 수 있다.
rem 여러 번 실행해도 된다(이미 있는 것은 "already exists"가 나오고 넘어간다).
setlocal
set PROJECT=project-masters-dev
set REPO=redbrownbear/project_tutti
set SA_NAME=github-deploy
set SA=%SA_NAME%@%PROJECT%.iam.gserviceaccount.com
set POOL=github
set PROVIDER=github

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 call gcloud.cmd auth login

for /f %%n in ('gcloud.cmd projects describe %PROJECT% --format^=value^(projectNumber^)') do set PNUM=%%n
if "%PNUM%"=="" ( echo 프로젝트 번호를 못 읽었어요. & exit /b 1 )

echo [1/4] 필요한 API 켜기
call gcloud.cmd services enable iamcredentials.googleapis.com sts.googleapis.com cloudbuild.googleapis.com run.googleapis.com artifactregistry.googleapis.com firebasehosting.googleapis.com --project %PROJECT%

echo [2/4] 배포 전용 계정(%SA%)과 권한
call gcloud.cmd iam service-accounts create %SA_NAME% --display-name="GitHub Actions deploy" --project %PROJECT%
for %%r in (roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.writer roles/storage.admin roles/iam.serviceAccountUser roles/serviceusage.serviceUsageConsumer roles/logging.viewer roles/firebasehosting.admin) do (
  call gcloud.cmd projects add-iam-policy-binding %PROJECT% --member=serviceAccount:%SA% --role=%%r --condition=None --quiet >nul || echo   권한 실패: %%r
)

echo [3/4] GitHub 연결(이 저장소 main만 허용)
call gcloud.cmd iam workload-identity-pools create %POOL% --location=global --display-name="GitHub" --project %PROJECT%
call gcloud.cmd iam workload-identity-pools providers create-oidc %PROVIDER% --location=global --workload-identity-pool=%POOL% --display-name="GitHub Actions" --issuer-uri="https://token.actions.githubusercontent.com" --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" --attribute-condition="assertion.repository=='%REPO%' && assertion.ref=='refs/heads/main'" --project %PROJECT%
call gcloud.cmd iam service-accounts add-iam-policy-binding %SA% --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/%PNUM%/locations/global/workloadIdentityPools/%POOL%/attribute.repository/%REPO%" --project %PROJECT% >nul || goto :fail

echo [4/4] 끝. 아래 두 줄을 그대로 Claude에게 보내 주세요(비밀값 아님).
echo GCP_WIF_PROVIDER=projects/%PNUM%/locations/global/workloadIdentityPools/%POOL%/providers/%PROVIDER%
echo GCP_DEPLOY_SA=%SA%
exit /b 0

:fail
echo 연결 실패: 위 메시지를 확인하세요.
exit /b 1
