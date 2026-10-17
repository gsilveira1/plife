# syntax=docker/dockerfile:1.7
# PostgreSQL 16 for Fly.io with WAL-G (continuous archive + daily base backup),
# supercronic (schedule) and postgres_exporter (metrics). Section 12.2 of the architecture.
#
# Build from the repository root:
#   docker build -f infra/fly/db/Dockerfile -t personallife-db .
#
# Processes in the container (started by entrypoint.sh):
#   postgres            the database, with archive_command = wal-g wal-push
#   supercronic         runs backup.sh every day (see crontab)
#   postgres_exporter   Prometheus metrics on :9187, with the custom queries of postgres_exporter/queries.yaml

FROM postgres:16.15-bookworm

ARG WALG_VERSION=v3.0.9
ARG SUPERCRONIC_VERSION=v0.2.50
ARG SUPERCRONIC_SHA256=d2d7c97fbfefc763d5bbcbbb3f8d61f9dd3410ce5d05a737c414994b80b8cdd0
ARG POSTGRES_EXPORTER_VERSION=0.20.1
ARG POSTGRES_EXPORTER_SHA256=89d4f7e7920cad48fdc3133f789556ef5253c330a9f5fdace3bdb6344c0a8b5a

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl gosu; \
    rm -rf /var/lib/apt/lists/*

# WAL-G. The release publishes a .sha256 file next to each archive.
RUN set -eux; \
    cd /tmp; \
    base="https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}"; \
    curl -fsSL -o wal-g.tar.gz "${base}/wal-g-pg-22.04-amd64.tar.gz"; \
    curl -fsSL -o wal-g.tar.gz.sha256 "${base}/wal-g-pg-22.04-amd64.tar.gz.sha256"; \
    echo "$(cut -d' ' -f1 wal-g.tar.gz.sha256)  wal-g.tar.gz" | sha256sum -c -; \
    tar -xzf wal-g.tar.gz; \
    mv wal-g-pg-22.04-amd64 /usr/local/bin/wal-g; \
    chmod 0755 /usr/local/bin/wal-g; \
    rm -f wal-g.tar.gz wal-g.tar.gz.sha256; \
    wal-g --version

# supercronic (cron for containers: logs to stdout, no daemon).
RUN set -eux; \
    curl -fsSL -o /usr/local/bin/supercronic \
      "https://github.com/aptible/supercronic/releases/download/${SUPERCRONIC_VERSION}/supercronic-linux-amd64"; \
    echo "${SUPERCRONIC_SHA256}  /usr/local/bin/supercronic" | sha256sum -c -; \
    chmod 0755 /usr/local/bin/supercronic; \
    supercronic -version

# postgres_exporter.
RUN set -eux; \
    cd /tmp; \
    name="postgres_exporter-${POSTGRES_EXPORTER_VERSION}.linux-amd64"; \
    curl -fsSL -o pe.tar.gz \
      "https://github.com/prometheus-community/postgres_exporter/releases/download/v${POSTGRES_EXPORTER_VERSION}/${name}.tar.gz"; \
    echo "${POSTGRES_EXPORTER_SHA256}  pe.tar.gz" | sha256sum -c -; \
    tar -xzf pe.tar.gz; \
    mv "${name}/postgres_exporter" /usr/local/bin/postgres_exporter; \
    rm -rf pe.tar.gz "${name}"; \
    postgres_exporter --version

COPY --chmod=755 infra/fly/db/entrypoint.sh /usr/local/bin/personallife-entrypoint.sh
COPY --chmod=755 infra/fly/db/backup.sh /usr/local/bin/backup.sh
COPY --chmod=755 infra/fly/db/restore-test.sh /usr/local/bin/restore-test.sh
COPY infra/fly/db/crontab /etc/personallife/crontab
COPY infra/fly/db/postgres_exporter/queries.yaml /etc/personallife/postgres_exporter.yaml
COPY infra/fly/db/postgres_exporter/config.yml /etc/personallife/postgres_exporter_config.yml
# The same role script as the local compose stack (personallife_app without BYPASSRLS).
COPY --chmod=755 infra/compose/db-init/01-roles.sh /docker-entrypoint-initdb.d/01-roles.sh

EXPOSE 5432 9187
ENTRYPOINT ["/usr/local/bin/personallife-entrypoint.sh"]
CMD ["postgres"]
