# Overview

Nx monorepo over npm workspaces with two apps and no shared libraries.

| Part      | What                                                           |
| --------- | -------------------------------------------------------------- |
| `portal/` | Angular 22 PWA, offline-first (IndexedDB + outbox)             |
| `api/`    | NestJS 12, Postgres via Prisma 5                               |
| Files     | `AttachmentStorage`: local disk or S3 (`STORAGE_DRIVER`)       |
| PDF       | Gotenberg converts the exported workbook (`PDF_CONVERTER_URL`) |

The portal talks to the API over HTTP (`environment.apiUrl`) with a JWT added by an
interceptor. There is no global route prefix: controllers sit at the root, except
`FilesController` under `/api/files`. The controllers and DTOs in `api/src/app/` are the
reference for endpoints.

## Request pipeline

1. Rate limit (600 per minute; sign-in endpoints are stricter).
2. `DefaultDenyGuard`: every route needs a JWT unless marked `@Public`.
3. `SignatureRequiredGuard`: an Inspector without a signature cannot change anything.
4. `RolesGuard` + `@Roles` on the controller or method.
5. `IdempotencyInterceptor`: a repeated `Idempotency-Key` returns the stored answer.

Every response carries `X-Request-Id`. Environment variables are validated at boot.

## Data rules

- `PrismaService` is the only database client. It does not add tenant filters: **every query
  must filter by `tenantId` itself**.
- Mutable records carry `version`. A write compares the client's version and re-checks it in
  the transaction (`updateMany({ where: { version } })`); a mismatch is a `409`.

## Module boundaries

`architecture.spec.ts` in each app fails on a broken rule.

- No import cycles between files or modules.
- Portal: `core` ← `shared` ← `features`. Feature to feature only where listed in the guard.
- API: `common`, `prisma`, `statistics`, `storage` and `config` never import a business module.

Put a shared piece in the lowest layer that serves it.
