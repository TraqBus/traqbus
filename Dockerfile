FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY apps/api ./apps/api
COPY scripts/migrate.mjs ./scripts/migrate.mjs

USER node
EXPOSE 8080
CMD ["node", "apps/api/src/main.ts"]
