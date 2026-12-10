# API 서버(Cloud Run) 이미지. 저장소 루트에서 빌드한다: gcloud run deploy api --source .
# 마이그레이션 파일(database/migrations)을 함께 넣어, MIGRATE_ON_START=1이면 시작할 때 적용한다.
FROM node:22-slim AS build
WORKDIR /app/backend/api
COPY backend/api/package.json backend/api/package-lock.json ./
RUN npm ci
COPY backend/api/tsconfig.json backend/api/tsconfig.build.json ./
COPY backend/api/src ./src
# onnxruntime-node는 모자이크 처리기 전용이라 빌드가 끝난 뒤 그것만 지운다.
# --omit=optional은 쓰지 않는다: TypeScript 7 리눅스 실행 파일과
# firebase-admin이 쓰는 @google-cloud/storage까지 빠진다.
RUN npm run build && npm prune --omit=dev && rm -rf node_modules/onnxruntime-node

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app/backend/api
COPY --from=build /app/backend/api/node_modules ./node_modules
COPY --from=build /app/backend/api/dist ./dist
COPY backend/api/package.json ./
COPY database/migrations /app/database/migrations
USER node
CMD ["node", "dist/index.js"]
