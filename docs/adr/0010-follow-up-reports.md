# ADR-0010: Follow-up reports come from a template rule

## Decision

A template may declare one `upsertChildReport` rule: conditions (`and` / `or`, the statistics
grammar) and a type (`REWORK`, `SCRAP`, `HOLD`). The rule interpreter creates the child report,
adds matching serials blank, keeps existing ones, removes those that stop matching and deletes
an empty draft. The older `field == value` form still works. An unknown or empty rule fails.

A parent serial may be `REWORK`; a child serial may not.

## Why

Triggers differ per template. A `REWORK` child serial would mean rework of rework.

## Cost

One rule per template.
