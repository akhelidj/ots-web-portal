# Operations

Production is one Lightsail Ubuntu instance running Docker Compose in `/opt/ots` (Caddy, API,
Gotenberg), a Lightsail managed Postgres 17 and an S3 bucket. There is no staging: **every push
to `master` deploys**.

## Release

1. Work on a branch, open a pull request into `develop`.
2. Open a pull request `develop` → `master` and merge it once CI is green. Never push straight
   to `master`: the free plan cannot enforce this.

CI (`.github/workflows/ci.yml`) checks formatting, lint, types, unit tests and builds, and runs
the API integration tests against Postgres. `deploy.yml` then builds, uploads to
`/opt/ots/releases/<sha>/` and runs `deploy/remote-deploy.sh`, which:

1. builds the new images while the old API keeps serving;
2. runs the migrations, and stops there if one fails;
3. starts the new API and rolls back to the previous image if it is not healthy;
4. publishes the portal and keeps the last 5 releases.

**Migrations must stay compatible with the previous release** (add first, remove in a later
release), because a rollback runs the old API on the new schema.

## Roll back by hand

```bash
cd /opt/ots && docker tag ots_api:previous ots_api:latest && docker compose up -d --no-build api
```

Then revert on `master`. Migrations are not undone. Older portal builds are in
`/opt/ots/releases/<sha>/portal/`.

## Server setup

| GitHub Actions secret or variable | Value                             |
| --------------------------------- | --------------------------------- |
| `DEPLOY_HOST`                     | static IP of the instance         |
| `DEPLOY_USER`                     | SSH user in the `docker` group    |
| `DEPLOY_SSH_KEY`                  | private key used only for deploys |
| `DEPLOY_KNOWN_HOSTS`              | the server's host key line        |
| `PROD_API_URL`                    | public API address (variable)     |

The server needs `rsync`, port 22 open to GitHub runners, and keeps its own `.env`, `Caddyfile`
and `caddy/`. A new database needs the Prisma migration history before the first deploy.

## Logs

One JSON line per request (no query strings, bodies or headers), and the stack of server
errors. They go to the journal:

```bash
journalctl CONTAINER_NAME=ots_api --since "1 hour ago" -o cat
journalctl CONTAINER_NAME=ots_api -o cat | grep <request-id>
```

A user can quote the request id from an error message (`X-Request-Id`). `LOG_LEVELS` limits the
framework logger, not the request log. Logs exist only on this host and there is no alerting.

## Database

The connection string is `DATABASE_URL` in `/opt/ots/.env`. Never copy the password anywhere.

```bash
sudo bash -c 'set -a; . /opt/ots/.env; psql "${DATABASE_URL%%\?*}?sslmode=require"'
```

For a manual fix: read first, take a snapshot, work in one transaction, check the row counts,
never rewrite history rows (signatures, transition and audit logs), and note what you did.
Table names are case sensitive (`"InspectionReport"`).

## Recovery

- The database has 7 days of point-in-time backups. A restore creates a **new** database; copy
  back what you need.
- The S3 bucket has **no versioning**: deleted attachments and template files are gone, and a
  database restore does not bring them back.
