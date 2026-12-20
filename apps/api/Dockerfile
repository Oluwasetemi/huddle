FROM node:22-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

RUN npm install -g pnpm@12

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json

RUN pnpm install --filter @huddle/api... --frozen-lockfile

COPY apps/api ./apps/api

RUN pnpm --filter @huddle/api build
RUN pnpm --filter @huddle/api deploy --prod --legacy /prod/api
RUN rm -rf /prod/api/dist && cp -r apps/api/dist /prod/api/dist

FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4444
ENV LOG_LEVEL=info
ENV DATABASE_URL=file:/data/huddle.db

RUN mkdir -p /data && chown -R node:node /data /app

COPY --from=builder --chown=node:node /prod/api ./

USER node

EXPOSE 4444

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "const port = process.env.PORT || 4444; fetch('http://127.0.0.1:' + port + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/src/index.js"]
