# PersonalLife on Fly.io

This folder has the Fly.io configuration of section 12 of the architecture. Run all `flyctl` commands from the repository root.

## 1. Topology (section 12.1)

| App                      | Config                                            | Image                                    | Network      | Purpose                                                                                 |
| ------------------------ | ------------------------------------------------- | ---------------------------------------- | ------------ | --------------------------------------------------------------------------------------- |
| `personallife-api`       | `fly.api.toml`                                    | `infra/docker/api.Dockerfile`            | Public HTTPS | NestJS API. Two machines in `gru`. One machine is always on.                            |
| `personallife-web`       | `fly.web.toml`                                    | `infra/docker/web.Dockerfile`            | Public HTTPS | Static Astro build behind nginx. Proxies `/api/` to the API.                            |
| `personallife-pgbouncer` | `fly.pgbouncer.toml`                              | `edoburu/pgbouncer`                      | Private only | Connection pool in transaction mode.                                                    |
| `personallife-db`        | `fly.db.toml`                                     | `infra/fly/db/Dockerfile`                | Private only | PostgreSQL 16 with a volume, WAL-G, supercronic and `postgres_exporter`.                |
| `personallife-collector` | `fly.collector.toml`                              | `infra/fly/collector/Dockerfile`         | Private only | OpenTelemetry Collector. Exports to Grafana Cloud.                                      |
| `personallife-mailpit`   | `fly.mailpit.toml`                                | `infra/fly/mailpit/Dockerfile`           | Private only | Receives the auth e-mails of the API (section 16.4). The operator reads them in the UI. |
| `personallife-evolution` | `fly.evolution.toml`                              | image `evoapicloud/evolution-api:v2.3.7` | Private only | The WhatsApp numbers of the tenants (section 10).                                       |
| `personallife-pr-<n>-*`  | `fly.db-preview.toml` and the api and web configs | same images                              | Public HTTPS | Preview of a pull request. `infra/scripts/preview.sh` creates and destroys them.        |

`personallife-api` has two process groups (section 15.3): `app` (`node dist/main.js`, the HTTP service) and `worker` (`node dist/worker.js`, the media worker with sharp and ffmpeg, no HTTP service). The image installs ffmpeg. Scale the worker with `flyctl scale count worker=<n> --app personallife-api`.

Private apps have no `[http_service]` and no `[[services]]`. Fly gives them no public IP. Other apps reach them with `<app>.internal` on the private network (IPv6). All servers must listen on `::` or `*`.

Staging uses the same configs with the suffix `-staging` in the app name (`flyctl deploy --app personallife-api-staging`).

WARNING: the preview apps (`personallife-pr-<n>-*`) run the code of a pull request. When they run in the same Fly organization as production, that code can reach every private app of production on the private network (`personallife-db.internal`, `personallife-mailpit.internal`, and the others). Run the previews in a separate Fly organization (`FLY_ORG` of the GitHub variables, with its own `FLY_API_TOKEN`). If the previews stay in the organization of production, the risk exists: the passwords of the databases and the SMTP auth of Mailpit (P2-S5) are then the only protection.

## 2. Secrets

Set each secret with `flyctl secrets set --app <app> KEY=value`. Never put a secret in a `fly.*.toml` file.

### `personallife-db`

| Secret                                       | Value                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `POSTGRES_PASSWORD`                          | Password of the superuser `postgres`. Only the database machine uses it.                               |
| `APP_DB_PASSWORD`                            | Password of `personallife_app` (no `BYPASSRLS`, not the owner of the tables).                          |
| `ADMIN_DB_PASSWORD`                          | Password of `personallife_admin` (owner of the schema, runs the migrations, serves the admin console). |
| `WALG_S3_PREFIX`                             | `s3://<bucket>/personallife-db`                                                                        |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credentials of the bucket.                                                                             |
| `AWS_ENDPOINT`                               | Endpoint of the S3-compatible storage, for example `https://fly.storage.tigris.dev`.                   |
| `AWS_REGION`                                 | Region of the bucket, for example `auto` for Tigris.                                                   |
| `AWS_S3_FORCE_PATH_STYLE`                    | `true` for most S3-compatible services.                                                                |
| `ALERT_WEBHOOK_URL`                          | Optional. Discord webhook. Receives a message when a backup or a restore test fails.                   |

