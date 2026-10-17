# syntax=docker/dockerfile:1.7
# PersonalLife API image (NestJS, Node 24).
#
# Stages:
#   base     Node 24 alpine with pnpm 10 (corepack).
#   deps     `pnpm fetch` from the lockfile only. The layer changes only with the lockfile.
#   build    Installs the workspace, builds @personallife/api and its dependencies,
#            and prunes it with `pnpm deploy` into /out/api.
#   runtime  Node 24 alpine, non-root user `node`, tini, the pruned app, and `prisma/`.
#
# Build from the repository root:
#   docker build -f infra/docker/api.Dockerfile -t personallife-api .
#
# The runtime image keeps a minimal workspace (/app/package.json, /app/pnpm-workspace.yaml,
# /app/apps/api, /app/prisma) so that the release command of Fly can run
# `pnpm --filter @personallife/api db:release` (the migrations, then the pg-boss install from `dist`).
# For this to work:
#   - the script `db:migrate` of apps/api must run `prisma migrate deploy` against the root
#     `prisma/` folder (path relative to apps/api: ../../prisma), and
#   - the `prisma` CLI must be a runtime dependency of @personallife/api, because the
#     deploy step installs production dependencies only.

ARG NODE_IMAGE=node:24.22.0-alpine
ARG PNPM_VERSION=10.33.0

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    npm_config_store_dir=/pnpm/store \
    CI=true
RUN corepack enable && corepack prepare "pnpm@${PNPM_VERSION}" --activate
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=personallife-pnpm-store,target=/pnpm/store \
    pnpm fetch

FROM deps AS build
COPY . .
RUN --mount=type=cache,id=personallife-pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@personallife/api..."
RUN pnpm --filter "@personallife/api..." run build
RUN --mount=type=cache,id=personallife-pnpm-store,target=/pnpm/store \
    pnpm --filter "@personallife/api" deploy --prod --legacy /out/api

FROM ${NODE_IMAGE} AS runtime
ARG PNPM_VERSION
RUN apk add --no-cache tini \
    && npm install -g "pnpm@${PNPM_VERSION}" \
    && npm cache clean --force
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /repo/package.json /repo/pnpm-workspace.yaml ./
COPY --from=build --chown=node:node /repo/prisma ./prisma
COPY --from=build --chown=node:node /out/api ./apps/api
USER node
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
    CMD wget -qO- "http://127.0.0.1:${PORT}/health/live" || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
