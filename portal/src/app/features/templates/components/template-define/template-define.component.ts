import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AdminTemplatesService,
  ChildReportTypeChoice,
  DefineTemplateDto,
  ExtractedToken,
  FieldRole,
  isTemplateDefined,
  OpsFieldType,
  OpsTokenField,
  SignatureSigner,
  StoredDefinition,
} from '@portal/features/templates/services/admin-templates.service';
import {} from '@portal/core/schemas/definition-to-form-schema';
import { ToastService } from '@portal/shared/toast/toast.service';
import { ConfirmService } from '@portal/shared/confirm/confirm.service';
import {
  childReportTypeLabel,
  fieldTypeLabel,
  FIELD_TYPE_HINTS,
} from './field-type-labels';
import { ToolSelectComponent } from './tool-select.component';
import {
  AGGREGATE_OPTIONS,
  canCompareToField,
  compareFieldChoices,
  ConditionDraft,
  describeDraft,
  draftComplete,
  draftFromRule,
  emptyDraft,
  isUnary,
  newCondition,
  NUMERIC_AGGREGATE_VALUES,
  OP_LABELS,
  opsFor,
  ruleFromDraft,
  StatFieldInfo,
  StatisticDraft,
} from './statistic-drafts';
import { DISPOSITION_FIELD } from '@portal/core/statistics/statistic-rules';
import type {
  ConditionOp,
  StatisticCondition,
} from '@portal/core/statistics/statistic-rules';

/**
 * The Define-Template wizard: Detect tokens, Metadata, Serial, (Statistics), Follow-up, Review.
 * A token taken by the Metadata step is a `header` field; the others are serial (`item`) fields.
 * The serial number's token is chosen by the `serialNumber` role and sent as `region.marker`.
 * The server is the authority on validity; the per-step checks only gate "Next" and Save.
 * State set after an async call is held in signals (the app is zoneless).
 */

/** The two tags a customer signature fills, as named on its card. */
export type SignatureTagSlot = 'signerNameToken' | 'signDateToken';
export const SIGNATURE_TAG_SLOTS: { slot: SignatureTagSlot; label: string }[] =
  [
    { slot: 'signerNameToken', label: "Customer's name" },
    { slot: 'signDateToken', label: 'Sign date' },
  ];

/** The repeating region's id — an internal constant (the API ignores `region.id`). */
const REGION_ID = 'serials';

const FIELD_TYPES: OpsFieldType[] = [
  'text',
  'number',
  'boolean',
  'select',
  'date',
  'image',
];

/** A HEADER field may also be a `signature` (a per-report signer's picture) or an
 *  `object-list` (a repeated name/number list — the tools; the report header offers the
 *  equipment inventory on it, ADR-0014). A serial field may be neither: a signature is per
 *  report (server check `signature-header-scope`) and lists are header-only (builder). */
const HEADER_FIELD_TYPES: OpsFieldType[] = [
  ...FIELD_TYPES,
  'object-list',
  'signature',
  // Computed from the serials by a rule defined in the Statistics step (ADR-0015).
  'statistic',
];

/** The child report types a rework rule may upsert (mirrors the API's ChildReportType). */
const CHILD_REPORT_TYPES: ChildReportTypeChoice[] = ['REWORK', 'SCRAP', 'HOLD'];

/**
 * The system roles of a header field. All ten are required to save a definition (server check
 * `roles-mandatory`). The signature roles mark where the frozen signature pictures go.
 */
export const HEADER_ROLE_OPTIONS: { value: FieldRole; label: string }[] = [
  { value: 'customer', label: 'Customer' },
  { value: 'reportNumber', label: 'Report number' },
  { value: 'poNumber', label: 'PO number' },
  { value: 'inspector', label: 'Inspector' },
  { value: 'supervisor', label: 'Supervisor' },
  { value: 'inspectionDate', label: 'Inspection date' },
  { value: 'inspectorSignature', label: 'Inspector signature' },
  { value: 'supervisorSignature', label: 'Supervisor signature' },
  { value: 'inspectorSignatureDate', label: 'Inspector signature date' },
  { value: 'supervisorSignatureDate', label: 'Supervisor signature date' },
];

/**
 * One row of the describe state — one per extracted token. A token is claimed by AT MOST
 * one step: `header` true → a header field; otherwise it is a serial candidate and `serial`
 * governs inclusion. `role` is the per-token system role ('' = none).
 */
export interface DescribeRow {
  token: string;
  cell: string;
  /** The workbook row the token sits on (kept from detection; not rendered). */
  row: number;
  /** Included as a HEADER field. When true the token is not a serial candidate. */
  header: boolean;
  /** Included as a SERIAL (item) field. Meaningful only when `header` is false. */
  serial: boolean;
  label: string;
  type: OpsFieldType;
  required: boolean;
  section: string;
  /** Comma-separated choices; only meaningful when `type === 'select'`. */
  optionsText: string;
  /** '' = no role. A header role (Header step) or `serialNumber` (Serial step). */
  role: FieldRole | '';
  /** Who signs a `signature` field ('' until chosen; meaningless for any other type). */
  signer: SignatureSigner | '';
  /** The tags the system fills when the customer signs: their name and the sign date
   *  (signature rows only; '' until chosen). */
  signerNameToken: string;
  signDateToken: string;
  /** The inventory equipment (by name) a "List of tools" token stands for ('' until chosen;
   *  meaningless for any other type). A report offers that equipment's numbers plus N/A. */
  tool: string;
}

/** The wizard's saved work in progress (see `snapshotDraft`). */
export interface WizardDraft {
  v: 1;
  step: number;
  rows: DescribeRow[];
  displayName: string;
  singleSerial: boolean;
  reworkEnabled: boolean;
  reworkDraft: StatisticDraft;
  reworkChildType: ChildReportTypeChoice;
  reworkSuffix: string;
  statDrafts: [string, StatisticDraft][];
  markerTouched: boolean;
}

export type WizardStepKey =
  'detect' | 'header' | 'serial' | 'statistics' | 'followup' | 'review';

export interface WizardStep {
  key: WizardStepKey;
  label: string;
}

/** The base five-step sequence. Statistics is spliced in before Follow-up only when a
 *  metadata field has type `statistic` (see `steps`), so templates without them skip it.
 *  Follow-up is always shown: its first question is simply "do you want one?". */
const BASE_STEPS: WizardStep[] = [
  { key: 'detect', label: 'Detect Tokens' },
  { key: 'header', label: 'Metadata' },
  { key: 'serial', label: 'Serial' },
  { key: 'followup', label: 'Follow-up' },
  { key: 'review', label: 'Review & Save' },
];
const STATISTICS_STEP: WizardStep = { key: 'statistics', label: 'Statistics' };

/** Plain-language guide shown at the top of every step: the question the author is
 *  answering and what to do about it. Copy only — no behaviour hangs off it. */
export const STEP_GUIDE: Record<
  WizardStepKey,
  { question: string; hint: string }