The entrypoint refuses to start the production database without the WAL-G secrets (`BACKUPS_REQUIRED=true`).

### `personallife-pgbouncer`

| Secret        | Value                                |
| ------------- | ------------------------------------ |
| `DB_PASSWORD` | The same value as `APP_DB_PASSWORD`. |

### `personallife-api`

| Secret                                    | Value                                                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                            | `postgresql://personallife_app:<APP_DB_PASSWORD>@personallife-pgbouncer.internal:5432/personallife`                                                                      |
| `DATABASE_URL_MIGRATE`                    | `postgresql://personallife_admin:<ADMIN_DB_PASSWORD>@personallife-db.internal:5432/personallife`                                                                         |
| `DATABASE_URL_ADMIN`                      | The same value as `DATABASE_URL_MIGRATE`.                                                                                                                                |
| `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`       | RS256 PEM keys on one line with `\n`. Generate them with `pnpm --filter @personallife/api gen:keys`.                                                                     |
| `ENCRYPTION_MASTER_KEY`                   | Master key of the envelope encryption (section 12.3). Random, 32 bytes, base64.                                                                                          |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Only for the first seed. Remove them after the seed.                                                                                                                     |
| `MAIL_SMTP_URL`                           | `smtp://<user>:<password>@personallife-mailpit.internal:1025`, with the `MP_SMTP_AUTH` pair of Mailpit (section 9). Staging: the pair of `personallife-mailpit-staging`. |

### `personallife-collector`

| Secret                  | Value                                    |
| ----------------------- | ---------------------------------------- |
| `GRAFANA_OTLP_ENDPOINT` | OTLP gateway of the Grafana Cloud stack. |
| `GRAFANA_OTLP_AUTH`     | Base64 of `<instance id>:<API token>`.   |

### `personallife-mailpit`

| Secret                                                                                         | Value                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `MP_UI_AUTH`                                                                                   | `<user>:<password>` of the web UI and the API of Mailpit. Use a random password of 20 or more characters.                               |
| `MP_SMTP_AUTH`                                                                                 | `<user>:<password>` of the SMTP server. Use a random password of 20 or more characters. The API sends the same pair in `MAIL_SMTP_URL`. |
| `MP_SMTP_RELAY_HOST`, `MP_SMTP_RELAY_PORT`, `MP_SMTP_RELAY_USERNAME`, `MP_SMTP_RELAY_PASSWORD` | Optional. Only after the choice of a real e-mail provider (section 9).                                                                  |

### `personallife-web` (no secrets, `[env]` of `fly.web.toml`)

The web container builds its Content-Security-Policy from these variables. `infra/docker/nginx-require-env.sh` checks them at start. The container does not start when a value is not a list of origins (`https://<host>[:<port>]`, lower case, no path).

| Variable                    | Value                                                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `CSP_MEDIA_SRC`             | The origin of `MEDIA_PUBLIC_BASE_URL` of the API (the CDN of `media-public`). Goes into `img-src`, `media-src`, and `connect-src`.      |
| `CSP_UPLOAD_SRC`            | The origin of the signed upload URLs (`S3_ENDPOINT` of the API, for example `https://fly.storage.tigris.dev`). Goes into `connect-src`. |
| `CSP_REQUIRE_MEDIA_ORIGINS` | `true` in production: an empty `CSP_MEDIA_SRC` or `CSP_UPLOAD_SRC` stops the container.                                                 |
| `CSP_CONNECT_SRC`           | Optional. Other origins for `connect-src` (for example an OTLP endpoint).                                                               |

The committed values use the domain of the product, `personallife.com.br` (architecture section 14, item 30). `tests/infra` renders the header and checks the directives.

### GitHub Actions

| Secret or variable                                            | Use                                                                                                           |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `FLY_API_TOKEN` (secret)                                      | Deploy token of the Fly organization. When it is absent, the preview and deploy jobs skip with a log line.    |
| `FLY_ORG` (variable)                                          | Name of the Fly organization. Default `personal`.                                                             |
| `STAGING_API_URL`, `STAGING_WEB_URL` (variables)              | URLs of the staging apps for the nightly tests.                                                               |
| `STAGING_CSP_MEDIA_SRC`, `STAGING_CSP_UPLOAD_SRC` (variables) | Optional. The CSP media origins of staging. When they are not set, staging uses the values of `fly.web.toml`. |
| `K6_LOGIN_EMAIL`, `K6_LOGIN_PASSWORD` (secrets)               | A trainer account on staging for the load tests.                                                              |

