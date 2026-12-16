# ADR-0006: Local-first writes with an outbox

## Decision

Offline changes are written locally with temporary ids, queued, and replayed oldest first.
Ids are remapped after each create. See [offline sync](../architecture/offline-sync.md).

## Why

Inspectors work without a connection, and children must sync after their parents.

## Cost

The most complex code in the app. A new synced record needs its dispatch, remap and dependency handling.
