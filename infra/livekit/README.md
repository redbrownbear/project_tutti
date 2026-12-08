# 화상 레슨 서버(LiveKit 자체 설치, GCP 서울)

오픈소스 LiveKit을 GCP 서울(asia-northeast3) VM 한 대에 설치한다. 영상 · 음성은 이 서버만 거치고, 녹화는 하지 않는다.
LiveKit 회사에 내는 돈은 없고, VM · 고정 IP · 나가는 트래픽 비용이 project-masters-dev 청구서에 붙는다.

- 접속 주소: `wss://rtc.lesson-link.co` (Cloud Run `LIVEKIT_URL`)
- TURN(UDP가 막힌 망용): `turn.lesson-link.co` (443 TLS · 3478 UDP)
- 키: Secret Manager `livekit-api-key`, `livekit-api-secret` — VM과 Cloud Run이 같은 값을 쓴다
- 설정 파일: 이 폴더(`livekit.yaml`, `caddy.yaml`, `docker-compose.yaml`, `startup.sh`)

아래 명령은 저장소 루트에서, BEAR PC의 gcloud(회사 계정)로 실행한다. **과금이 생기는 단계(2 ~ 4)는 사용자 승인 뒤에만.**

## 1. 키 만들기(Secret Manager)

```bash
P=project-masters-dev
KEY=API$(openssl rand -hex 6)
printf %s "$KEY" | gcloud secrets create livekit-api-key --data-file=- --project $P
openssl rand -base64 36 | tr -d '\n' | gcloud secrets create livekit-api-secret --data-file=- --project $P
```

## 2. 고정 IP · 방화벽

```bash
gcloud compute addresses create livekit-ip --region asia-northeast3 --project $P
gcloud compute addresses describe livekit-ip --region asia-northeast3 --project $P --format='value(address)'
gcloud compute firewall-rules create livekit --project $P --target-tags livekit \
  --allow tcp:80,tcp:443,tcp:7881,udp:3478,udp:50000-60000,udp:30000-40000
```

## 3. DNS(Cloudflare, 회색 구름 = DNS만)

`rtc.lesson-link.co`, `turn.lesson-link.co` A 레코드 → 2에서 받은 IP. 프록시(주황 구름)를 켜면 접속이 안 된다.

## 4. VM 만들기

VM 서비스 계정 `livekit-vm`은 두 비밀만 읽을 수 있다.

```bash
gcloud iam service-accounts create livekit-vm --project $P
for s in livekit-api-key livekit-api-secret; do
  gcloud secrets add-iam-policy-binding $s --project $P \
    --member serviceAccount:livekit-vm@$P.iam.gserviceaccount.com --role roles/secretmanager.secretAccessor
done
gcloud compute instances create livekit --project $P --zone asia-northeast3-a \
  --machine-type e2-medium --image-family debian-12 --image-project debian-cloud \
  --address livekit-ip --tags livekit \
  --service-account livekit-vm@$P.iam.gserviceaccount.com --scopes cloud-platform \
  --metadata-from-file startup-script=infra/livekit/startup.sh,livekit-yaml=infra/livekit/livekit.yaml,caddy-yaml=infra/livekit/caddy.yaml,compose-yaml=infra/livekit/docker-compose.yaml
```

설정을 바꾸면 `gcloud compute instances add-metadata livekit --zone asia-northeast3-a --project $P --metadata-from-file ...` 뒤 VM을 재시작한다.

## 5. API 서버에 연결(Cloud Run)

```bash
gcloud run services update lessonnote-api --region asia-northeast3 --project $P \
  --update-env-vars LIVEKIT_URL=wss://rtc.lesson-link.co \
  --update-secrets LIVEKIT_API_KEY=livekit-api-key:latest,LIVEKIT_API_SECRET=livekit-api-secret:latest
```

## 6. 확인

- `curl https://rtc.lesson-link.co` → `OK`
- https://livekit.io/connection-test 에 `wss://rtc.lesson-link.co`와 토큰을 넣어 UDP · TCP · TURN 모두 통과하는지
- 웹에서 온라인 레슨 예약 → 결제 → 입장 시간에 수강생 · 선생님 둘 다 '레슨 입장'

## 운영

- 장애 알림: Cloud Monitoring Uptime check(`https://rtc.lesson-link.co`) + 이메일 알림
- 업데이트: `docker-compose.yaml`의 이미지 버전을 올리고 4의 메타데이터 갱신 → 재시작(레슨이 없는 시간에)
- 크기: e2-medium 한 대로 동시 1:1 레슨 수십 건. 모자라면 머신 타입만 키운다
- LiveKit Cloud로 옮길 때는 Cloud Run의 `LIVEKIT_URL` · 키만 바꾸면 된다(웹 · 앱 코드는 같다)

## 입장 시간(정책값)

관리자 정책 `lesson_room_open_before_min`(시작 몇 분 전부터), `lesson_room_close_after_min`(끝나고 몇 분까지).
값이 없으면 결제 완료(scheduled) 동안 언제든 들어갈 수 있다.
