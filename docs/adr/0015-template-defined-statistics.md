# ADR-0015 — Report statistics are defined in the template and computed from the serials

**Status:** Accepted. Supersedes the free-entry part of [ADR-0013](0013-free-entry-report-statistics.md).

## Context

ADR-0013 made statistics free text typed by the inspector. In practice the figures people want on a report ("Box need repair", "Pin need repair", counts per outcome) follow mechanically from the serials, and typing them invites drift between the statistic and the serials behind it. Ticket #8 asked for exact repair counts; the same need recurs for every template. The old mechanism that tried to compute them (the outcome mapping) was rejected because it classified **dispositions** only. The new rules read **any serial field**.

## Decision

A statistic is **defined once in the template** and **computed per report**.

- **Definition.** A header (metadata) field may have type `statistic`. It has a label and a token like any metadata field, but no value is ever entered. `definitionJson.statistics` holds one rule per such field:
  - `aggregate`: `count`, `percent` (of all serials), or `sum` / `avg` / `min` / `max` of a **number** item field (`of`).
  - `conditions` + `combinator` (`and` / `or`): which serials count. A condition is `<item field> <op> <value | another item field>`. Operators are `eq ne gt gte lt lte contains in empty notEmpty`, restricted by field type (select → `eq ne in` with its options; number → comparisons; boolean → `eq ne`; text → `contains`…). `$disposition` reads the serial's disposition when the template designates one. No conditions = every serial.
  - Field-against-field comparison is first-class (`odMin < odMax`).
- **Authoring.** The Describe wizard gets a **Statistics step** (before Review) that appears only when a metadata field has type `statistic`. Optional: a template without statistic fields is unchanged. The statistic's label is the field's label.
- **Validation.** Check `statistics` in `definition-validator`: every statistic field has exactly one rule and vice versa; every referenced field exists on the item scope and is comparable; operators and values fit the field type (select values must be options). It runs on save only, so stored definitions are never re-validated.
- **Computation.** One pure evaluator (`statistic-rules.ts`), duplicated in API and portal (no shared package) and held together by one shared vector file both suites run. The portal computes from local serials, so cards update with every serial edit, online or offline. The matching serials are known to the system and listed on the card (opens the serials modal; also feeds the customer Findings view).
- **Export.** A `statistic` field exports at its token through a `statistic` export entry, evaluated over the snapshot's serials, so a revision export carries the figures frozen with that revision. A match-less count exports `0`; an empty average/min/max exports blank; `percent` exports with `%`.
- **Free-entry statistics.** Reports that already hold ADR-0013 statistics keep showing them **read-only** after the computed ones. The edit UI is gone. `PATCH /inspection-reports/:id` still accepts `statistics` so a change queued offline before the upgrade still syncs; no client sends it any more.

## Consequences

Statistics always agree with the serials, are exported, and need no typing. The cost is a second evaluator copy to keep in step (guarded by the shared vectors) and rules limited to the supported operators. Header values are not usable in conditions: they are the same for every serial in a report, so they could only turn a statistic on or off. Templates saved before this change have no statistics; add a `statistic` field and a rule to a new template version to get them.
