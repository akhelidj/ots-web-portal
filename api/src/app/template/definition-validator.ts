import {
  engineGlobalTokens,
  engineFlatTokens,
  engineRowTokens,
  engineRowTokenKeys,
  COMPUTED_NAMES,
  ExportDefinition,
} from '../export/export-engine';
import { engineGate, GateDefinition } from '../common/approval-gate';
import { AUTHORABLE_SIGNERS } from '../signatures/signature-slots';
import {
  validateConditions,
  validateStatistics,
} from './definition-statistics.validator';
import { selectUpsertRule } from '../child-reports/rework-rules.interpreter';
import { Snapshot } from '../common/inspection-data.types';
import { InspectionReportStatus } from '@prisma/client';
import {
  CandidateDefinition,
  ITEM_ROLES,
  ROLE_TO_COMPUTED,
} from './definition-authoring.types';

/** The known system roles a field may carry. Header roles bind to a computed token
 *  (ROLE_TO_COMPUTED); the item role `serialNumber` marks the serial's own token. */
const VALID_ROLES = new Set([...Object.keys(ROLE_TO_COMPUTED), ...ITEM_ROLES]);

/**
 * Write-time validation: the whole definition is refused on the first failed check. Besides the
 * structural checks, the candidate is dry-run through the same readers export and approval use.
 * Pure; runs only on save, never on read or export.
 */

export type ValidationOutcome =
  { ok: true } | { ok: false; check: string; reason: string };

/**
 * Portal-renderable field types (must match the form's input branches).
 * `object-list` is the generic array type: a repeated
 * `{ name, number? }` group the header/serial forms render with a structured
 * array editor and the export transforms consume as an array. Any template's
 * array field uses it — there is no field-name special-casing.
 */
const RENDERABLE_TYPES = new Set([
  'text',
  'number',
  'boolean',
  'select',
  'date',
  'object-list',
  // Not a form input — the forms skip it; it marks a signature picture's cell (see 4e).
  'signature',
  // Not a form input either — computed from the serials by a rule (ADR-0015).
  'statistic',
  // A picture the user attaches; the export puts it in the token's cell.
  'image',
]);

/**
 * A minimal, fully-populated snapshot for the dry-run. Values are irrelevant (the
 * dry-run asserts the readers don't THROW, not what they return); every required
 * `Snapshot` field is present so the engine's computed helpers run without error.
 */
const DRY_RUN_SNAPSHOT: Snapshot = {
  header: {
    id: 'dry-run',
    poNumber: 'PO',
    reportNumber: 'RPT',
    status: InspectionReportStatus.DRAFT,
    customerId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    grade: null,
    range: null,
    weight: null,
    nomWT: null,
    nomOD: null,
    nomID: null,
    connection: null,
    inspectionAddress: null,
    standardUsed: null,
    inspectorComment: null,
    equipmentUsed: null,
    inspectionMethod: null,
  },
  template: { key: 'dry-run', version: 1, hash: 'dry-run', versionId: null },
  serialNumbers: [],
  childReports: [],
  transitionLogs: [],
  users: [],
};

const DRY_RUN_SERIAL = {
  id: 'dry-run-serial',
  serial: 'DRYRUN-001',
  inspectionData: {} as Snapshot['serialNumbers'][number]['inspectionData'],
  disposition: null,
  updatedAt: new Date(0),
};

/**
 * Collect every token literal the candidate references (export entries). The serial's
 * own token is among `export.regions` (its `rowSerial` entry), so it is covered here —
 * there is no separate region "marker" to collect any more.
 */
export function referencedTokens(def: CandidateDefinition): string[] {
  const tokens: string[] = [];
  for (const e of def.export.global) tokens.push(e.token);
  for (const entries of Object.values(def.export.regions)) {
    for (const e of entries) tokens.push(e.token);
  }
  return tokens;
}

