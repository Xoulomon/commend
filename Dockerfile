FROM node:24-bookworm-slim
WORKDIR /app
RUN corepack enable && chown node:node /app
USER node

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node packages/core/package.json packages/core/
COPY --chown=node:node packages/fixtures/package.json packages/fixtures/
COPY --chown=node:node apps/web/package.json apps/web/
COPY --chown=node:node apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter web... --filter worker...

COPY --chown=node:node packages packages
COPY --chown=node:node apps/web apps/web
COPY --chown=node:node apps/worker apps/worker
RUN pnpm --filter web build

ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "apps/web/build"]
