# ADR-0017 — The follow-up report trigger is a condition list, authored in its own wizard step

**Status:** Accepted. Extends [ADR-0010](0010-rework-rules-consumer.md) (the trigger's _shape_ only; the reconciliation mechanics are unchanged).

## Context

A template can raise a follow-up child report (rework, scrap or hold) for the serials that match a rule. Until now the rule was a single test, `field == value` with strict equality, authored as two inputs at the bottom of Review & Save. Real triggers are rarely one test: "EMI failed **or** the wall is under 8", "OD min is greater than OD max", "disposition is not PASS". Statistics ([ADR-0015](0015-template-defined-statistics.md)) already solved exactly this problem with a condition grammar, and authors were being asked to learn two different ways of saying "which serials".

## Decision

- **One grammar.** The trigger is `when: { combinator: 'and' | 'or', conditions: [...] }`, the **same conditions as a statistic**: `<serial field> <test> <value | another serial field>`, tests `eq ne gt gte lt lte contains in empty notEmpty` restricted by field type, `$disposition` readable when the template designates one. The interpreter judges a serial with the statistics evaluator (`serialMatches`), so a statistic and a follow-up rule can never disagree about what "matches" means.
- **Backward compatible.** The original `when: { field, op: 'eq', value }` is still accepted and still compared with strict `===`, byte for byte. Every stored definition behaves exactly as before; the wizard shows an old rule as one "is" condition. The builder emits the new shape only when conditions are authored.
- **Never match everything.** An empty condition list is refused (parse time and write time): it would raise a follow-up for every serial.
- **Same validation.** The write-time check `rework-rules` still runs the real interpreter selector, and now also runs the **same condition validator** the statistics check uses (`validateConditions`): fields must exist on the serial, tests must fit the field type, select values must be options.
- **Authoring.** The Define wizard gets a **Follow-up** step (always shown, after Statistics when there is one, before Review). It opens with "Raise a follow-up report automatically?" (off by default). Turning it on shows the **same condition editor as the Statistics step** (one shared template), then the kind of report and the report-number suffix. The rule's old Review-step inputs are gone.
- **Portal.** `serialReworkLabel` understands both shapes through the portal copy of the statistics evaluator.
- **Unchanged.** One rule per template (two or more still fail loud), one child per type per report, and the sync mechanics (draft delete vs. non-draft empty, blank create vs. preserve, version bump) from ADR-0010. The child-side REWORK rejection guard (ADR-0007) is untouched.

## Consequences

Authors learn one way to describe "which serials", and richer triggers need no new engine. The cost is that the new trigger compares text-normalised values (trimmed, booleans as `true`/`false`) like statistics do, while a legacy rule keeps strict equality; the two only differ on values such as `" FAIL "` or numbers stored as strings. Multiple rules per template remain deferred.
