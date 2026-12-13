FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY apps/api ./apps/api
COPY packages/i18n ./packages/i18n
COPY scripts/migrate.mjs ./scripts/migrate.mjs
COPY scripts/purge-locations.mjs ./scripts/purge-locations.mjs

USER node
EXPOSE 8080
CMD ["node", "apps/api/src/main.ts"]
