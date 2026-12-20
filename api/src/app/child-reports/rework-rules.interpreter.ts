/**
 * Follow-up report rules (docs/adr/0010-follow-up-reports.md): reads `definition.rules` and
 * creates, updates or deletes the child report for the matching parent serials.
 *
 * The action `upsertChildReport` owns the mechanics; a rule declares only `when`, `childType`,
 * `membership` and `reportNumberSuffix`. `then.forbidChildDisposition` is not read: the child
 * side always rejects REWORK, in child-reports.service.ts.
 *
 * Anything unknown or malformed throws. Zero rules is a no-op; two or more throw.
 */
import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CHILD_INITIAL } from '../common/machines/report.machine';
import { ChildReportStatus, ChildReportType, Prisma } from '@prisma/client';
import { InspectionData } from '../common/inspection-data.types';
import {
  CONDITION_OPS,
  StatisticCondition,
  serialMatches,
} from '../statistics/statistic-rules';

// Allow-lists — the only tokens this interpreter understands. Anything outside them is an
// authoring error and fails loud (consistent with the export computed-resolver allow-list).
const KNOWN_ACTIONS = new Set(['upsertChildReport']);
const KNOWN_OPS = new Set(['eq']);
const KNOWN_MEMBERSHIP = new Set(['allItemsMatching']);

/**
 * The trigger of a rule. Two shapes are accepted:
 *  - `eq` — the original `{ field, op: 'eq', value }`, compared with strict `===` (kept
 *    byte-for-byte so every stored definition behaves exactly as before);
 *  - `conditions` — `{ combinator, conditions[] }`, the SAME condition language the template's
 *    statistics use (ADR-0015, ADR-0010), evaluated by the shared `serialMatches`.
 */
export type ParsedWhen =
  | { kind: 'eq'; field: string; op: 'eq'; value: unknown }
  | {
      kind: 'conditions';
      combinator: 'and' | 'or';
      conditions: StatisticCondition[];
    };

/** A single, validated `upsertChildReport` rule. */
export interface ParsedUpsertRule {
  when: ParsedWhen;
  childType: ChildReportType;
  membership: 'allItemsMatching';
  /** '' when the rule omits it — an omitted suffix yields NO suffix, not a throw. */
  reportNumberSuffix: string;
}

/** Reads a dotted path such as `body.emiResult`; a missing level is `undefined`, so a non-match. */
function resolvePath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const segment of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[segment];
  }
  return cur;
}

/**
 * Validate one raw rule object into a ParsedUpsertRule, or throw. Every rule must carry a
 * KNOWN action (so a rule with any other action fails loud rather than being silently
 * skipped); since `upsertChildReport` is the only known action today, every rule that passes
 * validation is an upsertChildReport rule.
 */
function parseUpsertRule(raw: unknown): ParsedUpsertRule {
  if (raw == null || typeof raw !== 'object') {
    throw new BadRequestException(
      'rework rules: malformed rule (not an object)',
    );
  }
  const rule = raw as Record<string, unknown>;

  const then = rule.then;
  if (then == null || typeof then !== 'object') {
    throw new BadRequestException(
      'rework rules: malformed rule (missing "then")',
    );
  }
  const thenObj = then as Record<string, unknown>;

  const action = thenObj.action;
  if (typeof action !== 'string' || !KNOWN_ACTIONS.has(action)) {
    throw new BadRequestException(
      `rework rules: unknown action "${String(action)}"`,
    );
  }

  const when = rule.when;
  if (when == null || typeof when !== 'object') {
    throw new BadRequestException(
      'rework rules: malformed rule (missing "when")',
    );
  }
  const whenObj = when as Record<string, unknown>;

  // Condition-list trigger (ADR-0010). Structural checks only here; which fields/values are
  // valid for the template is the write-time validator's job.
  if (whenObj.conditions !== undefined) {
    if (whenObj.combinator !== 'and' && whenObj.combinator !== 'or') {
      throw new BadRequestException(
        'rework rules: when.combinator must be "and" or "or"',
      );
    }
    const list = whenObj.conditions;
    if (!Array.isArray(list) || list.length === 0) {
      // No conditions would match EVERY serial and raise a follow-up for all of them.
      throw new BadRequestException(
        'rework rules: when.conditions must be a non-empty list',
      );
    }
    for (const c of list) {
      const cond = c as Record<string, unknown> | null;
      if (
        cond == null ||
        typeof cond.field !== 'string' ||
        cond.field.length === 0
      ) {
        throw new BadRequestException(
          'rework rules: unknown/unresolvable condition field',
        );
      }
      if (
        typeof cond.op !== 'string' ||
        !(CONDITION_OPS as readonly string[]).includes(cond.op)
      ) {
        throw new BadRequestException(
          `rework rules: unknown op "${String(cond.op)}"`,
        );
      }
    }
    return buildRule(
      {
        kind: 'conditions',
        combinator: whenObj.combinator,
        conditions: list as StatisticCondition[],
      },
      thenObj,
    );
  }

  if (typeof whenObj.field !== 'string' || whenObj.field.length === 0) {
    throw new BadRequestException(
      'rework rules: unknown/unresolvable when.field',
    );
  }
  if (typeof whenObj.op !== 'string' || !KNOWN_OPS.has(whenObj.op)) {
    throw new BadRequestException(
      `rework rules: unknown op "${String(whenObj.op)}"`,
    );
  }
  // A rule must state a value to compare against; a missing value would make absent-field
  // serials match under `undefined === undefined`, which is never intended.
  if (whenObj.value === undefined) {
    throw new BadRequestException(
      'rework rules: malformed rule (missing when.value)',
    );
  }

  return buildRule(
    { kind: 'eq', field: whenObj.field, op: 'eq', value: whenObj.value },
    thenObj,
  );
}

