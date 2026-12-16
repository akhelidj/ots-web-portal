# ADR-0003: Shared database scoped by tenant

## Decision

One schema with `tenantId` on the data. The tenant comes from the JWT. The portal keeps one
IndexedDB database per tenant.

## Why

One migration path and one pool, instead of a database or schema per tenant.

## Cost

Isolation is enforced by the application only: a query without `tenantId` leaks data.
