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

type Check = (
  candidate: CandidateDefinition,
  extractedTokens: ReadonlySet<string>,
) => ValidationOutcome;

const fail = (check: string, reason: string): ValidationOutcome => ({
  ok: false,
  check,
  reason,
});

/** 6: zero or one repeating region. Flat templates carry `regions: []` (engine flat path);
 *  region templates carry exactly one (the engine reads regions[0]). */
const checkRegions: Check = (candidate) => {
  if (!Array.isArray(candidate.regions) || candidate.regions.length > 1) {
    return fail(
      'single-region',
      `At most one repeating region is supported; got ${
        candidate.regions?.length ?? 0
      }.`,
    );
  }

  // singleSerial (one export file per serial) replaces chunking, so the two are exclusive.
  const region0 = candidate.regions[0];
  if (region0?.singleSerial && region0.chunkSize != null) {
    return fail(
      'single-serial-chunk',
      'A one-file-per-serial region cannot also set a chunk size.',
    );
  }
  return { ok: true };
};

/** 2, 3, 4: a field's type is renderable, "required" is a boolean, a select has options. */
const checkFieldShapes: Check = (candidate) => {
  for (const f of candidate.fields) {
    if (!RENDERABLE_TYPES.has(f.type)) {
      return fail(
        'types-renderable',
        `Field "${f.key}" has unsupported type "${f.type}". Allowed: text, number, boolean, select, date, object-list, signature, statistic, image.`,
      );
    }
    if (typeof f.required !== 'boolean') {
      return fail(
        'required-boolean',
        `Field "${f.key}" has a non-boolean "required".`,
      );
    }
    if (
      f.type === 'select' &&
      (!Array.isArray(f.options) || f.options.length === 0)
    ) {
      return fail(
        'select-options',
        `Select field "${f.key}" must declare non-empty options.`,
      );
    }
  }
  return { ok: true };
};

/**
 * 4b, 4c: field roles. A known role, on the scope that role requires, each at most once, and
 * every role mapped. The header roles derive their value from a computed token; the item role
 * `serialNumber` marks the serial's own token, never user-entered.
 */
const checkRoles: Check = (candidate) => {
  const seenRoles = new Set<string>();
  for (const f of candidate.fields) {
    const role: string | undefined = f.role;
    if (role === undefined) continue;
    if (!VALID_ROLES.has(role)) {
      return fail(
        'role-known',
        `Field "${f.key}" has unknown role "${role}". Allowed: ${[...VALID_ROLES].join(', ')}.`,
      );
    }
    // `serialNumber` is item-scope only; the header roles are header-scope only.
    if (ITEM_ROLES.has(role) && f.scope !== 'item') {
      return fail(
        'role-item-scope',
        `Field "${f.key}" carries role "${role}" on a header-scope field; that role is item-scope only.`,
      );
    }
    if (!ITEM_ROLES.has(role) && f.scope !== 'header') {
      return fail(
        'role-header-scope',
        `Field "${f.key}" carries role "${role}" on an item-scope field; that role is header-scope only.`,
      );
    }
    if (seenRoles.has(role)) {
      return fail(
        'role-unique',
        `Role "${role}" is used by more than one field; each role may appear at most once.`,
      );
    }
    seenRoles.add(role);
  }

  const missingRoles = [...VALID_ROLES].filter((r) => !seenRoles.has(r));
  if (missingRoles.length > 0) {
    return fail(
      'roles-mandatory',
      `Every system role must be assigned to a field before saving. Unassigned: ${missingRoles.join(', ')}.`,
    );
  }
  return { ok: true };
};

/**
 * 4e: a `signature` field is a CUSTOMER signature (the supervisor's is the
 * `supervisorSignature` system role, never an authored field), sits in header scope (it marks
 * a picture's cell, never a per-serial value) and carries no system role. `signer` is
 * meaningless on any other type.
 */
const checkSignatureFields: Check = (candidate) => {
  const signers = new Set<string>(AUTHORABLE_SIGNERS);
  for (const f of candidate.fields) {
    if (f.type !== 'signature') {
      if (f.signer !== undefined) {
        return fail(
          'signer-type',
          `Field "${f.key}" declares a signer but is not a signature field.`,
        );
      }
      continue;
    }
    if (f.signer === undefined || !signers.has(f.signer)) {
      return fail(
        'signer-known',
        `Signature field "${f.key}" must be a customer signature (signer CUSTOMER); the supervisor's signature is the supervisorSignature role. Allowed: ${AUTHORABLE_SIGNERS.join(', ')}.`,
      );
    }
    if (f.scope !== 'header') {
      return fail(
        'signature-header-scope',
        `Signature field "${f.key}" must be a header field; a signature is per report, not per serial.`,
      );
    }
    if (f.role !== undefined) {
      return fail(
        'signature-no-role',
        `Signature field "${f.key}" cannot carry a system role.`,
      );
    }
  }
  return { ok: true };
};

/**
 * 4e1: a customer signature comes with two tags of its own, filled when the customer signs:
 * the signer's name and the signing date. No field or other signature may use them.
 */
