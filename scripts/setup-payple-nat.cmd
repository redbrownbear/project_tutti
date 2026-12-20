@echo off
chcp 65001 >nul
rem 페이플 정산지급대행용 고정 출구 IP(Cloud NAT). 페이플은 등록한 서버 IP에서 온 요청만 받는다.
rem Cloud Run(lessonnote-api)의 나가는 요청을 VPC(Direct VPC egress) → Cloud NAT(고정 IP 하나)로 내보낸다.
rem 사용법(레포 루트에서):  scripts\setup-payple-nat.cmd            ← DEV(project-masters-dev)
rem                          scripts\setup-payple-nat.cmd live       ← LIVE(project-masters-live) — 하기 전에 Claude/팀에 알릴 것
rem 여러 번 실행해도 된다(이미 있는 것은 "already exists"가 나오고 넘어간다).
rem 요금: 고정 IP + Cloud NAT 게이트웨이 시간 요금 + NAT 처리 데이터 요금이 새로 나간다(소액, 정확한 값은 GCP 요금표).
rem 끝나면 고정 IP가 출력된다 → 페이플 파트너관리자 > 정산지급대행 이용정보 > White IP 추가(또는 help@payple.kr)에 등록.
setlocal
set PROJECT=project-masters-dev
if /i "%~1"=="live" set PROJECT=project-masters-live
set REGION=asia-northeast3
set NETWORK=default
set SUBNET=default
set IPNAME=payple-egress-ip
set ROUTER=payple-router
set NAT=payple-nat

echo.
echo %PROJECT% 의 API 서버 출구를 고정 IP로 바꿉니다(새 요금 발생). 멈추려면 Ctrl+C, 계속하려면 아무 키나 누르세요.
pause >nul

call gcloud.cmd auth print-access-token >nul 2>&1
if errorlevel 1 ( echo gcloud 로그인이 만료됐어요. gcloud auth login 후 다시 실행해 주세요. & goto :fail )

echo [1/5] Compute API 켜기
call gcloud.cmd services enable compute.googleapis.com --project %PROJECT% || goto :fail

echo [2/5] 고정 IP 예약(%IPNAME%)
call gcloud.cmd compute addresses describe %IPNAME% --region %REGION% --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd compute addresses create %IPNAME% --region %REGION% --project %PROJECT% || goto :fail

echo [3/5] Cloud Router(%ROUTER%)
call gcloud.cmd compute routers describe %ROUTER% --region %REGION% --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd compute routers create %ROUTER% --network %NETWORK% --region %REGION% --project %PROJECT% || goto :fail

echo [4/5] Cloud NAT(%NAT%) — %SUBNET% 서브넷의 나가는 요청을 %IPNAME% 로
call gcloud.cmd compute routers nats describe %NAT% --router %ROUTER% --region %REGION% --project %PROJECT% >nul 2>&1
if errorlevel 1 call gcloud.cmd compute routers nats create %NAT% --router %ROUTER% --region %REGION% --project %PROJECT% --nat-custom-subnet-ip-ranges %SUBNET% --nat-external-ip-pool %IPNAME% || goto :fail

echo [5/5] Cloud Run 나가는 요청을 전부 VPC로(Direct VPC egress)
call gcloud.cmd run services update lessonnote-api --region %REGION% --project %PROJECT% --network %NETWORK% --subnet %SUBNET% --vpc-egress all-traffic --quiet || goto :fail

echo.
echo 완료. 아래 IP를 페이플 정산지급대행 White IP에 등록해 주세요:
call gcloud.cmd compute addresses describe %IPNAME% --region %REGION% --project %PROJECT% --format "value(address)"
goto :eof

:fail
echo.
echo 중간에 멈췄어요. 위 오류 메시지를 Claude에게 보내 주세요.
exit /b 1
