# OTS Web Portal (Trackline)

Tubular inspection reports, from reception to the signed document. Offline-first Angular portal
and NestJS API over Postgres, in an Nx workspace.

## Run it

Node version is in `.nvmrc`.

```bash
npm ci
cp api/.env.example api/.env
docker compose up -d
npm run db:migrate
npm run db:seed
npm run start:api      # http://localhost:3000
npm run start:portal   # http://localhost:4200
```

## Check it

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test
```

API integration tests use a disposable database:

```bash
npm run test:db:up
cp api/.env.test.example api/.env.test
npm run test:api:integration
```

## Contribute

[Conventional Commits](https://www.conventionalcommits.org/). Keep behaviour changes and
formatting or renames in separate commits. Git hooks are installed by `npm ci`.

## Documentation

| Read                                                   | For                        |
| ------------------------------------------------------ | -------------------------- |
| [Functional guide](docs/product/functional-guide.md)   | what the application does  |
| [Architecture](docs/architecture/overview.md)          | how it is built            |
| [Reports](docs/architecture/reports.md)                | lifecycle and approval     |
| [State machines](docs/architecture/state-machines.md)  | every status, in one table |
| [Offline sync](docs/architecture/offline-sync.md)      | the outbox                 |
| [Templates and export](docs/architecture/templates.md) | definitions and documents  |
| [Decisions](docs/adr/README.md)                        | why                        |
| [Operations](docs/operations.md)                       | release, logs, database    |
