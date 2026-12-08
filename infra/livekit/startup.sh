#!/bin/bash
# GCE 시작 스크립트(Debian 12). 부팅할 때마다 돈다: Docker 설치(처음 한 번) → 설정 받기 → 키 꺼내기 → 실행.
# 설정 파일은 VM 메타데이터(livekit-yaml, caddy-yaml, compose-yaml)로 넣는다 — 저장소의 infra/livekit와 같은 내용.
set -euo pipefail
if ! command -v docker >/dev/null; then
  apt-get update -y
  apt-get install -y docker.io docker-compose
  systemctl enable --now docker
fi
mkdir -p /opt/livekit/caddy_data
cd /opt/livekit
md() { curl -fsS -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
md livekit-yaml > livekit.yaml
md caddy-yaml > caddy.yaml
md compose-yaml > docker-compose.yaml
# API 키 · 비밀은 Secret Manager에서(VM 서비스 계정에 secretAccessor 권한)
KEY=$(gcloud secrets versions access latest --secret=livekit-api-key)
SECRET=$(gcloud secrets versions access latest --secret=livekit-api-secret)
umask 077
printf 'LIVEKIT_KEYS=%s: %s\n' "$KEY" "$SECRET" > keys.env
docker-compose pull
docker-compose up -d
