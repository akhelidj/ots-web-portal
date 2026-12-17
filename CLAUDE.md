# CLAUDE.md

Offline-first inspection platform: `portal/` (Angular 22) and `api/` (NestJS 12, Prisma 5.22,
Postgres), Nx over npm workspaces, no shared libraries. Commands are in [README](README.md);
design is in [docs/architecture](docs/architecture/overview.md) and [docs/adr](docs/adr/README.md).

## Rules

- **Offline sync** (`portal/src/app/core/offline/`): add a test before changing it.
- **Concurrency:** every mutable record uses `version` (compare, then guarded `updateMany`,
  `409` on mismatch).
- **Auth** is default-deny: mark public routes `@Public` or they answer `401`.
- **Tenancy:** filter every query by `tenantId`; `PrismaService` does not do it for you.
- **Templates:** usable only when `ACTIVE`, `definitionJson != null` and `APPROVED`. Any new
  consumption path checks all three.
- **Statuses:** only the machines in `api/src/app/common/machines/` decide a status move.
- **Layers:** `architecture.spec.ts` in each app enforces module boundaries.
- **Routes:** no global prefix, except `/api/files`.
- **Portal and API types are duplicated**: change both sides.
- **Not bugs:** `TemplateVersion` is legacy.
- **Keep the docs true:** when behaviour changes, update the functional guide, the in-app Help
  (`portal/src/app/features/help/`) and the page concerned.
- **Releases:** pull requests target `develop`; a push to `master` deploys.

## Toolchain

TypeScript stays on 6.0 (Angular and typescript-eslint require below 6.1). Nest 12 is ESM, so
API Jest runs with `--experimental-vm-modules`. Unit tests do not typecheck: run
`npm run typecheck`. Components keep `ChangeDetectionStrategy.Eager`.

## graphify

A local knowledge graph may exist in `graphify-out/` (git-ignored). For codebase questions run
`graphify query "<question>"` when `graphify-out/graph.json` exists. A post-commit hook rebuilds
it; after other code changes run `graphify update .`.
