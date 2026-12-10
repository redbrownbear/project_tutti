# API 서버(Cloud Run) 이미지. 저장소 루트에서 빌드한다: gcloud run deploy api --source .
# 마이그레이션 파일(database/migrations)을 함께 넣어, MIGRATE_ON_START=1이면 시작할 때 적용한다.
FROM node:22-slim AS build
WORKDIR /app/backend/api
COPY backend/api/package.json backend/api/package-lock.json ./
RUN npm ci --omit=optional
COPY backend/api/tsconfig.json backend/api/tsconfig.build.json ./
COPY backend/api/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app/backend/api
COPY --from=build /app/backend/api/node_modules ./node_modules
COPY --from=build /app/backend/api/dist ./dist
COPY backend/api/package.json ./
COPY database/migrations /app/database/migrations
USER node
CMD ["node", "dist/index.js"]
