# ADR-0014 — Equipment inventory: reference data, copied into reports

**Status:** Accepted (standing decision)

## Context

Inspectors use the same measuring tools on every inspection and were retyping them into each report's header (`object-list` fields such as "Equipment Used"). The ask: keep an inventory of the tools in the database and let a report pick from it, while still allowing free text. How many of a tool exist is out of scope; the list of tools is the point.

## Decision

A per-tenant **inventory** of tools in **flat categories**:

- `ToolCategory` (`name`, `isActive`) and `Tool` (`name`, `number`, optional `categoryId`, `isActive`). Both carry `tenantId` and `version`. Unique: category `(tenantId, name)`; tool `(tenantId, name, number)` — `number` is `''` when a tool has none, so the index covers the no-number case.
- Managed by **ADMIN and SUPERVISOR** (the same role pair that owns templates); **read** also by INSPECTOR and RECEIVER, who fill in headers. CUSTOMER has no access. Endpoints: [`../api/equipment-endpoints.md`](../api/equipment-endpoints.md).
- Writes follow the standing [optimistic-concurrency](0002-optimistic-concurrency.md) pattern and write an `AuditLog` row in the same transaction. Deleting a category keeps its tools (they become uncategorised).
- **A report copies, never references.** The picker in the shared field primitive (`DefinitionFieldInputComponent`) writes the picked tool's `{ name, number }` into the report's own `headerData` row. Nothing in a report points at an inventory row, so renaming, deactivating or deleting a tool cannot change an existing, approved or exported report — the [revision-snapshot](0001-revision-snapshot-engine.md) and export guarantees are untouched.
- The picker is offered on **every** `object-list` field (dispatch is by type, like the rest of the primitive); free-text rows and "+ Add" still work.
- **Offline:** the inventory is _not_ part of the [offline-sync core](0006-offline-sync-core.md) (no outbox, no IndexedDB schema change). Reads fall back to the last list the device fetched, cached per tenant in `localStorage`, so the picker works offline; managing the inventory is online-only.

## Consequences

- No template change is needed: any existing `object-list` field gains the picker.
- A tool added after a report was started is simply not in that report until picked; and since reports hold copies, a mistyped tool name fixed in the inventory is not retro-fixed in old reports (by design).
- Not modelled yet: quantities, calibration dates/expiry, manufacturer, nested categories, per-customer inventories. The tables can take extra columns later without touching reports.
