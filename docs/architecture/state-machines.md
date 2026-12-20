# State machines (API)

Every status in the API moves through a table, written once in `api/src/app/common/machines/`.
A service loads the record, asks the machine for the next state, and saves it. No other code
decides what a status may become.

| Machine                  | File                          | States                                                               |
| ------------------------ | ----------------------------- | -------------------------------------------------------------------- |
| Report and rework report | `report.machine.ts`           | Report and rework report steps, by role; what a batch may do to them |
| Pipe approval            | `pipe-approval.machine.ts`    | Not inspected, inspected draft, submitted for approval, approved     |
| Approval batch           | `batch.machine.ts`            | Submitted, approved, returned                                        |
| Template version         | `template-version.machine.ts` | Gate: pending, approved, rejected. Use: active, deprecated           |

## Shape

A machine is a typed table: `state -> event -> next state`. A missing entry is a refused move.

```ts
export const PIPE_APPROVAL = {
  NOT_INSPECTED: { SAVE: 'INSPECTED_DRAFT' },
  INSPECTED_DRAFT: {
    SAVE: 'INSPECTED_DRAFT',
    SUBMIT: 'SUBMITTED_FOR_APPROVAL',
  },
  SUBMITTED_FOR_APPROVAL: { APPROVE: 'APPROVED', RETURN: 'INSPECTED_DRAFT' },
  APPROVED: { REOPEN: 'INSPECTED_DRAFT' },
};
```

Each machine has a spec that checks every state against every event, so a changed table fails
a test.

## Guard

`machine-names.architecture.spec.ts` fails when code outside the machines names a pipe or batch
state, or writes a template, report or rework report status. A new rule has to go through a
machine, so no implicit machine can appear.

## Rules the machines enforce

- A pipe is locked once submitted or approved. A reopen makes approved pipes editable again.
- A report is approved only with at least one pipe, and only when every pipe is approved.
- A batch is reviewed only while the report is In Inspection or Pending Approval.
- The status of a report or rework report never changes through an ordinary edit, only through
  its transitions, which check the record version.
