FROM node:20-alpine AS builder
WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/cricket-domain/package.json packages/cricket-domain/tsconfig.json ./packages/cricket-domain/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/api/prisma ./apps/api/prisma

RUN pnpm install --frozen-lockfile --filter @crcibuzz/api...

COPY packages/contracts/src ./packages/contracts/src
COPY packages/cricket-domain/src ./packages/cricket-domain/src
COPY apps/api/src ./apps/api/src

RUN pnpm --filter @crcibuzz/contracts build \
  && pnpm --filter @crcibuzz/cricket-domain build \
  && pnpm --filter @crcibuzz/api prisma:generate \
  && pnpm --filter @crcibuzz/api build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/cricket-domain ./packages/cricket-domain
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma

WORKDIR /app/apps/api

EXPOSE 3001

CMD ["/bin/sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