## 3. First deploy

1. Create the apps: `flyctl apps create personallife-db --org <org>` and the same for `pgbouncer`, `collector`, `mailpit`, `api`, and `web`.
2. Create the volume: `flyctl volumes create personallife_db_data --app personallife-db --region gru --size 10`.
3. Create the bucket for the backups (Tigris: `flyctl storage create`). Set the secrets of section 2.
4. Deploy the database: `flyctl deploy . --config infra/fly/fly.db.toml --dockerfile infra/fly/db/Dockerfile --ha=false`.
5. Deploy PgBouncer: `flyctl deploy . --config infra/fly/fly.pgbouncer.toml --ha=false`.
6. Deploy the collector: `flyctl deploy . --config infra/fly/fly.collector.toml --dockerfile infra/fly/collector/Dockerfile --ha=false`.
7. Create and deploy Mailpit (section 9). The API sends the auth e-mails to it.
8. Deploy the API: `flyctl deploy . --config infra/fly/fly.api.toml --dockerfile infra/docker/api.Dockerfile`. The release command runs the migrations and the pg-boss install (`db:release`).
9. Seed the data: `flyctl ssh console --app personallife-api -C "pnpm --filter @personallife/api db:seed"`.
10. Scale the API to two machines: `flyctl scale count 2 --app personallife-api --region gru`.
11. Deploy the web: `flyctl deploy . --config infra/fly/fly.web.toml --dockerfile infra/docker/web.Dockerfile`.
12. Run the first backup by hand (section 4) and then the restore test.

## 4. Backup and restore runbook

### How the backup works

- `archive_command = wal-g wal-push %p`: PostgreSQL sends each WAL segment to the bucket. `archive_timeout = 60` limits the data loss to one minute (RPO).
- `supercronic` runs `backup.sh` every day at 06:00 UTC (03:00 in Sao Paulo). The script makes a base backup, keeps the last `BACKUP_RETAIN_FULL` (7) full backups, and records the result in `ops.backup_runs`.
- `postgres_exporter` reads `ops.backup_runs` and `pg_stat_archiver` (metrics `personallife_backup_*` and `personallife_archiver_*`).

### Backup by hand

```
flyctl ssh console --app personallife-db -C "gosu postgres /usr/local/bin/backup.sh"
```

### Restore test

The nightly workflow runs this command. Run it by hand after a change in the database image:

```
flyctl ssh console --app personallife-db -C "gosu postgres /usr/local/bin/restore-test.sh"
```

The script restores the latest backup into a temporary directory, replays the WAL, starts a second instance on port 5433, counts the rows of `tenants`, reads the latest `training_sessions` row, and removes the temporary instance. The result goes to `ops.backup_runs` with `kind = 'restore-test'`.

Local test of the scripts (file backend instead of S3):

```
docker build -f infra/fly/db/Dockerfile -t personallife-db .
docker run -d --name pl-db -e POSTGRES_PASSWORD=x -e APP_DB_PASSWORD=x -e ADMIN_DB_PASSWORD=x \
  -e POSTGRES_DB=personallife -e PGDATA=/var/lib/postgresql/data/pgdata \
  -e WALG_FILE_PREFIX=/backups -v pl-backups:/backups personallife-db
docker exec pl-db chown postgres:postgres /backups
docker exec -u postgres -e PGDATA=/var/lib/postgresql/data/pgdata -e WALG_FILE_PREFIX=/backups -e POSTGRES_DB=personallife pl-db backup.sh
docker exec -u postgres -e PGDATA=/var/lib/postgresql/data/pgdata -e WALG_FILE_PREFIX=/backups -e POSTGRES_DB=personallife pl-db restore-test.sh
```

### Restore in production (disaster)

WARNING: this procedure replaces the data of the volume. Do it only after the team agrees.

