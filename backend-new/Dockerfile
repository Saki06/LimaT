# ============================================================================
# Newtoz LMS Greenfield Backend — Multi-Stage Production Dockerfile
# Builds one immutable artifact used by all 4 isolated runtime processes:
#   - api-user:      node dist/server.js
#   - auth-service:  node dist/auth-service.js
#   - nonce-broker:  node dist/services/nonce-broker/server.js
#   - worker:        node dist/worker.js
# ============================================================================

FROM node:20-alpine AS builder
WORKDIR /app

RUN apk add --no-cache openssl

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY prisma ./prisma
COPY src ./src

RUN npx prisma generate && npx tsc

# ---- Production Runtime Stage ----
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

RUN apk add --no-cache openssl \
  && addgroup -S newtoz \
  && adduser -S -G newtoz newtoz

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder --chown=newtoz:newtoz /app/dist ./dist
COPY --from=builder --chown=newtoz:newtoz /app/generated ./generated
COPY --from=builder --chown=newtoz:newtoz /app/prisma ./prisma

USER newtoz

EXPOSE 4000

CMD ["node", "dist/server.js"]
