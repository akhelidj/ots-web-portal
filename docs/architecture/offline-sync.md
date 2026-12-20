# Offline and sync

Code: `portal/src/app/core/offline/`. This is the riskiest part of the app: add a test before
changing it.

## Write path

Each change goes to the API when it is reachable. Otherwise it is written to IndexedDB (one
database per tenant) with a temporary id (`local-ir-…`) and queued in the outbox.

A pipe that has an unsent, refused or conflicted change is always queued, never sent directly:
its version on the device is not the server's. A change queued behind a conflict is held at
once, until the conflict is resolved.

## Drain

`SyncOrchestratorService` runs when the app is online with pending items: drain the outbox,
then reload from the server.

- Oldest first. Each item is re-read before it is sent, because an earlier one may have changed
  its ids.
- After a create, the temporary id is replaced by the server id in local rows and in queued
  items. Serials are matched by `clientRef`.
- Every item sends its `Idempotency-Key`, so a retry cannot create a duplicate.

| Answer      | Outbox item                                                  |
| ----------- | ------------------------------------------------------------ |
| Success     | `SYNCED`                                                     |
| `409`       | `CONFLICT`, and so are queued changes that depend on it      |
| Other `4xx` | `FAILED`, shown on the Sync conflicts screen like a conflict |
| `5xx`, lost | stays `PENDING` and is retried                               |

## Conflicts

Reloading never overwrites a row that is pending or in conflict. The user resolves conflicts on
the **Sync conflicts** screen (`core/offline/conflicts/`): field by field for plain updates,
otherwise try again or discard. A change the server refused (`FAILED`) is listed there too, and
later changes to that record wait behind it.

## Outside the outbox

Signatures, attachments, pictures, export, templates and equipment management are online only.
