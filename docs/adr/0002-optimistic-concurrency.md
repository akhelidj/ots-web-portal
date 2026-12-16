# ADR-0002: Optimistic concurrency

## Decision

Every mutable record has a `version`. The server compares it with the client's, re-checks it
in the transaction, and increments it. A stale write is a `409`.

## Why

Devices edit offline, so locking is impossible, and last write wins would lose data.

## Cost

No automatic merge. The user resolves a conflict. New mutable records must follow the pattern.
