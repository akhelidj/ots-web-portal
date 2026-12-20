# Refactor: assessment and plan

The assessment below was measured on `develop` at `8e3ffb3`, before any change. See section 7 for where the work stands.

## 1. Can we refactor and be sure nothing broke?

**Not today.** All tests pass, but they do not watch enough of the code.

| App    | Tests                           | Result   | Statements run | Branches run |
| ------ | ------------------------------- | -------- | -------------- | ------------ |
| API    | 693 (436 unit, 257 integration) | all pass | 76%            | 70%          |
| Portal | 461                             | all pass | 45%            | 39%          |

"Run" only means the line executed, not that a test checks its result.

The weakest places are the ones a refactor would touch most:

| Code                                 | Branches run by tests |
| ------------------------------------ | --------------------- |
| Rework report workflow (API)         | 0%                    |
| Rework report screen                 | 0%                    |
| Loading data for offline use         | 0%                    |
| Sync orchestrator                    | 0%                    |
| Report screen (2,241 lines)          | 10%                   |
| Sync dispatcher (every offline save) | 11%                   |
| Sign in and tokens                   | 36%                   |

Two more limits:

- **The tests are tied to the current structure.** 34 of 35 integration files build services
  by hand, and no test sends a real request to the running app. Moving code breaks them, so
  they would have to be edited during the refactor, which is exactly what you want to avoid.
- **No test suite gives 100% certainty.** What we can reach: tests that only look at the app
  from outside (requests, exported files, screens), written before the refactor, not edited
  during it, and proven to fail when a rule is broken.

### Breaking each rule on purpose

Each rule was broken in turn and the suites run again. "Not caught" means all tests stayed
green with the rule broken.

**14 of 26 broken rules went unnoticed.** ("Caught" means at least one test failed.)

| State machine    | Broken rule                                       | Tests          |
| ---------------- | ------------------------------------------------- | -------------- |
| Pipe approval    | Any pipe can be submitted for approval            | **Not caught** |
| Pipe approval    | Submitted or approved pipes can be edited         | Caught         |
| Pipe approval    | First save no longer marks the pipe inspected     | Caught         |
| Pipe approval    | Returned pipes stay submitted                     | Caught         |
| Approval batch   | A finished batch can be approved again            | **Not caught** |
| Auto approval    | Report approved while another batch waits         | Caught         |
| Hold and resume  | Resume to any status, not the held one            | **Not caught** |
| Reopening        | Reopen needs no reason                            | **Not caught** |
| Reopening        | Reopen leaves pipes approved                      | Caught         |
| Rework report    | Any role can move it anywhere                     | **Not caught** |
| Rework report    | Reopen leaves its pipes approved                  | **Not caught** |
| Rework report    | Pipes edited outside inspection                   | Caught         |
| Rework report    | Empty draft rework report not removed             | Caught         |
| Template version | Last active version can be deprecated             | **Not caught** |
| Template version | Approved version can be rejected                  | **Not caught** |
| Template version | Redefined rejected version not resubmitted        | **Not caught** |
| Login token      | Revoked token still works                         | **Not caught** |
| User access      | Deactivated user keeps the session                | Caught         |
| Repeat guard     | A finished request runs again                     | Caught         |
| Offline queue    | Refused change retries forever                    | Caught         |
| Offline queue    | Conflict treated as a simple retry                | **Not caught** |
| Offline queue    | Changes that depend on a conflict are sent anyway | **Not caught** |
| Record sync      | Refused change not marked as error                | **Not caught** |
| Record sync      | Pull deletes unsynced local data                  | Caught         |
| Temporary ids    | Pull deletes rows not yet on the server           | Caught         |
| Offline status   | Refused status change stays pending               | **Not caught** |

The most serious: a revoked sign-in token could start working, and offline conflicts could be
mishandled, without any test failing.

## 2. What is wrong

### a. Rules have no single home

- The screens keep their own hand-written copy of the report workflow
  (`inspection-report-ui-policy.ts`), separate from the API table. The two can drift apart.
- Rules about what a status allows are repeated as `if` checks in services and screens.
- Pipe approval, batches, template versions and offline sync have no table at all.

### b. Methods too large to read

