# ADR-0015: Statistics are computed from the serials

## Decision

A `statistic` field plus a rule in the definition: conditions over serial fields and an
aggregate (matching fields, serials, percentage, sum, average, minimum, maximum). One rule type,
`manual`, is typed on the report instead. The evaluator exists in both apps and is held together
by a shared vectors file. Statistics typed on older reports are shown read-only.

## Why

Typed figures drift from the serials behind them.

## Cost

Two copies of the evaluator, and rules limited to the supported operators.