/** The `then` half of a rule — shared by both trigger shapes. */
function buildRule(
  when: ParsedWhen,
  thenObj: Record<string, unknown>,
): ParsedUpsertRule {
  const childTypeRaw = thenObj.childType;
  if (
    typeof childTypeRaw !== 'string' ||
    !Object.values(ChildReportType).includes(childTypeRaw as ChildReportType)
  ) {
    throw new BadRequestException(
      `rework rules: unknown childType "${String(childTypeRaw)}"`,
    );
  }

  const membership = thenObj.membership;
  if (typeof membership !== 'string' || !KNOWN_MEMBERSHIP.has(membership)) {
    throw new BadRequestException(
      `rework rules: unknown membership "${String(membership)}"`,
    );
  }

  const suffixRaw = thenObj.reportNumberSuffix;
  if (suffixRaw !== undefined && typeof suffixRaw !== 'string') {
    throw new BadRequestException(
      'rework rules: reportNumberSuffix must be a string when present',
    );
  }

  return {
    when,
    childType: childTypeRaw as ChildReportType,
    membership: 'allItemsMatching',
    reportNumberSuffix: suffixRaw ?? '',
  };
}

/**
 * Select the single `upsertChildReport` rule from `definition.rules`, or return null when
 * there is none. Throws on 2+ (design open question 1). Every rule is validated, so an
 * unknown-action rule fails loud even if another valid rule is present.
 */
export function selectUpsertRule(rules: unknown): ParsedUpsertRule | null {
  if (!Array.isArray(rules)) {
    throw new BadRequestException(
      'rework rules: definition.rules must be an array',
    );
  }
  const upserts = rules.map(parseUpsertRule);
  if (upserts.length === 0) return null;
  if (upserts.length > 1) {
    throw new BadRequestException(
      `rework rules: ${upserts.length} upsertChildReport rules found; multi-rule not supported`,
    );
  }
  return upserts[0] ?? null; // length === 1 here; `?? null` satisfies noUncheckedIndexedAccess
}

@Injectable()
export class ReworkRulesInterpreter {
  constructor(private prisma: PrismaService) {}