42 functions have a complexity above 15 (a common ceiling), and 41 are longer than 80 lines.

| Method                                 | Lines | Complexity |
| -------------------------------------- | ----- | ---------- |
| `SyncDispatcher.dispatch`              | 701   | 117        |
| `ExportService.exportInspectionReport` | 410   | 96         |
| Report screen `refreshData`            | 313   | 83         |
| `getInspectionReportUiState`           | 378   | 67         |
| `approveBatch`                         | 247   | 33         |
| `validateDefinition`                   | 236   | 52         |

The template wizard component is 1,580 lines, with a 1,423-line template.

### c. Real defects (behaviour, not style)

| Defect                                                           | Proof          |
| ---------------------------------------------------------------- | -------------- |
| After a sync conflict, a new edit overwrites the other entry     | Tested         |
| `PATCH /inspection-reports/:id` accepts any status               | Tested         |
| `PATCH /child-reports/:id` accepts any status                    | Tested         |
| A report can be approved with pipes not approved                 | Read from code |
| Draft, Closed, Approved skips the inspection                     | Read from code |
| Batch approval does not check the report's status (e.g. On hold) | Read from code |
| Rework transitions do not check the record version               | Read from code |
| Failed offline changes are never retried or shown                | Read from code |

### d. Weak typing at the edges

Five routes accept untyped bodies, so request validation does nothing for them (that is how
the two `PATCH` defects get through). The code forces types with `as unknown as` 46 times.

### What is already good and should stay

Strict TypeScript, default-deny auth, module boundaries enforced by `architecture.spec.ts`,
version checks on most writes, and the template-driven export engine.

## 3. Design: only what the problems need

### Patterns the code already uses

Mostly the ones the frameworks bring: dependency injection, guards and interceptors (a chain
around each request), repositories for the app's local database, and a **Strategy** for file
storage (local disk or S3). There is almost no pattern in the business rules themselves:
they are `if` statements inside long service and component methods.

### Patterns to add

| Problem                              | Pattern                               | What it means here                                                                                                                   |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Scattered status rules               | **State machine** (table form)        | Every allowed move is readable in one place. The classic State pattern, one class per status, would be more code for the same result |
| Rules mixed with database code       | **Functional core, imperative shell** | A pure `decide(state, event, actor)`; the service only loads and saves                                                               |
| 701-line `dispatch`                  | **Command** handlers                  | One handler per offline operation, in a typed map; a missing one does not compile                                                    |
| 410-line export method               | **Pipeline**                          | Plan (who sees what, pure), load, render                                                                                             |
| 236-line validator                   | **Rule list**                         | One rule, one function, one test                                                                                                     |
| Giant screens                        | **Facade** (a signal store)           | The screen asks one object; logic leaves the component                                                                               |
| Flags that can contradict each other | **Discriminated unions**              | Impossible combinations stop compiling                                                                                               |

What I advise **against**: a repository layer over Prisma, ports and adapters everywhere,
domain objects with mappers, event sourcing, CQRS, NgRx, and a state machine library. A
library such as XState pays off with nested or parallel states and long-running actors; these
machines are flat, so a typed table is smaller and easier to read.

The shape of one machine:

```ts
// pipe-approval.machine.ts: the only place that knows the rules
export const PIPE_APPROVAL = {
  NOT_INSPECTED: { SAVE: 'INSPECTED_DRAFT' },
  INSPECTED_DRAFT: {
    SAVE: 'INSPECTED_DRAFT',
    SUBMIT: 'SUBMITTED_FOR_APPROVAL',
  },
  SUBMITTED_FOR_APPROVAL: { APPROVE: 'APPROVED', RETURN: 'INSPECTED_DRAFT' },
  APPROVED: { REOPEN: 'INSPECTED_DRAFT' },
} as const satisfies Record<PipeStatus, Partial<Record<PipeEvent, PipeStatus>>>;
```

## 4. How we work: state-model first

What you describe exists: **model-based testing**, where the model of states and moves is
written first and the tests are derived from it.

For each machine:

1. Write the table: states, events, who may do them, conditions, effects. **You approve it.**
2. Generate tests from it for every state, event and role, including the refused ones.
3. Implement the pure `decide` function until they pass.
4. Make the service load, call `decide`, and save.
5. Add an architecture test: only that machine's module may change that status. This stops
   new implicit machines from appearing.

