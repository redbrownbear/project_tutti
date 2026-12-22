# 미디어 버킷 CORS

웹은 서버가 내준 서명 주소(Signed URL)로 브라우저에서 버킷에 바로 PUT한다. 버킷에 CORS가 없으면 브라우저가 막아서
"네트워크 연결을 확인해 주세요"가 뜬다(2026-12-11 발견). 도메인을 바꾸거나 더하면 `cors.dev.json`(DEV) · `cors.live.json`(LIVE)의 origin에도 넣는다.
API를 배포할 때 Actions가 이 파일대로 버킷을 맞춘다(`_deploy.yml`). 손으로 하려면:

```
gcloud storage buckets describe gs://project-masters-dev-lessonnote-media --format="default(cors_config)" --project project-masters-dev
gcloud storage buckets update gs://project-masters-dev-lessonnote-media --cors-file=infra/gcs/cors.dev.json --project project-masters-dev
```

앱(Flutter)은 브라우저가 아니라 CORS와 상관없다.