1. Stop the API: `flyctl scale count 0 --app personallife-api`.
2. Open a console on the database machine: `flyctl ssh console --app personallife-db`.
3. Stop PostgreSQL: `gosu postgres pg_ctl -D "$PGDATA" -m fast stop`.
4. Move the old data away: `mv "$PGDATA" "$PGDATA.broken"`.
5. Fetch the backup: `gosu postgres wal-g backup-fetch "$PGDATA" LATEST`.
6. For a point in time, write `recovery_target_time = '<UTC time>'` into `$PGDATA/postgresql.auto.conf`.
7. Write `restore_command = 'wal-g wal-fetch %f %p'` into `$PGDATA/postgresql.auto.conf` and create `$PGDATA/recovery.signal`.
8. Restart the machine: `flyctl machine restart <id> --app personallife-db`. PostgreSQL replays the WAL and promotes.
9. Run the restore test against the new state. Then start the API again: `flyctl scale count 2 --app personallife-api`.
10. Remove `$PGDATA.broken` after one week.

## 5. Monthly patch of the minor version

1. Change the tag in `infra/fly/db/Dockerfile` (for example `postgres:16.15-bookworm` to `postgres:16.16-bookworm`). Keep the major version 16. A major upgrade needs `pg_upgrade` and its own plan.
2. Build the image locally and run the local backup and restore test (section 4).
3. Deploy to staging: `flyctl deploy . --config infra/fly/fly.db.toml --app personallife-db-staging --dockerfile infra/fly/db/Dockerfile --ha=false`.
4. Run the restore test on staging.
5. Make a backup by hand in production. Then deploy to production with the same command and the production app name. The downtime is the restart of one machine (about one minute).
6. Check the alerts and the logs for one hour.

Also check for new versions of WAL-G, supercronic, and `postgres_exporter` in the `ARG` lines of the Dockerfile. Update the checksums together with the versions.

## 6. Alerts (section 12.2, item 5)

Fly scrapes `[metrics]` of `personallife-db` into its Prometheus. Add the Fly Prometheus as a data source in Grafana Cloud and create these alert rules:

| Alert                               | Expression                                                                                                                               | Severity |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Disk above 80 %                     | `fly_volume_used_pct > 80` (Fly metric of the volume)                                                                                    | warning  |
| Backup older than 24 h              | `personallife_backup_last_ok_age_seconds{kind="base-backup"} > 86400` or absent                                                          | critical |
| WAL archive stopped                 | `personallife_archiver_last_archived_age_seconds > 900` or `increase(personallife_archiver_failed_count[15m]) > 0`                       | critical |
| Restore test failed                 | `personallife_backup_failed_last_7d{kind="restore-test"} > 0` or `personallife_backup_last_ok_age_seconds{kind="restore-test"} > 172800` | warning  |
| Replication (when a replica exists) | `pg_replication_lag_seconds > 300` or `pg_stat_replication` with zero rows                                                               | critical |
| Connections                         | `pg_stat_activity_count > 0.8 * pg_settings_max_connections`                                                                             | warning  |

The scripts also post to `ALERT_WEBHOOK_URL` (Discord) when a backup or a restore test fails.

The API and the worker send their metrics through the OTel collector to Grafana Cloud. Create these alert rules there, with the Discord contact point of the team:

| Alert                                     | Expression                                                                            | Severity |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| Job runner at the start limit (P2-A3)     | `increase(personallife_jobs_start_exhausted_total[15m]) > 0`                          | critical |
| Job runner start errors (P2-A3)           | `increase(personallife_jobs_runtime_errors_total{jobs_phase="start"}[15m]) > 3`       | warning  |
| Auth e-mail limit of the platform (P2-S3) | `increase(personallife_auth_mail_limited_total{limit_kind="global_hourly"}[15m]) > 0` | critical |
| Auth e-mail limit of one IP (P2-S3)       | `increase(personallife_auth_mail_limited_total{limit_kind="ip_daily"}[1h]) > 20`      | warning  |
| Auth e-mails not queued                   | `increase(personallife_auth_mail_enqueue_failures_total[15m]) > 0`                    | warning  |

The API also writes a log line with `alert=auth.mail_limit` for each e-mail that a limit stops (the hash of the IP address, never the address). The limits are `AUTH_MAIL_GLOBAL_HOURLY_LIMIT` (default 200 for each hour) and `AUTH_MAIL_IP_DAILY_LIMIT` (default 20 for each IP address and day). The counters are in the memory of each API machine: with more than one machine, the real limits are higher, and a restart sets them to zero.

