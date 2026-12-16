# Reports

## Creation

`POST /inspection-reports` takes a customer, a PO number and a `templateKey`. The server picks
the newest version of that key that is `ACTIVE`, defined and `APPROVED`, and copies
`templateKey`, `templateVersion` and `templateHash` onto the report. They never change.
`InspectionReportWorkflowService.create` is a second create method that no route calls.

## Lifecycle

`DRAFT → RECEIVED → READY_FOR_CLEANING → READY_FOR_INSPECTION → IN_INSPECTION →
PENDING_APPROVAL → APPROVED → CLOSED`, plus `ON_HOLD`. The allowed moves per role are in
`api/src/app/workflow/workflow.policy.ts`. Admin and Supervisor have the same report rights.

## Serials and approval

Inspection results are JSON (`SerialNumber.inspectionData`) shaped by the template definition.
Report-level values are in `InspectionReport.headerData`. Serials are submitted and approved in
batches; when every serial and batch is approved the report becomes `APPROVED`.

Submission and approval require at least one serial, every `required` field, and a disposition
when the template asks for one (`common/approval-gate.ts`, mirrored in the portal).

## Follow-up reports

The template's rule creates and maintains a child report for matching serials
([ADR-0010](../adr/0010-follow-up-reports.md)). A child has its own lifecycle
(`DRAFT → IN_INSPECTION → PENDING_APPROVAL → APPROVED → CLOSED`).

## Revisions

A snapshot (`InspectionReportRevision.snapshotJson`) is written on first approval, by either
path, and on every reopen ([ADR-0001](../adr/0001-revision-snapshot-engine.md)). Child reports
have their own revisions. `RevisionService.createMutationRevision` exists but nothing calls it.

## Signatures

Inspector and approver account signatures are frozen onto the report; customers sign per report
and per revision ([ADR-0012](../adr/0012-signatures.md)).
