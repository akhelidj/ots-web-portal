# Production database access

The production database is **Postgres 16 on AWS RDS** (not in the Docker stack and not on the
Lightsail instance). The API reaches it through `DATABASE_URL` in `/opt/ots/.env` on the
instance. Credentials live only there and in the AWS console. **Never** put the password in
the repo, a doc, a ticket or a chat.

## Connect

From the Lightsail instance (the RDS security group allows it):

```bash
sudo bash -c 'set -a; . /opt/ots/.env; psql "${DATABASE_URL%%\?*}?sslmode=require"'
```

The `${...%%\?*}` part drops Prisma's `?schema=public`, which psql rejects. TLS is required.

## Rules for a manual data fix

1. **Read first.** Run only `SELECT`s, and check the result matches what you expect.
2. **Snapshot before writing.** Take an RDS manual snapshot (AWS console → RDS → Snapshots), or
   `pg_dump` the affected tables, so the change can be undone.
3. **One transaction.** `BEGIN;` the change, `SELECT` to confirm it, then `COMMIT;` (or
   `ROLLBACK;`). Check the row count of every `INSERT`/`UPDATE`.
4. **Add, never edit history.** Signature pointers and transition/audit logs are history. Fix a
   wrong frozen signature by inserting a new `ReportSignature` row (the export reads the latest
   per slot); do not rewrite old rows.
5. **Write it down.** Note what was changed and why in the PR or issue that prompted it.

## Table names

Prisma creates quoted, case-sensitive names: `"InspectionReport"`,
`"InspectionReportTransitionLog"`, `"ReportSignature"`, `"UserSignature"`, `"AuditLog"`,
`"User"`. Always quote them in SQL.

## Rotating the password

Change it in RDS (or `ALTER USER` as the master user), update `DATABASE_URL` in
`/opt/ots/.env`, then restart the API (`cd /opt/ots && docker compose up -d api`).