export function validateDefinition(
  candidate: CandidateDefinition,
  extractedTokens: ReadonlySet<string>,
): ValidationOutcome {
  // 6 — zero or one repeating region. Flat templates carry `regions: []` (engine flat
  // path); region templates carry exactly one (engine reads regions[0]). Two or more is
  // still unsupported — the engine only ever consults the first.
  if (!Array.isArray(candidate.regions) || candidate.regions.length > 1) {
    return {
      ok: false,
      check: 'single-region',
      reason: `At most one repeating region is supported; got ${
        candidate.regions?.length ?? 0
      }.`,
    };
  }

  // singleSerial (one export file per serial) replaces chunking, so the two are exclusive.
  const region0 = candidate.regions[0];
  if (region0?.singleSerial && region0.chunkSize != null) {
    return {
      ok: false,
      check: 'single-serial-chunk',
      reason: 'A one-file-per-serial region cannot also set a chunk size.',
    };
  }

  for (const f of candidate.fields) {
    // 2 — type in the portal-renderable set (rejects list types and anything the form can't render).
    if (!RENDERABLE_TYPES.has(f.type)) {
      return {
        ok: false,
        check: 'types-renderable',
        reason: `Field "${f.key}" has unsupported type "${f.type}". Allowed: text, number, boolean, select, date, object-list, signature, statistic, image.`,
      };
    }
    // 3 — required is a boolean.
    if (typeof f.required !== 'boolean') {
      return {
        ok: false,
        check: 'required-boolean',
        reason: `Field "${f.key}" has a non-boolean "required".`,
      };
    }
    // 4 — a select carries non-empty options.
    if (
      f.type === 'select' &&
      (!Array.isArray(f.options) || f.options.length === 0)
    ) {
      return {
        ok: false,
        check: 'select-options',
        reason: `Select field "${f.key}" must declare non-empty options.`,
      };
    }
  }

  // 4b — field roles: a known role, on the scope that role requires, and each role at most
  // once. Roles are OPTIONAL — a definition with none skips this entirely. The header roles
  // derive their value from a computed token; the item role `serialNumber` marks the
  // serial's own token (the builder wired each), never user-entered.
  const seenRoles = new Set<string>();
  for (const f of candidate.fields) {
    const role: string | undefined = f.role;
    if (role === undefined) continue;
    if (!VALID_ROLES.has(role)) {
      return {
        ok: false,
        check: 'role-known',
        reason: `Field "${f.key}" has unknown role "${role}". Allowed: ${[...VALID_ROLES].join(', ')}.`,
      };
    }
    // Scope rule splits by role: `serialNumber` is item-scope only; the header roles are
    // header-scope only.
    if (ITEM_ROLES.has(role) && f.scope !== 'item') {
      return {
        ok: false,
        check: 'role-item-scope',
        reason: `Field "${f.key}" carries role "${role}" on a header-scope field; that role is item-scope only.`,
      };
    }
    if (!ITEM_ROLES.has(role) && f.scope !== 'header') {
      return {
        ok: false,
        check: 'role-header-scope',
        reason: `Field "${f.key}" carries role "${role}" on an item-scope field; that role is header-scope only.`,
      };
    }
    if (seenRoles.has(role)) {
      return {
        ok: false,
        check: 'role-unique',
        reason: `Role "${role}" is used by more than one field; each role may appear at most once.`,
      };
    }
    seenRoles.add(role);
  }

  // 4c — every role must be mapped by exactly one field. Checked on save only.
  const missingRoles = [...VALID_ROLES].filter((r) => !seenRoles.has(r));
  if (missingRoles.length > 0) {
    return {
      ok: false,
      check: 'roles-mandatory',
      reason: `Every system role must be assigned to a field before saving. Unassigned: ${missingRoles.join(', ')}.`,
    };
  }

  // 4e — signature fields: a `signature` field is a CUSTOMER signature (the supervisor's is the
  // `supervisorSignature` system role, never an authored field), sits
  // in header scope (it marks a picture's cell, never a per-serial value) and carries no
  // system role (it is not derived); `signer` is meaningless on any other type.
  const signers = new Set<string>(AUTHORABLE_SIGNERS);
  for (const f of candidate.fields) {
    if (f.type !== 'signature') {
      if (f.signer !== undefined) {
        return {
          ok: false,
          check: 'signer-type',
          reason: `Field "${f.key}" declares a signer but is not a signature field.`,
        };
      }
      continue;
    }
    if (f.signer === undefined || !signers.has(f.signer)) {
      return {
        ok: false,
        check: 'signer-known',
        reason: `Signature field "${f.key}" must be a customer signature (signer CUSTOMER); the supervisor's signature is the supervisorSignature role. Allowed: ${AUTHORABLE_SIGNERS.join(', ')}.`,
      };
    }
    if (f.scope !== 'header') {
      return {
        ok: false,
        check: 'signature-header-scope',
        reason: `Signature field "${f.key}" must be a header field; a signature is per report, not per serial.`,
      };
    }
    if (f.role !== undefined) {
      return {
        ok: false,
        check: 'signature-no-role',
        reason: `Signature field "${f.key}" cannot carry a system role.`,
      };
    }
  }

  // 4e1 — a customer signature comes with two tags of its own, filled when the customer
  // signs: the signer's name and the signing date. No field or other signature may use them.
  const keyOf = (token: string): string =>
    token.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '');
  const serialKeys = Object.values(candidate.export.regions)
    .flat()
    .map((e) => keyOf(e.token));
  const taken = new Set([...candidate.fields.map((f) => f.key), ...serialKeys]);
  for (const f of candidate.fields) {
    const tokens = [f.signerNameToken, f.signDateToken];
    if (f.type !== 'signature') {
      if (tokens.some((t) => t !== undefined)) {
        return {
          ok: false,
          check: 'signature-details-type',
          reason: `Field "${f.key}" names signer tags but is not a signature field.`,
        };
      }
      continue;
    }
    for (const token of tokens) {
      if (typeof token !== 'string' || token.trim() === '') {
        return {
          ok: false,
          check: 'signature-details-required',
          reason: `Customer signature "${f.label}" needs a tag for the customer's name and a tag for the sign date.`,
        };
      }
      if (taken.has(keyOf(token))) {
        return {
          ok: false,
          check: 'signature-details-unique',
          reason: `Tag "${token}" is used more than once. The customer's name and sign date each need a tag of their own.`,
        };
      }
      taken.add(keyOf(token));
    }
  }

  // 4e2 — a bound equipment name (`tool`) belongs on an `object-list` field only, and must
  // be a non-empty string. Binding is optional on the server: stored definitions without one
  // keep working; the wizard is what asks every list of tools for its equipment.
  for (const f of candidate.fields) {
    if (f.tool === undefined) continue;
    if (f.type !== 'object-list') {
      return {
        ok: false,
        check: 'tool-type',
        reason: `Field "${f.key}" names an equipment but is not a list of tools.`,
      };
    }
    if (typeof f.tool !== 'string' || f.tool.trim() === '') {
      return {
        ok: false,
        check: 'tool-name',
        reason: `List of tools "${f.key}" has an empty equipment name.`,
      };
    }
  }

  // 4f — statistics: each `statistic` field has exactly one well-formed rule over fields the
  // template really has (ADR-0015). Absent on a template with no statistic fields.
  const statistics = validateStatistics(candidate);
  if (!statistics.ok) return statistics;

  // 5 — every computed export entry names one of the engine's implemented computed keys.
  const allowedComputed = new Set(COMPUTED_NAMES);
  for (const e of candidate.export.global) {
    if (e.computed !== undefined && !allowedComputed.has(e.computed)) {
      return {
        ok: false,
        check: 'computed-allowlist',
        reason: `Unknown computed "${e.computed}". Allowed: ${COMPUTED_NAMES.join(', ')}.`,
      };
    }
  }

  // 1 — every referenced token actually exists in the workbook's extracted set.
  const missing = referencedTokens(candidate).filter(
    (t) => !extractedTokens.has(t),
  );
  if (missing.length > 0) {
    return {
      ok: false,
      check: 'tokens-exist',
      reason: `These tokens are not present in the workbook: ${[...new Set(missing)].join(', ')}.`,
    };
  }

  // 7 — engine dry-run: the same readers export + gate use at runtime. Any throw
  // (unknown/unsupported transform, …) refuses the whole candidate. Both shapes are
  // exercised: the region readers (no-ops on a flat candidate) AND the flat token
  // resolver (engineFlatTokens — the exact path the flat export runs, threading the
  // dry-run record so `source: 'record'` fields resolve). The engine is the oracle:
  // a candidate the flat/region engine would reject here cannot be written.
  try {
    const exportDef = candidate as unknown as ExportDefinition;
    engineGlobalTokens(exportDef, DRY_RUN_SNAPSHOT);
    engineFlatTokens(exportDef, DRY_RUN_SNAPSHOT, DRY_RUN_SERIAL);
    engineRowTokenKeys(exportDef);
    engineRowTokens(exportDef, DRY_RUN_SNAPSHOT, DRY_RUN_SERIAL);
    engineGate(candidate as unknown as GateDefinition, [
      { serial: DRY_RUN_SERIAL.serial, inspectionData: {} },
    ]);
  } catch (err) {
    return {
      ok: false,
      check: 'engine-dry-run',
      reason: `The engine rejected the definition: ${(err as Error).message}`,
    };
  }

  // 8 — rework-rules dry-run: feed the candidate's rules through the REAL interpreter
  // selector (`selectUpsertRule`) — the very same pure parse the live
  // ChildReportsService.syncReworkChildReport runs. Any malformed rule (unknown op or
  // action, absent/empty when.field, missing when.value, unknown childType/membership, or
  // 2+ upsert rules) throws and refuses the whole candidate at WRITE time, so a broken
  // rework rule can never reach a live report and fail at rework-sync runtime. The
  // interpreter is the oracle: this check cannot drift from what the live path accepts.
  let reworkRule: ReturnType<typeof selectUpsertRule>;
  try {
    reworkRule = selectUpsertRule(candidate.rules);
  } catch (err) {
    return {
      ok: false,
      check: 'rework-rules',
      reason: `The rework rule is invalid: ${(err as Error).message}`,
    };
  }
  // A condition-list trigger (ADR-0010) reads serial fields exactly like a statistic does,
  // so it is held to the same grammar: real serial fields, operators and values that fit.
  if (reworkRule?.when.kind === 'conditions') {
    const conditions = validateConditions(
      candidate,
      'The follow-up report rule',
      'rework-rules',
      reworkRule.when.combinator,
      reworkRule.when.conditions,
    );
    if (!conditions.ok) return conditions;
  }

  return { ok: true };
}
