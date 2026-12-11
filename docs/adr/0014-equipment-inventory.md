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

## Addendum — batch numbers

The inventory's `number` is the tool's **batch number / serial number** (the Equipment page labels it so).

- **Export:** the `objectListNumbers` transform writes only the batch number of each row (the name when a row has none), joined with the separator — no `#`, no name. Templates built or defined after this change use it; stored templates were rewritten by the migration `equipment_export_batch_number_only`. `objectListJoin` stays for old definitions.
- **Reports:** a row with a batch number is shown as plain text (name — number) and cannot be edited; it must be picked from the inventory. The API enforces this on save (`400` for a number that is neither in the tenant's inventory nor already on the stored report). Only a supervisor or admin changes a batch number, on the Equipment page. Name-only rows (e.g. inspection methods) are still typed freely.
- **Reports keep their own copy.** Changing or deleting an inventory tool never alters a report, which only holds the value; no propagation to existing reports.

## Addendum — tool-bound tokens and number lists

- **Several numbers per tool.** A tool's `number` may hold a list separated by `;` (`A123;B456`). The API trims, drops empties and de-duplicates on save (`equipment/tool-numbers.ts`, mirrored in the portal). The limit is 1000 characters.
- **Token bound to equipment.** A header field of type `object-list` ("List of tools") names the inventory equipment it stands for in `tool` (its NAME, not an id, so renaming is a template change and a re-created tool keeps working). The Define wizard requires it for new definitions; the API stays tolerant of definitions without it.
- **Inspection.** A bound token is one dropdown on the Specs tab: `N/A` plus every number of the active tools with that name (their lists are merged). The report still stores one `{ name, number }` row (`N/A` as the number), so export and revisions are unchanged.
- **Server check.** `assertBatchNumbersFromInventory` accepts `N/A`, and any single number from the `;` list of a tool with that name. The joined string is not a number.
- **Unbound lists** keep working as before; "Add from inventory" offers each number of a multi-number tool as its own option.