> = {
  detect: {
    question: 'Did we find the right fields?',
    hint: 'Check the list against your workbook, then continue.',
  },
  header: {
    question: 'Which fields describe the whole report?',
    hint: 'Tick the report-level fields and name each one. Map every system role.',
  },
  serial: {
    question: 'What is recorded for each serial?',
    hint: 'Keep the fields inspectors fill in per serial, and pick the Serial Number.',
  },
  statistics: {
    question: 'How should each statistic be calculated?',
    hint: 'Describe a rule for every statistic field; it is computed from the serials.',
  },
  followup: {
    question: 'Should a follow-up report be raised automatically?',
    hint: 'Optional. Choose which serials get one (for example a rework report). Skip it if you do not need it.',
  },
  review: {
    question: 'Ready to save?',
    hint: 'Name the template, set the export option, then check the summary.',
  },
};

@Component({
  selector: 'app-template-define',
  standalone: true,
  imports: [CommonModule, FormsModule, ToolSelectComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './template-define.component.html',
})
export class TemplateDefineComponent implements OnInit {
  private templatesService = inject(AdminTemplatesService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toast = inject(ToastService);
  private confirmService = inject(ConfirmService);
  private injector = inject(Injector);
  private readonly host = inject(ElementRef<HTMLElement>);

  public readonly signatureTagSlots = SIGNATURE_TAG_SLOTS;
  public readonly fieldTypes = FIELD_TYPES;
  public readonly headerFieldTypes = HEADER_FIELD_TYPES;
  public readonly childReportTypes = CHILD_REPORT_TYPES;
  public readonly aggregateOptions = AGGREGATE_OPTIONS;
  public readonly opLabels = OP_LABELS;
  public readonly typeLabel = fieldTypeLabel;
  public readonly childTypeLabel = childReportTypeLabel;

  /** "Text — Any words or letters", for the type dropdowns. */
  public typeOptionLabel(type: string): string {
    const hint = FIELD_TYPE_HINTS[type];
    return hint ? `${fieldTypeLabel(type)}: ${hint}` : fieldTypeLabel(type);
  }

  /** What a field is, in plain words, for the Review chips: its system role's name, else
   *  its friendly type. */
  public kindLabel(row: DescribeRow): string {
    if (row.role === 'serialNumber') return 'Serial number';
    if (row.role) {
      return (
        HEADER_ROLE_OPTIONS.find((o) => o.value === row.role)?.label ?? row.role
      );
    }
    return fieldTypeLabel(row.type);
  }

  public templateId = '';

  // Async-set: a SIGNAL so the zoneless scheduler re-renders when the token load settles.
  public readonly rows = signal<DescribeRow[]>([]);

  // Save-time metadata + rework trigger — plain [(ngModel)] (event-driven; the scheduler is
  // already notified by the DOM event, and two-way binding needs a plain field).
  public displayName = '';
  public reworkEnabled = false;
  /** Which serials raise the follow-up report — the SAME condition list as a statistic's
   *  (ADR-0010), edited by the same shared editor in the Follow-up step. */
  public reworkDraft: StatisticDraft = emptyDraft();
  /** The sheet holds ONE serial: export emits one file per serial (`region.singleSerial`). */
  public singleSerial = false;
  public reworkChildType: ChildReportTypeChoice = 'REWORK';
  public reworkSuffix = '';

  // Bulk-action inputs for the Serial step (apply Type / Section across the included rows).
  public bulkType: OpsFieldType = 'text';
  public bulkSection = '';

  // Once the author deliberately changes any serial row's role, the wizard stops
  // auto-defaulting the serialNumber marker (their choice wins).
  private markerTouched = false;

  // READ-ONLY recap mode. A defined template (definitionJson already saved) opens straight
  // to the recap with no route into the authoring steps — re-definition is a hard block
  //. A signal because it is set after the async load settles (zoneless: the write
  // schedules the CD pass that renders the recap); the recap's data derives from the same
  // `rows()` signal + scalar fields that authoring uses, hydrated from the STORED definition.
  public readonly readOnly = signal(false);

  // UI state (signals — set after async work, read by the template).
  public readonly isLoading = signal(true);
  public readonly isSubmitting = signal(false);
  public readonly loadError = signal('');
  public readonly submitError = signal('');
  public readonly failedCheck = signal('');
  public readonly success = signal(false);
  /** Set when the version was rejected by an admin: the reason shown above the wizard. */
  public readonly rejectionReason = signal<string | null>(null);
  /** When the saved draft was written (null: none). The wizard resumes from it on open. */
  public readonly draftSavedAt = signal<string | null>(null);
  public readonly isSavingDraft = signal(false);
  /** Set when the wizard was pre-filled from an earlier version (its version number). */
  public readonly prefilledFromVersion = signal<number | null>(null);

  // Wizard navigation.

  public readonly currentStep = signal(0);

  /** The wizard's steps: the base five, plus Statistics before Follow-up when a metadata
   *  field is a `statistic`. A METHOD (like the other row-derived checks): rows are edited in
   *  place through ngModel, so a cached signal derivation would never see a type change. */
  public steps(): WizardStep[] {
    return this.rows().some((r) => r.header && r.type === 'statistic')
      ? [...BASE_STEPS.slice(0, -2), STATISTICS_STEP, ...BASE_STEPS.slice(-2)]
      : BASE_STEPS;
  }

  public activeStep(): WizardStep {
    const steps = this.steps();
    const i = Math.min(Math.max(this.currentStep(), 0), steps.length - 1);
    // The clamped index is always in range; the fallback is only for the type checker
    // (noUncheckedIndexedAccess). The steps always start with `detect`.
    return steps[i] ?? { key: 'detect', label: 'Detect Tokens' };
  }

  public guide(): { question: string; hint: string } {
    return STEP_GUIDE[this.activeStep().key];
  }

  /** The step after the current one, for the "Next: …" button. */
  public nextStepLabel(): string {
    return this.steps()[this.currentStep() + 1]?.label ?? '';
  }

  /** A step is "done" once the author has moved past it (and it is valid). */
  public isStepDone(i: number): boolean {
    const step = this.steps()[i];
    return !!step && i < this.currentStep() && this.stepValid(step.key);
  }

  /** The rail lets the author jump back freely, and forward only as far as every step in
   *  between is valid — the same gate Next applies, never a way around it. */
  public canJumpTo(i: number): boolean {
    const steps = this.steps();
    if (i < 0 || i >= steps.length || i === this.currentStep()) return false;
    if (i < this.currentStep()) return true;
    return steps
      .slice(this.currentStep(), i)
      .every((st) => this.stepValid(st.key));
  }

  public jumpTo(i: number): void {
    if (!this.canJumpTo(i)) return;
    this.currentStep.set(i);
    this.onStepEntered();
  }

  /** Why Next is disabled right now, in the author's words — shown beside the button. */
  public blockedReason(): string {
    switch (this.activeStep().key) {
      case 'header':
        return this.headerStepValid()
          ? ''
          : this.headerRows().some((r) => this.needsSignatureTags(r))
            ? "Choose the customer's name and sign date tags."
            : 'Give every ticked metadata field a label.';
      case 'serial':
        if (this.serialRows().length === 0) {
          return 'Include at least one serial field.';
        }
        if (this.serialMarkerRow() === undefined) {
          return 'Mark one field as the Serial Number.';
        }
        return this.serialStepValid()
          ? ''
          : 'Give every included serial field a label.';
      case 'statistics':
        return this.statisticsStepValid()
          ? ''
          : 'Finish the rule for every statistic.';
      case 'followup':
        return this.followUpStepValid()
          ? ''
          : 'Add at least one condition, and finish each one.';
      default:
        return '';
    }
  }

  /** The header roles and whether each is mapped, for the checklist. */
  public roleChecklist(): { label: string; assigned: boolean }[] {
    const missing = new Set(this.missingHeaderRoles());
    return HEADER_ROLE_OPTIONS.map((o) => ({
      label: o.label,
      assigned: !missing.has(o.value),
    }));
  }

  public isFirstStep(): boolean {
    return this.currentStep() === 0;
  }

  public isLastStep(): boolean {
    return this.currentStep() >= this.steps().length - 1;
  }

  async ngOnInit(): Promise<void> {
    this.templateId = this.route.snapshot.paramMap.get('id') ?? '';
    await this.load();
  }

  public async load(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set('');
    try {
      // decide defined-vs-undefined FIRST, from the authoritative stored definition
      // (server read), not from a re-extracted-token guess. A defined template becomes a
      // read-only recap hydrated from what was SAVED; an undefined one keeps today's full
      // authoring flow, unchanged.
      const detail = await this.templatesService.getDefinition(this.templateId);
      this.rejectionReason.set(
        detail.approvalStatus === 'REJECTED'
          ? (detail.rejectionReason ?? '')
          : null,
      );
      this.prefilledFromVersion.set(null);
      if (
        this.isDefined(detail.definitionJson) &&
        detail.approvalStatus !== 'REJECTED'
      ) {
        this.hydrateFromDefinition(detail.definitionJson);
        // Signal write LAST — flips the view to the recap and schedules the CD pass that
        // renders it (also flushing the scalar fields hydrateFromDefinition set).
        this.readOnly.set(true);
      } else {
        const tokens = await this.templatesService.getTokens(this.templateId);
        const rows = this.toRows(tokens);
        this.markerTouched = false;
        // A rejected version is edited from its own stored definition; a fresh upgrade
        // pre-fills from the previous version (matching tokens only).
        if (this.isDefined(detail.definitionJson)) {
          this.prefillRows(rows, detail.definitionJson);
        } else if (detail.previousDefinition) {
          this.prefillRows(rows, detail.previousDefinition.definitionJson);
          this.prefilledFromVersion.set(
            detail.previousDefinition.templateVersion,
          );
        }
        this.rows.set(rows);
        this.ensureSerialMarkerDefault();
        // Saved work in progress wins over the pre-fill: it is what the author left.
        this.draftSavedAt.set(null);
        if (detail.draft && this.applyDraft(detail.draft.data)) {
          this.draftSavedAt.set(detail.draft.savedAt);
        }
        this.readOnly.set(false);
      }
    } catch (e: unknown) {
      this.loadError.set(
        this.errorMessage(e, 'Failed to load template tokens. Are you online?'),
      );
    } finally {
      this.isLoading.set(false);
    }
  }

  /**
   * DEFINED-STATE detection. The stored `definitionJson` is the API's built
   * CandidateDefinition; a real definition always carries at least one field (the engine
   * rejects an empty one at the gate). We test the actual shape — a non-empty `fields[]` —
   * rather than trusting a bare truthy check, so an empty/garbled `{}` still reads as
   * undefined and falls through to authoring.
   */
  private isDefined(def: StoredDefinition | null): def is StoredDefinition {
    return isTemplateDefined(def);
  }

  /**
   * Reverse-map a STORED definition into the wizard's describe rows + scalar state, so the
   * recap reflects exactly what was saved — roles, labels, marker, rework, scope — and never
   * re-infers from the workbook's current tokens (fidelity: if the file changed under a saved
   * definition, we show the saved definition). Scope is the source of truth for header-vs-
   * serial; the serial marker's EXACT token comes from `export.regions` (source `rowSerial`),
   * which is more precise than reconstructing it from the field key.
   */
  private hydrateFromDefinition(def: StoredDefinition): void {
    const markerToken = this.markerTokenFromExport(def);
    const rows: DescribeRow[] = (def.fields ?? []).map((f) => {
      const isMarker = f.role === 'serialNumber';
      return {
        token: isMarker && markerToken ? markerToken : `{{${f.key}}}`,
        cell: '',
        row: 0,
        header: f.scope === 'header',
        serial: f.scope === 'item',
        label: f.label ?? '',
        type: f.type ?? 'text',
        required: !!f.required,
        section: f.section ?? '',
        optionsText: Array.isArray(f.options) ? f.options.join(', ') : '',
        role: f.role ?? '',
        signer: f.signer ?? '',
        signerNameToken: f.signerNameToken ?? '',
        signDateToken: f.signDateToken ?? '',
        tool: f.tool ?? '',
      };
    });
    this.rows.set(rows);
    this.displayName = def.displayName ?? '';
    this.singleSerial = def.regions?.[0]?.singleSerial === true;
    this.hydrateRework(def);
    this.hydrateStatistics(def);
  }

  /**
   * Copy a stored definition onto freshly-extracted rows, for every token the two share
   * (matched by field key, or the serial marker's exact token). Tokens new to this workbook
   * stay as untouched defaults for the author to describe; tokens that left it are dropped.
   * Also carries the display name and the rework rule when its trigger field survives.
   */
  private prefillRows(rows: DescribeRow[], def: StoredDefinition): void {
    const markerToken = this.markerTokenFromExport(def);
    const byKey = new Map((def.fields ?? []).map((f) => [f.key, f]));
    const strip = (t: string) =>
      t.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '');
    let matched = 0;
    for (const row of rows) {
      const field =
        byKey.get(strip(row.token)) ??
        (markerToken && row.token === markerToken
          ? (def.fields ?? []).find((f) => f.role === 'serialNumber')
          : undefined);
      if (!field) continue;
      matched++;
      row.header = field.scope === 'header';
      row.serial = field.scope === 'item';
      row.label = field.label ?? '';
      row.type = field.type ?? 'text';
      row.required = !!field.required;
      row.section = field.section ?? '';
      row.optionsText = Array.isArray(field.options)
        ? field.options.join(', ')
        : '';
      row.role = field.role ?? '';
      row.signer = field.signer ?? '';
      // A tag that left the workbook is chosen again.
      const inSheet = (token = '') =>
        rows.some((r) => r.token === token) ? token : '';
      row.signerNameToken = inSheet(field.signerNameToken);
      row.signDateToken = inSheet(field.signDateToken);
      row.tool = field.tool ?? '';
      if (field.role === 'serialNumber') this.markerTouched = true;
    }
    if (matched === 0) return;
    this.displayName = def.displayName ?? '';
    this.hydrateRework(def);
    // The follow-up rule only survives when every field it tests is still a serial field.
    const serialKeys = new Set(
      rows
        .filter((r) => r.serial && !r.header && r.role !== 'serialNumber')
        .map((r) => strip(r.token)),
    );
    if (
      this.reworkEnabled &&
      !this.reworkDraft.conditions.every(
        (c) =>
          serialKeys.has(c.field) &&
          (c.rhs !== 'field' || serialKeys.has(c.valueField)),
      )
    ) {
      this.reworkEnabled = false;
      this.reworkDraft = emptyDraft();
    }
    this.prefillStatistics(def, serialKeys);
  }

  /** Carry the statistic rules over to the new version, each only when every serial field it
   *  reads is still there; a dropped rule is rebuilt in the Statistics step. */
  private prefillStatistics(
    def: StoredDefinition,
    serialKeys: ReadonlySet<string>,
  ): void {
    const known = (key: string) =>
      key === DISPOSITION_FIELD || serialKeys.has(key);
    this.hydrateStatistics({
      ...def,
      statistics: (def.statistics ?? []).filter(
        (rule) =>
          (!rule.of || known(rule.of)) &&
          rule.conditions.every(
            (c) => known(c.field) && (!c.valueField || known(c.valueField)),
          ),
      ),
    });
  }

  /** The serial marker's exact token, read back from the stored export (the `rowSerial`
   *  entry in the region's export list) — the marker's token is stored there, not on the
   *  field itself. Undefined if the definition carries no such entry. */
  private markerTokenFromExport(def: StoredDefinition): string | undefined {
    const regionId = def.regions?.[0]?.id ?? REGION_ID;
    const byRegion = def.export?.regions?.[regionId];
    const entry =
      byRegion?.find((e) => e.source === 'rowSerial') ?? byRegion?.[0];
    return entry?.token;
  }

  /** Load the stored statistic rules into editable drafts (read-only recap, a rejected
   *  version's edit, or an upgrade pre-fill). */
  private hydrateStatistics(def: StoredDefinition): void {
    this.statDrafts.clear();
    for (const rule of def.statistics ?? []) {
      this.statDrafts.set(rule.field, draftFromRule(rule));
    }
  }

  /** Reverse-map the stored rework rule (`rules[0]`, the interpreter's `when`/`then` shape)
   *  back onto the Follow-up step. Both stored triggers load: the condition list (ADR-0010)
   *  and the original single `field eq value` (shown as one "is" condition). Absent or
   *  malformed -> no rule. */
  private hydrateRework(def: StoredDefinition): void {
    const rule = Array.isArray(def.rules) ? def.rules[0] : undefined;
    const r = (rule ?? {}) as {
      when?: {
        field?: string;
        value?: unknown;
        combinator?: 'and' | 'or';
        conditions?: StatisticCondition[];
      };
      then?: { childType?: string; reportNumberSuffix?: string };
    };
    const childType = r.then?.childType;
    const when = r.when;
    let draft: StatisticDraft | undefined;
    if (when?.conditions && when.combinator) {
      draft = draftFromRule({
        field: '',
        aggregate: 'count',
        combinator: when.combinator,
        conditions: when.conditions,
      });
    } else if (when?.field) {
      draft = draftFromRule({
        field: '',
        aggregate: 'count',
        combinator: 'and',
        conditions: [
          {
            field: when.field,
            op: 'eq',
            value: when.value == null ? '' : String(when.value),
          },
        ],
      });
    }
    if (!draft || !childType) {
      this.reworkEnabled = false;
      this.reworkDraft = emptyDraft();
      return;
    }
    this.reworkEnabled = true;
    this.reworkDraft = draft;
    this.reworkChildType = CHILD_REPORT_TYPES.includes(
      childType as ChildReportTypeChoice,
    )
      ? (childType as ChildReportTypeChoice)
      : 'REWORK';
    this.reworkSuffix = r.then?.reportNumberSuffix ?? '';
  }

  /**
   * De-dupe the token list (a token can appear in multiple cells) into one row each. Every
   * token starts as a SERIAL candidate (pre-checked). The `serialNumber` marker default is
   * applied separately (ensureSerialMarkerDefault) so it always lands on the first token
   * still UNCLAIMED by Header, even after the author moves tokens into the header set.
   */
  private toRows(tokens: ExtractedToken[]): DescribeRow[] {
    const seen = new Set<string>();
    const rows: DescribeRow[] = [];
    for (const t of tokens) {
      if (seen.has(t.token)) continue;
      seen.add(t.token);
      rows.push({
        token: t.token,
        cell: t.cell,
        row: t.row,
        header: false,
        serial: true,
        label: '',
        type: 'text',
        required: false,
        section: '',
        optionsText: '',
        role: '',
        signer: '',
        signerNameToken: '',
        signDateToken: '',
        tool: '',
      });
    }
    return rows;
  }

  /**
   * Default the `serialNumber` marker to the FIRST included serial field, unless the author
   * has already taken over (markerTouched) or a marker is already set. Run at load and on
   * entering the Serial step, so claiming the first token into Header re-homes the default
   * onto the next unclaimed token rather than silently leaving no marker.
   */
  private ensureSerialMarkerDefault(): void {
    if (this.markerTouched) return;
    const serials = this.serialRows();
    if (serials.length === 0) return;
    if (serials.some((r) => r.role === 'serialNumber')) return;
    const first = serials[0];
    if (!first) return;
    first.role = 'serialNumber';
    first.type = 'text';
    first.required = false;
  }

  public clearSubmitFeedback(): void {
    this.submitError.set('');
    this.failedCheck.set('');
  }

  // ---------------------------------------------------------------------------
  // Derived row lists — METHODS (reflect in-place ngModel edits every CD pass).
  // ---------------------------------------------------------------------------

  /** Every token — the Header step's grid iterates this. */
  public allRows(): DescribeRow[] {
    return this.rows();
  }

  /** Tokens claimed as HEADER fields. */
  public headerRows(): DescribeRow[] {
    return this.rows().filter((r) => r.header && !this.signatureOwning(r));
  }

  /** Tokens not claimed by Header — the Serial step's grid iterates this. */
  public serialCandidateRows(): DescribeRow[] {
    return this.rows().filter((r) => !r.header && !this.signatureOwning(r));
  }

  /** The included SERIAL (item) fields — what buildDto emits and validity checks. */
  public serialRows(): DescribeRow[] {
    return this.serialCandidateRows().filter((r) => r.serial);
  }

  // ---------------------------------------------------------------------------
  // A customer signature's name and sign date tags. They are not fields: the signature row
  // holds them, and a held tag leaves both the report and serial lists.
  // ---------------------------------------------------------------------------

  /** The customer signature row whose name or date tag this row is, if any. */
  public signatureOwning(row: DescribeRow): DescribeRow | undefined {
    return this.rows().find(
      (s) =>
        s !== row &&
        s.header &&
        this.isCustomerSignature(s) &&
        (s.signerNameToken === row.token || s.signDateToken === row.token),
    );
  }

  /** "Customer's name for Signature" — shown on a held tag's card. */
  public signatureTagLabel(row: DescribeRow): string {
    const owner = this.signatureOwning(row);
    if (!owner) return '';
    const what = owner.signerNameToken === row.token ? 'name' : 'sign date';
    return `Customer's ${what} for ${owner.label.trim() || owner.token}`;
  }

  /** The tags one slot may take: free ones, plus the one it already holds. */
  public signatureTagOptions(
    signature: DescribeRow,
    slot: SignatureTagSlot,
  ): DescribeRow[] {
    return this.rows().filter(
      (r) =>
        r.token === signature[slot] ||
        (r !== signature &&
          r.type !== 'signature' &&
          r.role === '' &&
          !this.signatureOwning(r)),
    );
  }

  public onSignatureTagChange(
    signature: DescribeRow,
    slot: SignatureTagSlot,
    token: string,
  ): void {
    this.releaseSignatureTag(signature, slot);
    const row = this.rows().find((r) => r.token === token);
    if (row) {
      Object.assign(row, {
        header: false,
        serial: false,
        type: 'text',
        required: false,
        tool: '',
      });
      signature[slot] = token;
    }
    this.clearSubmitFeedback();
  }

  /** Give a held tag back to the serial list. */
  private releaseSignatureTag(
    signature: DescribeRow,
    slot: SignatureTagSlot,
  ): void {
    const row = this.rows().find((r) => r.token === signature[slot]);
    if (row) row.serial = true;
    signature[slot] = '';
  }

  private releaseSignatureTags(signature: DescribeRow): void {
    for (const { slot } of SIGNATURE_TAG_SLOTS) {
      this.releaseSignatureTag(signature, slot);
    }
  }

  /** A customer signature still missing its name or date tag. */
  public needsSignatureTags(row: DescribeRow): boolean {
    return (
      this.isCustomerSignature(row) &&
      (!row.signerNameToken || !row.signDateToken)
    );
  }

  /** The serial row carrying the `serialNumber` role — its token is `region.marker`. */
  public serialMarkerRow(): DescribeRow | undefined {
    return this.serialRows().find((r) => r.role === 'serialNumber');
  }

  public allSerialSelected(): boolean {
    const candidates = this.serialCandidateRows();
    return candidates.length > 0 && candidates.every((r) => r.serial);
  }

  // ---------------------------------------------------------------------------
  // Include / role / bulk mutations.
  // ---------------------------------------------------------------------------

  /** Header-include toggle: claiming a token for Header removes it from the serial set and
   *  drops any role that no longer fits the new scope. Un-claiming returns it as a
   *  pre-checked serial candidate. */
  public onHeaderToggle(row: DescribeRow, checked: boolean): void {
    row.header = checked;
    if (checked) {
      row.serial = false;
      if (row.role === 'serialNumber') row.role = '';
    } else {
      this.releaseSignatureTags(row);
      row.serial = true;
      // Leaving Header: a header role no longer applies, nor does a signature (header-only).
      if (row.role && row.role !== 'serialNumber') row.role = '';
      if (row.type === 'signature') this.resetSignature(row);
      // A list of tools is header-only too: back to plain text, equipment cleared.
      if (row.type === 'object-list') {
        row.type = 'text';
        row.tool = '';
      }
    }
    this.clearSubmitFeedback();
  }

  /** Type select handler (header step): a `signature` field is always the customer's
   *  signature (the supervisor's is the `supervisorSignature` system role), so choosing it
   *  fixes the signer. Signing is optional, so it is never required. */
  public onTypeChange(row: DescribeRow): void {
    row.signer = row.type === 'signature' ? 'CUSTOMER' : '';
    // The equipment only means something on a list of tools.
    if (row.type !== 'object-list') row.tool = '';
    if (row.type === 'signature') row.required = false;
    else this.releaseSignatureTags(row);
    // A statistic is computed: never required, never a system role.
    if (row.type === 'statistic') {
      row.required = false;
      row.role = '';
    }
    this.clearSubmitFeedback();
  }

  /** A signature the customer signs — always optional, so it has no Required toggle. */
  public isCustomerSignature(row: DescribeRow): boolean {
    return row.type === 'signature' && row.signer === 'CUSTOMER';
  }

  /** A signature field was demoted out of Header — back to plain text, signer cleared. */
  private resetSignature(row: DescribeRow): void {
    row.type = 'text';
    row.signer = '';
  }

  /** Whether the row is a header `signature` field (its Role/Options/Required UI differs). */
  public isSignature(row: DescribeRow): boolean {
    return row.type === 'signature';
  }

  /** Role select handler — enforces role UNIQUENESS in the UI (not just server-side) and
   *  forces the type a role implies (dates for inspectionDate, text otherwise); `required`
   *  is meaningless for a roled field. */
  public onRoleChange(row: DescribeRow): void {
    // A deliberate role change on a serial row means the author is managing the marker —
    // stop auto-defaulting it from here on.
    if (!row.header) {
      this.markerTouched = true;
    }
    if (row.role) {
      this.releaseSignatureTags(row);
      for (const other of this.rows()) {
        if (other !== row && other.role === row.role) other.role = '';
      }
      row.type = row.role === 'inspectionDate' ? 'date' : 'text';
      row.required = false;
      row.signer = '';
      row.tool = '';
    }
    this.clearSubmitFeedback();
  }

  public isRoled(row: DescribeRow): boolean {
    return row.role !== '';
  }

  /** The Type shown for a roled field. The two signature roles are stored as `text` (the
   *  server forbids a `signature`-typed field from carrying a role — check
   *  `signature-no-role`), but they place a signature picture, so they read as "signature". */
  public roledTypeLabel(row: DescribeRow): string {
    return row.role === 'inspectorSignature' ||
      row.role === 'supervisorSignature'
      ? 'Signature'
      : fieldTypeLabel(row.type);
  }

  /**
   * the header roles offered in a given row's Role select: every role NOT already
   * assigned to ANOTHER header field, PLUS this row's own current role (so it stays shown
   * and selectable). Role uniqueness is already enforced on change (onRoleChange), but
   * hiding taken roles up front keeps the dropdown honest — an author never picks a role
   * that would silently steal it from another field. A METHOD (not a computed) so it
   * reflects in-place ngModel role edits on every CD pass, matching the other row-derived
   * lists (zoneless-safe: the row state IS the source, no post-await signal write).
   */
  public availableHeaderRoleOptions(
    row: DescribeRow,
  ): { value: FieldRole; label: string }[] {
    const takenElsewhere = new Set(
      this.headerRows()
        .filter((r) => r !== row)
        .map((r) => r.role)
        .filter((role): role is FieldRole => role !== ''),
    );
    return HEADER_ROLE_OPTIONS.filter(
      (opt) => opt.value === row.role || !takenElsewhere.has(opt.value),
    );
  }

  public onSelectAllSerial(checked: boolean): void {
    for (const r of this.serialCandidateRows()) r.serial = checked;
    this.clearSubmitFeedback();
  }

  /** Bulk-set Type across the included serial rows (skips the roled marker — its type is
   *  forced). */
  public applyBulkType(): void {
    for (const r of this.serialRows()) {
      if (r.role) continue;
      r.type = this.bulkType;
    }
    this.clearSubmitFeedback();
  }

  /** Bulk-set Section across the included serial rows (skips the roled marker). */
  public applyBulkSection(): void {
    const section = this.bulkSection.trim();
    for (const r of this.serialRows()) {
      if (r.role) continue;
      r.section = section;
    }
    this.clearSubmitFeedback();
  }

  /** Token → data key: strip the `{{ }}`, matching the server builder's `strip`. */
  private stripToken(token: string): string {
    return token.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '');
  }

  // ---------------------------------------------------------------------------
  // Per-step validity — ONE source of truth (gates "Next"; `submit()` reuses these).
  // ---------------------------------------------------------------------------

  /** The mandatory header roles; each must be mapped to an included header field. */
  private readonly mandatoryHeaderRoles: FieldRole[] = HEADER_ROLE_OPTIONS.map(
    (o) => o.value,
  );

  /** Header roles not yet assigned; empty means all are mapped. */
  public missingHeaderRoles(): FieldRole[] {
    const assigned = new Set(
      this.headerRows()
        .map((r) => r.role)
        .filter((role): role is FieldRole => role !== ''),
    );
    return this.mandatoryHeaderRoles.filter((role) => !assigned.has(role));
  }

  /** Labels of the unassigned roles, for the warning and the submit message. */
  public missingHeaderRoleLabels(): string {
    return this.missingHeaderRoles()
      .map(
        (role) =>
          HEADER_ROLE_OPTIONS.find((o) => o.value === role)?.label ?? role,
      )
      .join(', ');
  }

  /** Every included header field needs a label. Missing roles only block Save, not navigation. */
  public headerStepValid(): boolean {
    return this.headerRows().every(
      (r) =>
        !!r.label.trim() && !this.needsTool(r) && !this.needsSignatureTags(r),
    );
  }

  /** A "List of tools" token that has no equipment chosen yet. */
  public needsTool(row: DescribeRow): boolean {
    return row.type === 'object-list' && !row.tool?.trim();
  }

  /** Serial step: at least one included serial field, each with a label, and EXACTLY one
   *  `serialNumber` marker among them. */
  public serialStepValid(): boolean {
    const serial = this.serialRows();
    if (serial.length === 0) return false;
    if (!serial.every((r) => !!r.label.trim())) return false;
    return serial.filter((r) => r.role === 'serialNumber').length === 1;
  }

  // ---------------------------------------------------------------------------
  // Statistics step (ADR-0015) — one rule per `statistic` metadata field.
  // ---------------------------------------------------------------------------

  /** Rule drafts keyed by the statistic field's key (its token without braces). */
  private readonly statDrafts = new Map<string, StatisticDraft>();

  /** The metadata fields of type `statistic` — one rule is defined for each. */
  public statisticRows(): DescribeRow[] {
    return this.headerRows().filter((r) => r.type === 'statistic');
  }

  /** The rule draft for a statistic field (created empty on first use). */
  public draftFor(row: DescribeRow): StatisticDraft {
    const key = this.stripToken(row.token);
    let draft = this.statDrafts.get(key);
    if (!draft) {
      draft = emptyDraft();
      this.statDrafts.set(key, draft);
    }
    return draft;
  }

  /** The serial fields a rule may read: every included serial field except the serial
   *  number itself and the types that carry no comparable value. */
  public statFields(): StatFieldInfo[] {
    return this.serialRows()
      .filter(
        (r) =>
          r.role !== 'serialNumber' &&
          r.type !== 'signature' &&
          r.type !== 'object-list' &&
          r.type !== 'image' &&
          r.type !== 'statistic',
      )
      .map((r) => ({
        key: this.stripToken(r.token),
        label: r.label.trim() || r.token,
        type: r.type,
        options: r.optionsText
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      }));
  }

  public numberFields(): StatFieldInfo[] {
    return this.statFields().filter((f) => f.type === 'number');
  }

  public needsNumberField(draft: StatisticDraft): boolean {
    return NUMERIC_AGGREGATE_VALUES.includes(draft.aggregate);
  }

  public addCondition(draft: StatisticDraft): void {
    draft.conditions.push(newCondition(this.statFields()[0]));
    this.clearSubmitFeedback();
  }

  public removeCondition(draft: StatisticDraft, index: number): void {
    draft.conditions.splice(index, 1);
    this.clearSubmitFeedback();
  }

  public fieldInfo(key: string): StatFieldInfo | undefined {
    return this.statFields().find((f) => f.key === key);
  }

  /** The native input that fits the tested field: number, date picker, or plain text. */
  public valueInputType(cond: ConditionDraft): 'number' | 'date' | 'text' {
    const type = this.fieldInfo(cond.field)?.type;
    return type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
  }

  public opsForCondition(cond: ConditionDraft): ConditionOp[] {
    return opsFor(this.fieldInfo(cond.field)?.type ?? 'text');
  }

  /** Picking another field resets the rest of the condition — the old operator/value may not
   *  fit the new field's type. */
  public onConditionFieldChange(cond: ConditionDraft): void {
    const fresh = newCondition(this.fieldInfo(cond.field));
    Object.assign(cond, fresh, { field: cond.field });
    this.clearSubmitFeedback();
  }

  public onConditionOpChange(cond: ConditionDraft): void {
    if (!canCompareToField(cond.op)) cond.rhs = 'value';
    if (isUnary(cond.op) || cond.op === 'in') {
      cond.value = '';
      cond.valueField = '';
    }
    if (cond.op !== 'in') cond.values = [];
    this.clearSubmitFeedback();
  }

  public isUnaryOp(op: string): boolean {
    return isUnary(op);
  }

  public canCompareField(cond: ConditionDraft): boolean {
    return (
      canCompareToField(cond.op) &&
      compareFieldChoices(cond, this.statFields()).length > 0
    );
  }

  public compareChoices(cond: ConditionDraft): StatFieldInfo[] {
    return compareFieldChoices(cond, this.statFields());
  }

  public toggleConditionValue(cond: ConditionDraft, option: string): void {
    cond.values = cond.values.includes(option)
      ? cond.values.filter((v) => v !== option)
      : [...cond.values, option];
    this.clearSubmitFeedback();
  }

  /** Statistics step: every statistic has a complete rule over fields that still exist. */
  public statisticsStepValid(): boolean {
    const fields = this.statFields();
    return this.statisticRows().every((r) =>
      draftComplete(this.draftFor(r), fields),
    );
  }

  /** Follow-up step: when on, at least one condition, each complete over fields that still
   *  exist. Off -> nothing to check. */
  public followUpStepValid(): boolean {
    if (!this.reworkEnabled) return true;
    return (
      this.reworkDraft.conditions.length > 0 &&
      draftComplete(this.reworkDraft, this.statFields())
    );
  }

  /** The follow-up trigger in words ("where EMI is FAIL OR Wall is less than 8"). */
  public followUpSummary(): string {
    return describeDraft(this.reworkDraft, this.statFields()).replace(
      /^.*?: /,
      '',
    );
  }

  /** Turning the follow-up on starts with one blank condition, so the author lands on
   *  something to fill in rather than an empty list. */
  public onFollowUpToggled(): void {
    if (this.reworkEnabled && this.reworkDraft.conditions.length === 0) {
      this.addCondition(this.reworkDraft);
    }
    this.clearSubmitFeedback();
  }

  /** Plain-English summary of one statistic's rule, for the Review recap. */
  public statisticSummary(row: DescribeRow): string {
    return describeDraft(this.draftFor(row), this.statFields());
  }

  public stepValid(key: WizardStepKey): boolean {
    switch (key) {
      case 'detect':
        return true;
      case 'header':
        return this.headerStepValid();
      case 'serial':
        return this.serialStepValid();
      case 'statistics':
        return this.statisticsStepValid();
      case 'followup':
        return this.followUpStepValid();
      case 'review':
        return this.canSave();
    }
  }

  public canGoNext(): boolean {
    return this.stepValid(this.activeStep().key);
  }

  public next(): void {
    if (!this.canGoNext()) return;
    if (this.currentStep() < this.steps().length - 1) {
      this.currentStep.update((s) => s + 1);
      this.onStepEntered();
    }
  }

  public prev(): void {
    if (this.currentStep() > 0) {
      this.currentStep.update((s) => s - 1);
      this.onStepEntered();
    }
  }

  /** Per-step entry hook. Landing on Serial re-homes the serialNumber marker default onto
   *  the first still-unclaimed serial field (unless the author has taken it over); every
   *  step entry also returns the page to the top so a new (often taller) step opens scrolled
   *  to its start rather than inheriting the previous step's offset. */
  private onStepEntered(): void {
    if (this.activeStep().key === 'serial') {
      this.ensureSerialMarkerDefault();
    }
    this.scrollWizardToTop();
  }

  /**
   * Return the page to the top on a step change (and on a submit failure, so the top-pinned
   * error is in view). The bounded inner `#stepBody` frame is gone — the wizard flows in
   * normal document flow and the shell's `<main id="main-content">` owns the scroll — so we
   * reset the nearest scrollable ANCESTOR of this component (that `main`), not an inner
   * element or `window`. Scheduled as POST-RENDER work (`afterNextRender`): the step swap is
   * signal-driven, so the new step's content only exists after the scheduler re-renders —
   * resetting scrollTop in that after-render hook lands on the fresh content and does not
   * fight the zoneless change-detection pass. The bound injector lets us call it from a plain
   * event handler (outside the constructor's injection context).
   */
  private scrollWizardToTop(): void {
    afterNextRender(
      () => {
        const el = this.scrollParent(this.host.nativeElement);
        if (el) el.scrollTop = 0;
      },
      { injector: this.injector },
    );
  }

  /** Walk up from `node` to the first ancestor that actually scrolls vertically (the shell's
   *  `main`), or null if none is found (e.g. an isolated test render with no scroll host). */
  private scrollParent(node: HTMLElement): HTMLElement | null {
    let cur = node.parentElement;
    while (cur) {
      const overflowY = getComputedStyle(cur).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  /** The client-side minimum for Save: the step checks plus all header roles. */
  public canSave(): boolean {
    return (
      this.headerStepValid() &&
      this.serialStepValid() &&
      this.statisticsStepValid() &&
      this.followUpStepValid() &&
      this.missingHeaderRoles().length === 0
    );
  }

  private toField(row: DescribeRow, scope: 'header' | 'item'): OpsTokenField {
    const field: OpsTokenField = {
      token: row.token,
      label: row.label.trim(),
      type: row.type,
      required: this.isCustomerSignature(row) ? false : row.required,
      scope,
    };
    if (row.role) {
      field.role = row.role;
    }
    if (scope === 'header' && row.type === 'signature' && row.signer) {
      field.signer = row.signer;
      field.signerNameToken = row.signerNameToken;
      field.signDateToken = row.signDateToken;
    }
    if (scope === 'header' && row.type === 'object-list' && row.tool?.trim()) {
      field.tool = row.tool.trim();
    }
    // Section only on plain (non-roled) serial fields — the marker has no section.
    if (scope === 'item' && !row.role && row.section.trim()) {
      field.section = row.section.trim();
    }
    if (row.type === 'select') {
      field.options = row.optionsText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    return field;
  }

  /** Assemble the request body from the current form state. Pure. */
  public buildDto(): DefineTemplateDto {
    const fields: OpsTokenField[] = [
      ...this.headerRows().map((r) => this.toField(r, 'header')),
      ...this.serialRows().map((r) => this.toField(r, 'item')),
    ];

    const marker = this.serialMarkerRow();
    const dto: DefineTemplateDto = {
      fields,
      // Always a serial region now. `id` is an internal constant (the API ignores it);
      // `marker` is the `serialNumber`-roled token — the serial's own token → `rowSerial`.
      region: {
        id: REGION_ID,
        marker: marker ? marker.token : '',
      },
    };
    if (this.singleSerial && dto.region) {
      dto.region.singleSerial = true;
    }
    if (this.displayName.trim()) {
      dto.displayName = this.displayName.trim();
    }
    const statRows = this.statisticRows();
    if (statRows.length > 0) {
      dto.statistics = statRows.map((r) =>
        ruleFromDraft(this.stripToken(r.token), this.draftFor(r)),
      );
    }
    if (this.reworkEnabled) {
      const trigger = ruleFromDraft('', this.reworkDraft);
      dto.reworkRule = {
        combinator: trigger.combinator,
        conditions: trigger.conditions,
        childType: this.reworkChildType,
      };
      // Always suffixed: a bare suffix would give the child the parent's exact number.
      dto.reworkRule.reportNumberSuffix =
        this.reworkSuffix.trim() || `_${this.reworkChildType.toLowerCase()}`;
    }
    return dto;
  }

  public async submit(): Promise<void> {
    // a defined template is read-only: no save path exists in this mode. Defence in
    // depth behind the hidden nav (and the server's own PUT guard); re-shaping a form means
    // uploading a new template, not re-defining this one.
    if (this.readOnly()) return;

    this.clearSubmitFeedback();
    this.success.set(false);

    // Final client-side guard — REUSES the per-step predicates (not a reimplementation of
    // the server gate) with granular messages.
    if (!this.serialStepValid()) {
      const serial = this.serialRows();
      this.submitError.set(
        serial.length === 0
          ? 'Include at least one serial field before saving.'
          : serial.filter((r) => r.role === 'serialNumber').length !== 1
            ? 'Mark exactly one serial field as the Serial Number.'
            : 'Every included serial field needs a label.',
      );
      this.scrollWizardToTop();
      return;
    }
    if (!this.headerStepValid()) {
      this.submitError.set(
        this.headerRows().some((r) => !r.label.trim())
          ? 'Every included metadata field needs a label.'
          : "Every customer signature needs a tag for the customer's name and one for the sign date.",
      );
      this.scrollWizardToTop();
      return;
    }
    if (this.missingHeaderRoles().length > 0) {
      this.submitError.set(
        `Assign every system role before saving. Unassigned: ${this.missingHeaderRoleLabels()}.`,
      );
      this.scrollWizardToTop();
      return;
    }

    await this.persist();
  }

  /** The actual persist. Assumes the client-side validity guards have already passed. */
  private async persist(): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await this.templatesService.defineTemplate(
        this.templateId,
        this.buildDto(),
      );
      this.success.set(true);
      // Save landed — leave the wizard for the templates list and carry the confirmation
      // there as a toast (app-level, survives the navigation), rather than stranding the
      // author on the Review step behind an inline banner.
      this.toast.showSuccess(
        'Template form saved. It can now be used for reports.',
        'Saved',
      );
      await this.navigateToList();
    } catch (e: unknown) {
      const body = (e as { error?: { check?: string; message?: string } })
        ?.error;
      this.failedCheck.set(body?.check ?? '');
      this.submitError.set(
        this.errorMessage(e, 'Failed to save the definition.'),
      );
      this.scrollWizardToTop();
    } finally {
      this.isSubmitting.set(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Draft: leave the wizard and resume later, without validating anything.
  // ---------------------------------------------------------------------------

  /** Everything the author has entered, as plain JSON. The API stores it opaquely. */
  public snapshotDraft(): WizardDraft {
    return {
      v: 1,
      step: this.currentStep(),
      rows: this.rows().map((r) => ({ ...r })),
      displayName: this.displayName,
      singleSerial: this.singleSerial,
      reworkEnabled: this.reworkEnabled,
      reworkDraft: JSON.parse(JSON.stringify(this.reworkDraft)),
      reworkChildType: this.reworkChildType,
      reworkSuffix: this.reworkSuffix,
      statDrafts: [...this.statDrafts.entries()].map(([k, d]) => [
        k,
        JSON.parse(JSON.stringify(d)),
      ]),
      markerTouched: this.markerTouched,
    };
  }

  /**
   * Restore a saved snapshot onto the freshly-extracted rows. Rows are matched by token, so
   * a snapshot can never add a field the workbook lacks, and tokens it does not know keep
   * their defaults. A snapshot that is not ours (wrong version, wrong shape) is ignored.
   */
  private applyDraft(data: unknown): boolean {
    const d = data as Partial<WizardDraft> | null;
    if (!d || d.v !== 1 || !Array.isArray(d.rows)) return false;
    const saved = new Map(
      d.rows
        .filter((r): r is DescribeRow => !!r && typeof r.token === 'string')
        .map((r) => [r.token, r]),
    );
    this.rows.set(
      this.rows().map((row) => {
        const s = saved.get(row.token);
        return s ? { ...row, ...s, cell: row.cell, row: row.row } : row;
      }),
    );
    this.displayName = typeof d.displayName === 'string' ? d.displayName : '';
    this.singleSerial = d.singleSerial === true;
    this.reworkEnabled = d.reworkEnabled === true;
    this.reworkDraft = d.reworkDraft ?? emptyDraft();
    this.reworkChildType = CHILD_REPORT_TYPES.includes(
      d.reworkChildType as ChildReportTypeChoice,
    )
      ? (d.reworkChildType as ChildReportTypeChoice)
      : 'REWORK';
    this.reworkSuffix =
      typeof d.reworkSuffix === 'string' ? d.reworkSuffix : '';
    this.statDrafts.clear();
    for (const entry of d.statDrafts ?? []) {
      if (Array.isArray(entry) && typeof entry[0] === 'string') {
        this.statDrafts.set(entry[0], entry[1]);
      }
    }
    this.markerTouched = d.markerTouched === true;
    const last = this.steps().length - 1;
    this.currentStep.set(
      Math.min(Math.max(Number(d.step) || 0, 0), Math.max(last, 0)),
    );
    return true;
  }

  /** Save the work in progress and stay here. No validation: that is what Save Definition
   *  is for, and the template stays unusable until it passes. */
  public async saveDraft(): Promise<void> {
    if (this.readOnly() || this.isSavingDraft()) return;
    this.isSavingDraft.set(true);
    try {
      const savedAt = await this.templatesService.saveDraft(
        this.templateId,
        this.snapshotDraft(),
      );
      this.draftSavedAt.set(savedAt);
      this.toast.showSuccess(
        'Draft saved. Come back any time to finish it.',
        'Draft',
      );
    } catch (e: unknown) {
      this.submitError.set(this.errorMessage(e, 'Could not save the draft.'));
      this.scrollWizardToTop();
    } finally {
      this.isSavingDraft.set(false);
    }
  }

  /** Throw the saved draft away and start the form again from the workbook. */
  public async discardDraft(): Promise<void> {
    const ok = await this.confirmService.confirm({
      title: 'Discard this draft?',
      message:
        'Your saved work on this form is deleted and the wizard starts over.',
      confirmLabel: 'Discard',
    });
    if (!ok) return;
    try {
      await this.templatesService.discardDraft(this.templateId);
      this.currentStep.set(0);
      this.statDrafts.clear();
      this.displayName = '';
      this.singleSerial = false;
      this.reworkEnabled = false;
      this.reworkDraft = emptyDraft();
      this.reworkSuffix = '';
      await this.load();
    } catch (e: unknown) {
      this.submitError.set(
        this.errorMessage(e, 'Could not discard the draft.'),
      );
      this.scrollWizardToTop();
    }
  }

  public backToList(): void {
    void this.navigateToList();
  }

  // Relative to the role area this page is mounted under (/admin or /supervisor):
  // Relative '..' navigation proved unreliable for this multi-segment route, so go absolute:
  // the first URL segment is the role area, and its templates list sits directly under it.
  private navigateToList(): Promise<boolean> {
    const [path = ''] = this.router.url.split(/[?#]/);
    const area = path.split('/').filter(Boolean)[0];
    return this.router.navigate(['/', area, 'templates']);
  }

  private errorMessage(e: unknown, fallback: string): string {
    const err = e as { error?: { message?: string }; message?: string };
    return err?.error?.message || err?.message || fallback;
  }
}
