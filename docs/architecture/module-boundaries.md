# Module Boundaries

How the code is layered, and the guard that keeps it that way. Both apps have an
`architecture.spec.ts` (`api/src/app/`, `portal/src/app/`) that statically scans the imports
and fails CI when a dependency points the wrong way. It runs with the normal unit tests.

## Rules enforced

Both apps:

- **No import cycles between files**, and **no dependency cycles between modules**.

Portal (`portal/src/app/`) — layers point one way, `core ← shared ← features`:

| Layer      | May import                                   | Holds                                                               |
| ---------- | -------------------------------------------- | ------------------------------------------------------------------- |
| `core`     | `core` only                                  | offline sync, auth, theme, form/definition schemas, pure logic      |
| `shared`   | `core`, `shared`                             | shell, dialogs, toasts, reusable UI                                 |
| `features` | `core`, `shared`, and the allow-listed edges | one folder per area (inspections, templates, equipment, metrics, …) |

Allowed feature → feature edges (a deliberate list in the guard; add one only with a reason):

- `inspections → equipment, metrics, templates` — the report screens embed equipment
  picking, metrics cards and the template form schema.
- `workspaces → inspections` — the workspace landing opens reports.

API (`api/src/app/`):

- Foundation modules (`common`, `prisma`, `statistics`, `storage`, `config`) never import a
  business module. `common` may use `prisma`; the others import nothing.
- Business modules (auth, inspection-reports, workflow, revision, export, template, …) may
  use the foundation and each other, never in a cycle.

## Where shared pieces live

Pieces needed by several modules sit in the lowest layer that serves them, not in the first
module that wrote them: `core/schemas` (form/definition schemas), `core/statistics`
(the portal copy of the statistic evaluator), `core/utils/same-content`, and on the API
`common/approval-gate` and `common/authenticated-request`.

## Changing a rule

Edit the guard spec in the same change and say why in the PR. A new cycle is never an
acceptable fix; extract the shared piece downward instead.
