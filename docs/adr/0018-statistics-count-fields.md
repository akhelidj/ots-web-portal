# ADR-0018 — A statistic can count the fields its conditions are on, not only the serials

**Status:** Accepted. Extends [ADR-0015](0015-template-defined-statistics.md) (a new aggregate; nothing else changes).

## Context

ADR-0015's `count` counts **serials**. One joint can carry several of the thing being measured: a box connection and a pin connection, each with its own condition field. "Total connections rejected" is therefore not "joints with a rejected connection": a joint with both a rejected box and a rejected pin is two rejected connections, and `count` says one.

## Decision

- New aggregate **`countFields`**: the statistic is linked to the **distinct fields its conditions are on**, and the value is the number of those fields that are satisfied, summed over the serials.
  - **OR:** each distinct field counts once per serial if any condition on it holds.
  - **AND:** the serial must satisfy every condition; it then adds all its distinct fields, otherwise nothing.
  - A field named in several conditions counts **once** per serial (distinct fields, not the number of conditions).
  - The matching serials (those with at least one hit) are still reported, so the card keeps listing them.
- **Default.** The wizard's Show list offers it first and new statistics start on it. `count` (matching serials / joints) stays available. Stored rules without `countFields` keep their behaviour; nothing is migrated.
- **Validation.** `countFields` needs at least one condition (no fields, nothing to count) and cannot carry `of`.
- **One evaluator.** Both copies of `statistic-rules.ts` gain the same code and the shared vectors file gains four cases (OR over box/pin, the same rule counted by serials, AND, a repeated field).

## Not in this change

Entering a statistic manually (no conditions) and an explicit "points to serials" switch on a statistic are separate decisions, to be taken next; today every computed statistic lists its matching serials.

## Consequences

"Connections rejected" is expressible. Authors choose between joints and fields explicitly, and the two answers differ only when one serial can satisfy several of the rule's fields.

## Addendum — manual statistics

Some figures no rule can express. A statistic may therefore use the `manual` aggregate: no
conditions, nothing computed. Its value is typed on the report's statistics card by whoever may
edit the report header, and saved under the statistic's key in the report's `headerData` — no new
storage, no change to the sync core. The export reads it from the snapshot header, so a revision
export freezes it with the rest. Validation: a `manual` rule may not carry conditions or `of`.