const checkSignatureDetails: Check = (candidate) => {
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
        return fail(
          'signature-details-type',
          `Field "${f.key}" names signer tags but is not a signature field.`,
        );
      }
      continue;
    }
    for (const token of tokens) {
      if (typeof token !== 'string' || token.trim() === '') {
        return fail(
          'signature-details-required',
          `Customer signature "${f.label}" needs a tag for the customer's name and a tag for the sign date.`,
        );
      }
      if (taken.has(keyOf(token))) {
        return fail(
          'signature-details-unique',
          `Tag "${token}" is used more than once. The customer's name and sign date each need a tag of their own.`,
        );
      }
      taken.add(keyOf(token));
    }
  }
  return { ok: true };
};

/**
 * 4e2: a bound equipment name (`tool`) belongs on an `object-list` field only, and must be a
 * non-empty string. Binding is optional on the server: stored definitions without one keep
 * working; the wizard is what asks every list of tools for its equipment.
 */
const checkTools: Check = (candidate) => {
  for (const f of candidate.fields) {
    if (f.tool === undefined) continue;
    if (f.type !== 'object-list') {
      return fail(
        'tool-type',
        `Field "${f.key}" names an equipment but is not a list of tools.`,
      );
    }
    if (typeof f.tool !== 'string' || f.tool.trim() === '') {
      return fail(
        'tool-name',
        `List of tools "${f.key}" has an empty equipment name.`,
      );
    }
  }
  return { ok: true };
};

/** 4f: each `statistic` field has exactly one well-formed rule over fields the template has. */
const checkStatistics: Check = (candidate) => validateStatistics(candidate);

/** 5: every computed export entry names one of the engine's implemented computed keys. */
const checkComputed: Check = (candidate) => {
  const allowedComputed = new Set(COMPUTED_NAMES);
  for (const e of candidate.export.global) {
    if (e.computed !== undefined && !allowedComputed.has(e.computed)) {
      return fail(
        'computed-allowlist',
        `Unknown computed "${e.computed}". Allowed: ${COMPUTED_NAMES.join(', ')}.`,
      );
    }
  }
  return { ok: true };
};

/** 1: every referenced token actually exists in the workbook's extracted set. */
const checkTokensExist: Check = (candidate, extractedTokens) => {
  const missing = referencedTokens(candidate).filter(
    (t) => !extractedTokens.has(t),
  );
  if (missing.length > 0) {
    return fail(
      'tokens-exist',
      `These tokens are not present in the workbook: ${[...new Set(missing)].join(', ')}.`,
    );
  }
  return { ok: true };
};

/**
 * 7: engine dry-run, the same readers export + gate use at runtime. Any throw (unknown or
 * unsupported transform, ...) refuses the whole candidate. Both shapes are exercised: the
 * region readers (no-ops on a flat candidate) AND the flat token resolver, threading the
 * dry-run record so `source: 'record'` fields resolve. The engine is the oracle.
 */
const checkEngineDryRun: Check = (candidate) => {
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
    return fail(
      'engine-dry-run',
      `The engine rejected the definition: ${(err as Error).message}`,
    );
  }
  return { ok: true };
};

/**
 * 8: rework-rules dry-run. The candidate's rules go through the REAL interpreter selector
 * (`selectUpsertRule`), the same pure parse the live ChildReportsService.syncReworkChildReport
 * runs. A malformed rule (unknown op or action, absent or empty when.field, missing
 * when.value, unknown childType or membership, or 2+ upsert rules) is refused at WRITE time, so
 * it can never reach a live report. The interpreter is the oracle: this cannot drift from
 * what the live path accepts.
 */
const checkReworkRules: Check = (candidate) => {
  let reworkRule: ReturnType<typeof selectUpsertRule>;
  try {
    reworkRule = selectUpsertRule(candidate.rules);
  } catch (err) {
    return fail(
      'rework-rules',
      `The rework rule is invalid: ${(err as Error).message}`,
    );
  }
  // A condition-list trigger (ADR-0010) reads serial fields exactly like a statistic does,
  // so it is held to the same grammar: real serial fields, operators and values that fit.
  if (reworkRule?.when.kind === 'conditions') {
    return validateConditions(
      candidate,
      'The follow-up report rule',
      'rework-rules',
      reworkRule.when.combinator,
      reworkRule.when.conditions,
    );
  }
  return { ok: true };
};

/** The checks, in the order they run: the first one that fails refuses the definition. */
const CHECKS: readonly Check[] = [
  checkRegions,
  checkFieldShapes,
  checkRoles,
  checkSignatureFields,
  checkSignatureDetails,
  checkTools,
  checkStatistics,
  checkComputed,
  checkTokensExist,
  checkEngineDryRun,
  checkReworkRules,
];

export function validateDefinition(
  candidate: CandidateDefinition,
  extractedTokens: ReadonlySet<string>,
): ValidationOutcome {
  for (const check of CHECKS) {
    const outcome = check(candidate, extractedTokens);
    if (!outcome.ok) return outcome;
  }
  return { ok: true };
}
