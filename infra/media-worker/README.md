# 얼굴 모자이크 처리기 (Cloud Run Job)

학생이 업로드할 때 '얼굴 모자이크'를 켜면 `media_jobs`에 작업이 쌓이고, 이 Job이 처리한다.

- 원본을 Signed URL로 읽어 ffmpeg로 프레임을 풀고, YuNet(오픈소스, `backend/api/models`)으로 초당 약 6번 얼굴을 찾아 모자이크한다.
- 소리는 다시 압축하지 않고 그대로 옮긴다(aac · mp3 · alac, 그 밖은 aac 256k).
- 4K는 1080p로 줄인다. 결과는 `…-face.mp4`, 원본은 처리 직후 지운다.
- 실패하면 3번까지 다시 시도하고, 그래도 안 되면 파일을 `process_failed`로 두고 학생에게 알린다.
- 처리 속도(이 저장소 컨테이너 실측): 720p 8초 영상 약 2.6초. 1080p 90분 영상은 수십 분~1시간 남짓 예상 → task timeout 6시간.

## 배포 (BEAR에서)

```sh
PROJECT=project-masters-dev
REGION=asia-northeast3
IMAGE=$REGION-docker.pkg.dev/$PROJECT/cloud-run-source-deploy/media-worker

gcloud builds submit --config infra/media-worker/cloudbuild.yaml --substitutions=_IMAGE=$IMAGE .

# API와 같은 서비스 계정 · DB 연결 · 버킷을 쓴다(값은 API 서비스 설정에서 복사)
gcloud run jobs deploy media-worker --image $IMAGE --region $REGION \
  --service-account lessonnote-api@$PROJECT.iam.gserviceaccount.com \
  --set-cloudsql-instances <API와 같은 인스턴스> \
  --set-env-vars FIREBASE_PROJECT_ID=$PROJECT,GCS_BUCKET=<API와 같은 버킷> \
  --set-secrets DATABASE_URL=<API와 같은 비밀> \
  --cpu 4 --memory 8Gi --task-timeout 6h --max-retries 0 --parallelism 1 --tasks 1

# API가 업로드 완료 때 바로 깨우도록(없으면 아래 예약 실행만 돈다)
gcloud run services update lessonnote-api --region $REGION \
  --update-env-vars MEDIA_WORKER_JOB=projects/$PROJECT/locations/$REGION/jobs/media-worker
# API 서비스 계정이 Job을 실행할 수 있게
gcloud run jobs add-iam-policy-binding media-worker --region $REGION \
  --member serviceAccount:lessonnote-api@$PROJECT.iam.gserviceaccount.com --role roles/run.invoker

# 깨우기를 놓쳤을 때를 대비한 예약 실행(10분마다)
gcloud scheduler jobs create http lessonlink-media-worker --location $REGION --schedule "*/10 * * * *" --time-zone Asia/Seoul \
  --uri https://run.googleapis.com/v2/projects/$PROJECT/locations/$REGION/jobs/media-worker:run --http-method POST \
  --oauth-service-account-email lessonnote-api@$PROJECT.iam.gserviceaccount.com
```

/tmp는 메모리를 쓰므로 결과 파일(최대 수 GB)이 들어갈 만큼 메모리를 준다(8Gi). 더 큰 영상을 받게 되면 늘린다.

## 로컬 확인

```sh
cd backend/api
npx tsx -e "import('./src/worker/yunet.ts').then(async ({YuNet}) => { const {blurFaces} = await import('./src/worker/faceBlur.ts'); console.log(await blurFaces('in.mp4','out.mp4', await YuNet.load())) })"
```
