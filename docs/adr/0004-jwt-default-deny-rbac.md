# ADR-0004: Authentication is denied by default

## Decision

A global guard requires a JWT on every route unless it is marked `@Public`. Roles are declared
with `@Roles`; a method's list replaces the controller's list.

## Why

A forgotten decorator must fail closed.

## Cost

A public route that is not marked answers `401`. Widening a controller does not widen methods with their own list.
