FROM node:24-bookworm-slim
WORKDIR /app
RUN corepack enable && mkdir /demo && chown node:node /app /demo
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
COPY --chown=node:node contracts/tipjar/tipjar.wasm contracts/tipjar/
# The website shows this file at /security.
COPY --chown=node:node docs/SECURITY.md docs/
RUN pnpm --filter web build

ENV NODE_ENV=production
# By default Node gives each address 250 ms to connect, too little on a slow link.
ENV NODE_OPTIONS=--network-family-autoselection-attempt-timeout=5000
# A webhook can quote a long comment and a long pull request. The default is 512K.
ENV BODY_SIZE_LIMIT=2M
EXPOSE 3000
CMD ["node", "apps/web/build"]