## 5. Plan

Each step is its own pull request and can be released alone.

| Phase               | Work                                                                                                                                                                            | Done when                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| 0. Safety net       | Tests from outside: every API route by role and status, golden export files, offline sync scenarios, browser tests of the main flows. Mutation testing (Stryker) on rule files. | Every rule broken on purpose turns a test red |
| 1. Defects          | Fix section 2c, one change at a time, each with its test                                                                                                                        | You have ruled on each one                    |
| 2. API machines     | Report, rework, pipe approval, batch, template version                                                                                                                          | Status writes only happen in machine modules  |
| 3. API long methods | Export, batch approval, validator                                                                                                                                               | No function above the limits                  |
| 4. Offline          | Dispatcher handlers, outbox and sync machines                                                                                                                                   | Same                                          |
| 5. Screens          | One rules source, stores, smaller components                                                                                                                                    | Same                                          |
| 6. Guardrails       | Complexity and size limits in lint and CI, docs                                                                                                                                 | CI refuses regressions                        |

Rules during phases 2 to 5:

- A refactor changes structure, never behaviour. Defects are fixed in phase 1 or separately.
- Phase 0 tests are **frozen**: CI fails a refactor pull request that edits them.
- Old tests that only break because code moved may be replaced, but only when the frozen
  tests already cover the same rule.

## 6. Decisions for you

1. **Order:** safety net first (recommended), even though it delivers nothing visible.
2. **Defects:** which items in 2c are bugs, and which are intended?
3. **Shared code:** may the API and the app share one small library for the tables? Today the
   project forbids shared libraries, so types and rules are duplicated by hand.

## 7. Where the work stands

| Phase               | Status | Notes                                                                                                                             |
| ------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 0. Safety net       | Done   | 332 API end-to-end tests, 16 browser tests, golden export files                                                                   |
| 1. Defects          | Done   | Section 2c: all fixed except one that needs a ruling, see below                                                                   |
| 2. API machines     | Done   | `api/src/app/common/machines/`, see [state machines](../architecture/state-machines.md)                                           |
| 3. API long methods | Done   | Batch approval and return, export, definition validation                                                                          |
| 4. Offline          | Done   | Dispatcher is a handler table, outbox outcome is a machine; a spec pins every dispatched request                                  |
| 5. Screens          | Partly | Report and rework screen rules are tables; report screen refresh is split. Left: rework screen refresh, `pullAllAndCache`, wizard |
| 6. Guardrails       | Done   | Complexity and size warnings in lint; CI runs the API end-to-end tests and refuses edits to `e2e/` from a `refactor/` branch      |

Section 2c, after phase 1: fixed are the overwrite after a conflict, both `PATCH` status
holes, approval with pipes not approved, batch approval on a report in the wrong status, the
rework version check and failed offline changes. Not changed: "Draft, Closed, Approved skips
the inspection", which still needs a ruling on whether it is intended.

Still open:

- The long functions the lint now warns about (run `npx nx run-many -t lint`): that list is
  the remaining backlog, mostly the wizard, `pullAllAndCache`, `generateExcelFiles`,
  `submitForApproval` and the rework workflow `transition`.
- The browser tests are not run in CI yet (they need a built portal and a browser).
- Rework report pipe saves have no version check.
- The Sync conflicts page does not refresh while open.

## Sources/

- [Tidy First? (Kent Beck)](https://henrikwarne.com/2024/01/10/tidy-first/): separate structure changes from behaviour changes
- [Characterization tests](https://en.wikipedia.org/wiki/Characterization_test): pin current behaviour before changing structure
- [Make each characterization test fail once](https://dev.to/hackrs_6393/make-each-characterization-test-fail-once-before-you-refactor-47ka)
- [Model-based testing with XState](https://stately.ai/docs/xstate/v5/graph)
- [Making illegal states unrepresentable](https://khalilstemmler.com/articles/typescript-domain-driven-design/make-illegal-states-unrepresentable/)
- [Functional core, imperative shell](https://codesnatch.io/community/articles/functional-core-imperative-shell-explained)
- [Angular style guide](https://angular.dev/style-guide)