  /**
   * Executes the sole `upsertChildReport` rule against the report's serials. Returns the child
   * report, or null when there is nothing to do or an empty draft was deleted.
   */
  async syncFromRules(
    tenantId: string,
    inspectionReportId: string,
    rules: unknown,
  ) {
    const rule = selectUpsertRule(rules);
    // Zero upsertChildReport rules → this tool type has no rework children: valid no-op.
    if (!rule) return null;

    const report = await this.prisma.inspectionReport.findFirst({
      where: { id: inspectionReportId, tenantId },
      include: {
        serialNumbers: true,
        childReports: { where: { type: rule.childType } },
      },
    });

    if (!report) {
      throw new NotFoundException('Inspection Report not found');
    }

    // Match set: serials whose when.field path `eq`-compares to when.value. Strict === means
    // a falsy-but-present value that is not the target (e.g. PASS, 0, false) does NOT match.
    const when = rule.when;
    const matchSerials = report.serialNumbers.filter((sn) => {
      if (when.kind === 'conditions') {
        return serialMatches(when, {
          serial: sn.serial,
          disposition: sn.disposition,
          inspectionData: sn.inspectionData,
        });
      }
      const actual = resolvePath(sn.inspectionData, when.field);
      return actual === when.value; // op: 'eq'
    });

    const existingChild = report.childReports[0];

    if (matchSerials.length === 0) {
      if (existingChild) {
        if (existingChild.status === ChildReportStatus.DRAFT) {
          await this.prisma.$transaction([
            this.prisma.childReportSerialNumber.deleteMany({
              where: { childReportId: existingChild.id },
            }),
            this.prisma.childReport.delete({ where: { id: existingChild.id } }),
          ]);
          return null;
        } else {
          const [, updated] = await this.prisma.$transaction([
            this.prisma.childReportSerialNumber.deleteMany({
              where: { childReportId: existingChild.id },
            }),
            this.prisma.childReport.update({
              where: { id: existingChild.id },
              data: { version: { increment: 1 } },
              include: {
                serialNumbers: { include: { serialNumber: true } },
              },
            }),
          ]);
          return this.mapChildReportResponse(updated);
        }
      }
      return null;
    }

    let crId: string;
    if (existingChild) {
      crId = existingChild.id;
    } else {
      let generatedChildReportNumber: string | undefined = undefined;
      // Suffix synthesized only when the parent HAS a reportNumber. An omitted
      // reportNumberSuffix yields the bare parent number (no suffix), not a throw.
      if (report.reportNumber) {
        generatedChildReportNumber = `${report.reportNumber}${rule.reportNumberSuffix}`;
      }
      const newCr = await this.prisma.childReport.create({
        data: {
          tenantId,
          inspectionReportId,
          reportNumber: generatedChildReportNumber,
          type: rule.childType,
          status: CHILD_INITIAL,
          version: 1,
        },
      });
      crId = newCr.id;
    }

    await this.prisma.$transaction(async (tx) => {
      const existingRows = await tx.childReportSerialNumber.findMany({
        where: { childReportId: crId },
      });
      const existingMap = new Map(
        existingRows.map((r) => [r.serialNumberId, r]),
      );

      const matchSnIds = new Set(matchSerials.map((sn) => sn.id));

      // Delete rows whose serial left the match set.
      const toDelete = existingRows.filter(
        (r) => !matchSnIds.has(r.serialNumberId),
      );
      if (toDelete.length > 0) {
        await tx.childReportSerialNumber.deleteMany({
          where: { id: { in: toDelete.map((r) => r.id) } },
        });
      }

      // Create newly-matching rows BLANK (inspectionData/disposition intentionally omitted);
      // already-existing matching rows are left untouched (data preserved).
      const toCreate = matchSerials.filter((sn) => !existingMap.has(sn.id));
      if (toCreate.length > 0) {
        await tx.childReportSerialNumber.createMany({
          data: toCreate.map((sn) => ({
            childReportId: crId,
            serialNumberId: sn.id,
          })),
        });
      }

      // An existing child gets a version bump on every re-sync, even if membership did not change.
      if (existingChild) {
        await tx.childReport.update({
          where: { id: crId },
          data: { version: { increment: 1 } },
        });
      }
    });

    const result = await this.prisma.childReport.findUnique({
      where: { id: crId },
      include: {
        serialNumbers: { include: { serialNumber: true } },
      },
    });
    return this.mapChildReportResponse(result);
  }

  /** Same response shape as ChildReportsService.mapChildReportResponse. */
  private mapChildReportResponse(
    cr: Prisma.ChildReportGetPayload<{
      include: {
        serialNumbers: { include: { serialNumber: true } };
      };
    }> | null,
  ) {
    if (!cr) return cr;
    return {
      ...cr,
      serialNumbers: cr.serialNumbers
        ? cr.serialNumbers.map((sn) => ({
            id: sn.serialNumberId,
            serial: sn.serialNumber?.serial || '',
            inspectionData: sn.inspectionData as InspectionData | null,
            disposition: sn.disposition,
            approvalStatus: sn.approvalStatus,
          }))
        : [],
    };
  }
}
