# syntax=docker/dockerfile:1.7
# PersonalLife web image (Astro static build served by unprivileged nginx).
#
# Build from the repository root:
#   docker build -f infra/docker/web.Dockerfile --build-arg PUBLIC_API_URL=/api -t personallife-web .
#
# Run with a read-only root file system:
#   docker run --read-only --tmpfs /tmp --tmpfs /etc/nginx/conf.d:uid=101,gid=101 \
#     -e API_UPSTREAM=http://api:3000 -p 8080:8080 personallife-web
#
# Environment at start (envsubst fills the nginx template):
#   API_UPSTREAM     Required. Base URL of the API, for example http://personallife-api.internal:3000.
#   NGINX_RESOLVER   DNS resolver for API_UPSTREAM. Default 127.0.0.11 (Docker). Fly: [fdaa::3].
#   CSP_CONNECT_SRC  Extra origins for connect-src of the CSP (OTLP endpoint).
#   CSP_MEDIA_SRC    Origin of the CDN of the public exercise media (MEDIA_PUBLIC_BASE_URL of the API),
#                    for img-src, media-src, and connect-src. Empty when the media is on the same origin.
#   CSP_UPLOAD_SRC   Origin of the raw media bucket (the signed upload URLs of the API, for example
#                    https://fly.storage.tigris.dev), for connect-src. Empty when the uploads are same origin.
#   CSP_REQUIRE_MEDIA_ORIGINS  "true" in production: the container does not start when CSP_MEDIA_SRC or
#                    CSP_UPLOAD_SRC is empty. The start-up check refuses a value that is not a list of origins.

ARG NODE_IMAGE=node:24.22.0-alpine
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30-alpine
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
ARG PUBLIC_API_URL=/api
ENV PUBLIC_API_URL=${PUBLIC_API_URL}
COPY . .
RUN --mount=type=cache,id=personallife-pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@personallife/web..."
RUN pnpm --filter "@personallife/web..." run build

FROM ${NGINX_IMAGE} AS runtime
ENV NGINX_ENVSUBST_FILTER='^(API_UPSTREAM|NGINX_RESOLVER|CSP_CONNECT_SRC|CSP_MEDIA_SRC|CSP_UPLOAD_SRC)$' \
    NGINX_RESOLVER=127.0.0.11 \
    CSP_CONNECT_SRC='' \
    CSP_MEDIA_SRC='' \
    CSP_UPLOAD_SRC='' \
    CSP_REQUIRE_MEDIA_ORIGINS=false
COPY --chmod=755 infra/docker/nginx-require-env.sh /docker-entrypoint.d/05-require-env.sh
COPY --chmod=755 infra/docker/nginx-verify-config.sh /docker-entrypoint.d/25-verify-config.sh
COPY infra/docker/nginx-security-headers.conf.template /etc/nginx/templates/snippets/security-headers.conf.template
COPY infra/docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
