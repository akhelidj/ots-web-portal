# ADR-0011: Supervisors upload, Admins approve

## Decision

Admin and Supervisor upload and define templates. A Supervisor's version is
`PENDING_APPROVAL` and leaves the live version in service until an Admin approves it. An
Admin's version is approved at once. Rejection needs a reason and is final. Every path that
creates a report checks the approval on the server.

## Why

Supervisors know what a report must contain, but an unreviewed template must not reach reports.

## Cost

"Usable" depends on status, definition and approval together. Nobody is notified of pending versions.