## 7. LGPD note on backup copies

The database, the API, and the primary backup bucket are in the region `gru` (Sao Paulo). The data stays in Brazil.

If the team keeps a second copy of the backups with a provider outside Brazil (section 12.2, item 1), this is an international transfer of personal data. Before the team creates that copy:

1. Record the provider, the country, and the legal base in the privacy policy.
2. Encrypt the copy with a key that stays in Brazil (`WALG_LIBSODIUM_KEY` or `WALG_PGP_KEY`).
3. Add the copy to the restore test schedule.

## 8. Exercise media buckets on Tigris (section 15.3, review finding R-S6)

The exercise media uses two buckets. Do these steps one time for each environment (production and staging). Use the S3 API of Tigris with the AWS CLI. Set the credentials of the media buckets in the environment first (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`).

CAUTION: the bucket policy and CORS support of Tigris can change. Read the current Tigris documentation before you do these steps. The smoke checks of step 6 are the proof. Do not skip them.

| Bucket         | Access                                                                       | Read by                     |
| -------------- | ---------------------------------------------------------------------------- | --------------------------- |
| `media-raw`    | Private. Only signed URLs (the upload PUT of the trainer, the worker reads). | The worker only.            |
| `media-public` | Anonymous `s3:GetObject` only. No anonymous `s3:ListBucket`.                 | The CDN and the client PWA. |

Variables of the commands below (examples, change them for each environment):

```
export S3=https://fly.storage.tigris.dev
export WEB_ORIGIN=https://app.personallife.com.br   # PUBLIC_WEB_URL of the API
export CDN=https://media.personallife.com.br         # MEDIA_PUBLIC_BASE_URL of the API
```

1. Create the two buckets as private buckets. Do not use the "public" option of `flyctl storage create`, because a public option can also allow the list of the keys.

   ```
   flyctl storage create --name media-raw
   flyctl storage create --name media-public
   ```

2. Give anonymous users only `s3:GetObject` on the objects of `media-public`. The RepDB license (term 3) does not allow a public list of the library. Do not use a canned "public-read" or "download" policy: they can include `s3:ListBucket`.

   ```
   aws --endpoint-url "$S3" s3api put-bucket-policy --bucket media-public --policy '{
     "Version": "2012-10-17",
     "Statement": [{ "Effect": "Allow", "Principal": "*", "Action": ["s3:GetObject"],
                     "Resource": ["arn:aws:s3:::media-public/*"] }]
   }'
   ```

3. Add the CORS rule of `media-public`. The offline pre-download of the PWA is a CORS `fetch`, and Safari reads videos with `Range` requests.

   ```
   aws --endpoint-url "$S3" s3api put-bucket-cors --bucket media-public --cors-configuration '{
     "CORSRules": [{ "AllowedOrigins": ["'"$WEB_ORIGIN"'"], "AllowedMethods": ["GET", "HEAD"],
                     "AllowedHeaders": ["Range"],
                     "ExposeHeaders": ["Content-Length", "Content-Range", "Accept-Ranges", "ETag"],
                     "MaxAgeSeconds": 3600 }]
   }'
   ```

4. Add the CORS rule of `media-raw`. The browser of the trainer sends the file with a PUT to the signed URL. The signed URL has the header `content-type`.

   ```
   aws --endpoint-url "$S3" s3api put-bucket-cors --bucket media-raw --cors-configuration '{
     "CORSRules": [{ "AllowedOrigins": ["'"$WEB_ORIGIN"'"], "AllowedMethods": ["PUT"],
                     "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
   }'
   ```

5. Put the CDN in front of `media-public` only. Do not put the CDN in front of the bucket list endpoint or in front of `media-raw`. Set the CDN to keep the `Cache-Control` header of the origin. The worker writes each public object with `Cache-Control: public, max-age=31536000, immutable` (the keys contain the SHA-256 of the content, so an object never changes).

6. Do the smoke checks. Do them again after each change of the buckets or of the CDN.

   ```
   # An anonymous list of the bucket root must give 403 or 404.
   curl -s -o /dev/null -w '%{http_code}\n' "$S3/media-public/"
   curl -s -o /dev/null -w '%{http_code}\n' "$S3/media-public?list-type=2"
   curl -s -o /dev/null -w '%{http_code}\n' "$CDN/"
   # A media object must give 200, the immutable cache header, and the CORS header for the web origin.
   curl -sI -H "Origin: $WEB_ORIGIN" "$CDN/ex/<sha256>/thumb.webp" | grep -iE '^(HTTP|cache-control|access-control-allow-origin)'
   # The raw bucket must refuse an anonymous read.
   curl -s -o /dev/null -w '%{http_code}\n' "$S3/media-raw/"
   ```

   If a list check gives 200, remove the anonymous access of the bucket at once. Then do step 2 again.

7. Set the API variables (`MEDIA_STORAGE=s3`, `MEDIA_RAW_BUCKET`, `MEDIA_PUBLIC_BUCKET`, `MEDIA_PUBLIC_BASE_URL=$CDN`, `S3_ENDPOINT=$S3`) and the web variables `CSP_MEDIA_SRC=$CDN` and `CSP_UPLOAD_SRC=$S3` (section 2). The two configs must agree, or the CSP blocks the media.

## 9. Mailpit: the auth e-mails (section 16.4, HITL decision 2026-10-18)

Mailpit receives all the auth e-mails of the API: the sign-up confirmation, the sign-up notice, and the password reset. It is a private app: it has no public IP, and only the apps of the organization reach it on `personallife-mailpit.internal`. Until a real e-mail provider exists, the operator opens the UI and sends the confirmation link to the trainer.

| Item      | Value                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SMTP      | `personallife-mailpit.internal:1025`, with the SMTP auth of `MP_SMTP_AUTH` and no TLS (`MP_SMTP_AUTH_ALLOW_INSECURE=true`). Only the private network (WireGuard) reaches it. |
| UI        | Port `8025`, with the basic auth of `MP_UI_AUTH`. Open it only with `flyctl proxy`.                                                                                          |
| Start     | `mailpit/require-auth.sh` stops the container when `MP_UI_AUTH` or `MP_SMTP_AUTH` is missing or has a password of less than 16 characters (P2-S5).                           |
| Storage   | The volume `personallife_mailpit_data` at `/data` (`MP_DATABASE=/data/mailpit.db`).                                                                                          |
| Retention | `MP_MAX_AGE=1d` and `MP_MAX_MESSAGES=5000` (LGPD, HITL decision 2026-10-18: the messages hold e-mail addresses and links).                                                   |
| API       | `MAIL_TRANSPORT=smtp` in `fly.api.toml`. `MAIL_SMTP_URL` with the SMTP credentials is a secret of the API app.                                                               |

WARNING: the commands below change production. Run them only for the production organization, and only one time. A second `volumes create` makes a second volume.

1. Create the app: `flyctl apps create personallife-mailpit --org <org>`.
2. Create the volume: `flyctl volumes create personallife_mailpit_data --app personallife-mailpit --region gru --size 1`.
3. Set the credentials of the UI and of SMTP: `flyctl secrets set --app personallife-mailpit MP_UI_AUTH='<user>:<random password>' MP_SMTP_AUTH='personallife-api:<random password>'`. Keep the passwords in the password manager of the team.
4. Deploy: `flyctl deploy . --config infra/fly/fly.mailpit.toml --dockerfile infra/fly/mailpit/Dockerfile --ha=false`. The log shows `mailpit: the UI auth and the SMTP auth are set`.
5. Make sure that the app has no public IP: `flyctl ips list --app personallife-mailpit` must show no address.
6. Set the SMTP credentials of the API: `flyctl secrets set --app personallife-api MAIL_SMTP_URL='smtp://personallife-api:<the MP_SMTP_AUTH password>@personallife-mailpit.internal:1025'`. Use the URL encoding for a special character of the password.
7. Deploy the API with the mail settings of `fly.api.toml`. The API logs `mail transport selected` with `transport: smtp`.

CAUTION: since wave C of patch 2, `fly.api.toml` has no `MAIL_SMTP_URL`. Set the secret of step 6 before the next deploy of the API. Without it, the API stops at start (`MAIL_SMTP_URL is required when MAIL_TRANSPORT=smtp`) and the release fails.

A preview app has no Mailpit. Its API writes the e-mails to the log (`MAIL_TRANSPORT=log`) with the links (`MAIL_LOG_LINKS=true`, P2-A2). Read them with `flyctl logs --app personallife-pr-<n>-api` (the field `devOnly.url`). The API refuses `MAIL_LOG_LINKS=true` when `OTEL_RESOURCE_ATTRIBUTES` does not have `deployment.environment=preview`.

Open the UI on your computer:

```
flyctl proxy 8025:8025 --app personallife-mailpit
# Then open http://localhost:8025 and log in with the user and the password of MP_UI_AUTH.
```

Monitoring: the API increments `personallife.mail.config_errors` when production starts with `MAIL_TRANSPORT=log`, and `personallife.auth.mail_enqueue_failures` when it cannot queue an e-mail. A failed delivery shows in `personallife.jobs.runs` (`job.type=auth.mail`, `job.outcome` `retry` or `deadletter`) and in the queue `auth.mail.dlq`.

### Relay to a real e-mail provider (later)

When the first trainer arrives, choose an SMTP provider. Then Mailpit relays each new message to the provider, and keeps a copy. The API does not change.

WARNING: with `MP_SMTP_RELAY_ALL=true`, Mailpit sends every new message to real addresses. Test the relay on staging first.

1. Set the relay secrets: `flyctl secrets set --app personallife-mailpit MP_SMTP_RELAY_HOST=<host> MP_SMTP_RELAY_PORT=587 MP_SMTP_RELAY_USERNAME=<user> MP_SMTP_RELAY_PASSWORD=<password>`.
2. Add these values to `[env]` of `fly.mailpit.toml`: `MP_SMTP_RELAY_STARTTLS = "true"`, `MP_SMTP_RELAY_AUTH = "plain"`, and `MP_SMTP_RELAY_ALL = "true"`. To relay only some recipients, use `MP_SMTP_RELAY_MATCHING = "<regular expression>"` in place of `MP_SMTP_RELAY_ALL`.
3. Make sure that the provider accepts the sender of `MAIL_FROM` (`nao-responda@personallife.com.br`): add the SPF, DKIM, and DMARC records of the provider to the DNS of `personallife.com.br`.
4. Deploy Mailpit again (step 4 above). The log shows `[relay] auto-relaying all new messages`.
5. Send a password reset to an address of the team, and make sure that the e-mail arrives.

## 10. Evolution API: the WhatsApp numbers of the tenants (map #1, issue #9)

The Evolution API keeps the WhatsApp Web session of each tenant number. It is a private app: only the API calls it. The API works without it, and then the WhatsApp routes answer 503.

WARNING: the database `evolution` holds the session keys of the numbers. A person with these keys can use the WhatsApp of the trainer. Give access to this database only to the operator.

1. Create the app: `flyctl apps create personallife-evolution --org <org>`.
2. Create the role and the database in `personallife-db`, as the superuser: `CREATE ROLE evolution LOGIN PASSWORD '<random password>';` and then `CREATE DATABASE evolution OWNER evolution;`.
3. Set the secrets of the app: `flyctl secrets set --app personallife-evolution AUTHENTICATION_API_KEY='<random key>' DATABASE_CONNECTION_URI='postgresql://evolution:<password>@personallife-db.internal:5432/evolution?schema=public'`.
4. Deploy: `flyctl deploy . --config infra/fly/fly.evolution.toml --ha=false`.
5. Make sure that the app has no public IP: `flyctl ips list --app personallife-evolution` must show no address.
6. Set the secrets of the API: `flyctl secrets set --app personallife-api EVOLUTION_API_URL='http://personallife-evolution.internal:8080' EVOLUTION_API_KEY='<the same key>' EVOLUTION_WEBHOOK_SECRET='<openssl rand -hex 32>' EVOLUTION_WEBHOOK_URL='http://app.process.personallife-api.internal:3000/v1/webhooks/evolution'`.

CAUTION: each instance keeps the webhook secret and address of its creation. After a change of `EVOLUTION_WEBHOOK_SECRET` or `EVOLUTION_WEBHOOK_URL`, the webhooks of the old instances fail. The API still reads the live state before each send, and each send and each visit to the WhatsApp page corrects the stored status.

The backup of section 4 copies only the database `personallife`. After a loss of the database `evolution`, each trainer must pair the number again.
