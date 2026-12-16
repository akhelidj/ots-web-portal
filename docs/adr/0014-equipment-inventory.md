# ADR-0014: Reports copy equipment, they do not reference it

## Decision

Tools live in a per-tenant inventory with flat categories, managed by Admin and Supervisor.
Picking a tool copies its name and number into the report. The API refuses a batch number that
is neither in the inventory nor already on the report.

## Why

Editing or deleting a tool must never change an existing report.

## Cost

Corrections are not applied to old reports. No quantities or calibration dates.
