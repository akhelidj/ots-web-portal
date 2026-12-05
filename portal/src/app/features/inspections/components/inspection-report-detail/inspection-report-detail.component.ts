import { ReportLifecycleRailComponent } from '@portal/features/inspections/components/report-lifecycle-rail/report-lifecycle-rail.component';
import {
  Component,
  inject,
  OnInit,
  AfterViewInit,
  OnDestroy,
  ChangeDetectorRef,
  signal,
  computed,
  effect,
  Injector,
  ViewChild,
  ElementRef,
  HostListener,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { CommonModule, formatDate } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';

import {
  HttpClient,
  HttpResponse,
  HttpErrorResponse,
} from '@angular/common/http';
import { UserPreferencesService } from '@portal/core/services/user-preferences.service';
import { InspectionReportsService } from '@portal/features/inspections/services/inspection-reports.service';
import { ReportDeleteFlowService } from '@portal/features/inspections/services/report-delete-flow.service';
import { AppRoutes } from '@portal/core/navigation/constants/routes.constants';
import {
  ExportSplitButtonComponent,
  ExportFormat,
} from '@portal/shared/components/export-split-button/export-split-button.component';
import { ConfirmService } from '@portal/shared/confirm/confirm.service';
import {
  APP_ROLES,
  AppRole,
  ReportStatus,
  REPORT_STATUSES,
  CHILD_REPORT_TYPES,
  BATCH_STATUSES,
  SERIAL_STATUSES,
  SYNC_STATES,
  SyncState,
  ENTITY_TYPES,
} from '@portal/core/constants/app.constants';
import { ChildReportsService } from '@portal/features/inspections/services/child-reports.service';
import {
  ReportSignatureField,
  ReportSignatureStates,
} from '@portal/features/inspections/services/report-signatures.service';
import { ReportSignaturesPanelComponent } from '@portal/features/inspections/components/report-signatures-panel/report-signatures-panel.component';
import {
  describeSignaturePending,
  readSignaturePending,
} from '@portal/features/inspections/services/signature-pending.util';
import { environment } from '@app-env/environment';
import { SessionService } from '@portal/core/auth/services/session.service';
import {
  LocalInspectionReport,
  LocalSerialNumber,
  ReportStatistic,
  LocalTransitionLog,
  LocalChildReport,
  LocalInspectionApprovalBatch,
} from '@portal/core/offline/models/types';
import {
  ReportValidationService,
  ValidationResult,
} from '@portal/core/validation/services/report-validation.service';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import {
  getInspectionReportUiState,
  InspectionReportUiState,
} from '@portal/core/ui-policy/inspection-report-ui-policy';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';
import { UserLocalRepo } from '@portal/core/offline/repos/user-local.repo';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { ApprovalBatchLocalRepo } from '@portal/core/offline/repos/approval-batch-local.repo';
import { BatchSerialNumberLocalRepo } from '@portal/core/offline/repos/batch-serial-number-local.repo';
import { SerialInspectionReactiveFormComponent } from '@portal/features/inspections/components/serial-inspection-reactive-form/serial-inspection-reactive-form.component';
import {
  TemplateFormDefinition,
  definitionToFormSchema,
  resolveDisposition,
  SystemRoleValues,
} from '@portal/core/schemas/definition-to-form-schema';
import { computeStatistics } from '@portal/features/inspections/statistics/computed-statistics';
import { SectionSchema } from '@portal/core/schemas/drill-pipe-v1.schema';
import { eventLabel } from '@portal/features/metrics/report-timeline';
import { InspectionReportHeaderComponent } from './sections/inspection-report-header/inspection-report-header.component';
import { InspectionReportHeaderFieldsComponent } from './sections/inspection-report-header-fields/inspection-report-header-fields.component';
import { InspectionReportHeaderEditComponent } from './sections/inspection-report-header-fields/inspection-report-header-edit.component';
import { InspectionReportBannersComponent } from './sections/inspection-report-banners/inspection-report-banners.component';
import { InspectionReportTransitionActionComponent } from './sections/inspection-report-transition-bar/inspection-report-transition-bar.component';
import { ReportStatisticsComponent } from './sections/report-statistics/report-statistics.component';
import { ReportAttachmentsComponent } from '../report-attachments/report-attachments.component';
import { InspectionReportReworkStatusComponent } from './sections/inspection-report-rework-status/inspection-report-rework-status.component';
import { InspectionReportAddSerialPanelComponent } from './sections/inspection-report-add-serial-panel/inspection-report-add-serial-panel.component';
import { InspectionReportApprovalBatchesComponent } from './sections/inspection-report-approval-batches/inspection-report-approval-batches.component';
import { InspectionReportTransitionHistoryComponent } from './sections/inspection-report-transition-history/inspection-report-transition-history.component';
import { InspectionReportSerialsTableComponent } from './sections/inspection-report-serials-table/inspection-report-serials-table.component';
import { CustomerSerialsTableComponent } from './sections/customer-serials-table/customer-serials-table.component';
import { BadgeSeverity } from '@portal/shared/components/status-badge/status-badge.component';

/** The customer app frame's views — one per sidebar entry, one shown at a time. */
export type CustomerView =
  | 'overview'
  | 'specs'
  | 'findings'
  | 'serials'
  | 'children'
  | 'documents'
  | 'history';

export interface CustomerNavItem {
  view: CustomerView;
  label: string;
  count?: number;
  /** Singular noun for the pane's count line ("3 serials"). */
  unit?: string;
}

const CUSTOMER_VIEWS: readonly CustomerView[] = [
  'overview',
  'specs',
  'findings',
  'serials',
  'children',
  'documents',
  'history',
];

const INSPECTOR_WIDTH_KEY = 'ots_cx_inspector_width';
const INSPECTOR_MIN_WIDTH = 352;
const INSPECTOR_DEFAULT_WIDTH = 440;

/** Report statuses before any inspection work exists (see `inspectionStarted`). */
const PRE_INSPECTION_STATUSES: readonly string[] = [
  REPORT_STATUSES.DRAFT,
  REPORT_STATUSES.RECEIVED,
  REPORT_STATUSES.READY_FOR_CLEANING,
  REPORT_STATUSES.READY_FOR_INSPECTION,
];

@Component({
  selector: 'app-inspection-report-detail',
  standalone: true,
  imports: [
    ExportSplitButtonComponent,
    ReportLifecycleRailComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    SerialInspectionReactiveFormComponent,
    InspectionReportHeaderComponent,
    InspectionReportBannersComponent,
    InspectionReportTransitionActionComponent,
    ReportStatisticsComponent,
    ReportAttachmentsComponent,
    InspectionReportReworkStatusComponent,
    InspectionReportAddSerialPanelComponent,
    InspectionReportApprovalBatchesComponent,
    InspectionReportTransitionHistoryComponent,
    InspectionReportSerialsTableComponent,
    CustomerSerialsTableComponent,
    InspectionReportHeaderFieldsComponent,
    InspectionReportHeaderEditComponent,
    ReportSignaturesPanelComponent,
  ],
  templateUrl: './inspection-report-detail.component.html',
})
export class InspectionReportDetailComponent
  implements OnInit, AfterViewInit, OnDestroy
{
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private irService = inject(InspectionReportsService);
  private confirmService = inject(ConfirmService);
  private deleteFlow = inject(ReportDeleteFlowService);
  private crService = inject(ChildReportsService);
  private http = inject(HttpClient);
  private session = inject(SessionService);
  private validationService = inject(ReportValidationService);
  private outboxRepo = inject(OutboxLocalRepo);
  private connectivity = inject(ConnectivityService);
  private userRepo = inject(UserLocalRepo);
  private customerRepo = inject(CustomerLocalRepo);
  private approvalBatchRepo = inject(ApprovalBatchLocalRepo);
  private batchSnRepo = inject(BatchSerialNumberLocalRepo);
  private cdr = inject(ChangeDetectorRef);
  private injector = inject(Injector);
  public prefs = inject(UserPreferencesService);

  // Focusable validation error-summary target (moved focus after a failed transition).
  @ViewChild('validationSummary')
  validationSummaryRef?: ElementRef<HTMLElement>;

  public reportId = '';
  public report = signal<LocalInspectionReport | null>(null);

  /**
   * Typed accessor for the inspection form's `[definition]` binding. The stored
   * `definitionJson` is `unknown | null` on LocalInspectionReport; the form input is
   * `TemplateFormDefinition | null`. Cast here rather than widening the input, keeping
   * the input's type honest. Null (pre-cutover) → the form's legacy hardcoded schema.
   */
  public get reportDefinition(): TemplateFormDefinition | null {
    return (this.report()?.definitionJson ??
      null) as TemplateFormDefinition | null;
  }

  /**
   * The report's item-scope form sections, built from the template definition by the
   * SAME adapter the serial drawer form consumes (`definitionToFormSchema`, default
   * item scope). Drives the serials matrix's group bands, column headers, and cells —
   * so the table and the drawer form agree by construction, for ANY template. A
   * `computed` so the reference is stable across change-detection and only rebuilds
   * when `report()` changes. No/malformed definition → `[]` (identity columns only).
   */
  public itemFormSections = computed<SectionSchema[]>(() => {
    const def = this.reportDefinition;
    if (!def) return [];
    try {
      return definitionToFormSchema(def).sections;
    } catch {
      return [];
    }
  });

  /**
   * The effective header view — the report row with its generic `headerData`
   * overlaid on the legacy named columns (headerData wins), mirroring the
   * export-time snapshot overlay (`assembleSnapshotHeader`). Both the read-only and
   * edit header components read header-scope VALUES by field key from this, so a
   * generic edit shows through immediately after refresh. Phase D step 2.
   *
   * A `computed` (not a getter) so the reference is STABLE across change-detection
   * cycles and only changes when `report()` does. The edit component rebuilds its
   * reactive form whenever its `[data]` input reference changes; a fresh object per
   * CD would wipe in-progress keystrokes, so a stable ref is load-bearing.
   */
  public reportHeaderView = computed<Record<string, unknown>>(() => {
    const r = this.report();
    if (!r) return {};
    const generic =
      r.headerData && typeof r.headerData === 'object'
        ? (r.headerData as Record<string, unknown>)
        : {};
    return { ...(r as unknown as Record<string, unknown>), ...generic };
  });
  public serials = signal<LocalSerialNumber[]>([]);
  public transitionLogs = signal<LocalTransitionLog[]>([]);
  public enrichedTransitionLogs = signal<
    (LocalTransitionLog & { userName?: string })[]
  >([]);
  public childReports = signal<LocalChildReport[]>([]);
  public approvalBatches = signal<
    {
      batch: LocalInspectionApprovalBatch;
      serials: (LocalSerialNumber & { batchStatus?: string })[];
      submittedByName?: string;
      reviewedByName?: string;
    }[]
  >([]);

  public formBulkSerials = '';
  public formReason = '';
  public formError = '';
  public editingSnId: string | null = null;
  public editingSnValue = '';
  public activeHistorySn = signal<LocalSerialNumber | null>(null);
  public isPublishingReport = signal(false);

  public selectedForApproval = signal<Set<string>>(new Set());
  public selectedInBatch = signal<Set<string>>(new Set());
  public isSubmittingBatch = false;

  public activeActionBatchId = signal<string | null>(null);
  public returnNotes = '';
  public isActioningBatch = false;

  // Expose constants to template
  public readonly APP_ROLES = APP_ROLES;
  public readonly REPORT_STATUSES = REPORT_STATUSES;
  public readonly CHILD_REPORT_TYPES = CHILD_REPORT_TYPES;
  public readonly BATCH_STATUSES = BATCH_STATUSES;
  public readonly SERIAL_STATUSES = SERIAL_STATUSES;
  public readonly SYNC_STATES = SYNC_STATES;
  public batchError = '';
  public activeTab = signal<
    'summary' | 'serials' | 'approvals' | 'specs' | 'history'
  >('summary');
  public isMobileTabletViewport = signal(window.innerWidth < 1024);
  public headerPastThreshold = signal(false);
  public headerCondenseProgress = signal(0);
  public shellScrollbarWidth = signal(0);
  public isHeaderCondensed = computed(
    () => this.isMobileTabletViewport() && this.headerPastThreshold(),
  );

  private shellScrollEl: HTMLElement | null = null;
  private readonly onShellScrollBound = () => this.onShellScroll();

  public isCompactMode = computed(() => this.prefs.preferences().compactMode);
  public hasSubmittedBatches = computed(() => {
    return this.approvalBatches().length > 0;
  });
  public hasPendingApprovals = computed(() => {
    return this.approvalBatches().some(
      (batch) => batch.batch.status === BATCH_STATUSES.SUBMITTED,
    );
  });
  public allBatchesApproved = computed(() => {
    const batches = this.approvalBatches();
    return (
      batches.length > 0 &&
      batches.every((batch) => batch.batch.status === BATCH_STATUSES.APPROVED)
    );
  });
  /** The auto-generated rework child report (or null). The Rework Status card reads its
   *  serials directly — the authoritative "what's in rework" — rather than re-deriving from
   *  client-side dispositions, which can diverge from what the server's rule actually matched. */
  public reworkChildReport = computed(
    () =>
      this.childReports().find(
        (report) => report.type === CHILD_REPORT_TYPES.REWORK,
      ) ?? null,
  );

  /** Customer view: child reports (rework / scrap / hold) that actually hold serials. */
  public customerChildReports = computed(() =>
    this.childReports().filter((c) => (c.serialNumbers?.length ?? 0) > 0),
  );

  public childTypeLabel(type: string): string {
    return type.charAt(0) + type.slice(1).toLowerCase();
  }

  /** A child's number always carries its suffix (`<parent>_<type>` when none was stored). */
  public childDisplayNumber(c: {
    id: string;
    type: string;
    reportNumber?: string | null;
  }): string {
    const parentNumber = this.report()?.reportNumber?.trim() ?? '';
    const own = c.reportNumber?.trim() ?? '';
    if (own && own !== parentNumber) return own;
    if (parentNumber) return `${parentNumber}_${c.type.toLowerCase()}`;
    return c.id.substring(0, 8).toUpperCase();
  }

  public childStatusLabel(status: string): string {
    return status.replace(/_/g, ' ');
  }

  /**
   * True when this report's stored definition carries an authored rework rule — a
   * `rules[]` entry whose `then.action === 'upsertChildReport'`. The manual "Generate
   * Child Report" button is surfaced off THIS (not off client-side REWORK dispositions),
   * because the SERVER's ReworkRulesInterpreter evaluates the rule on demand against every
   * serial when the button POSTs `/child-reports/sync-rework`. Gating the button on serials
   * the client already sees as REWORK wrongly hid it whenever the trigger disposition was
   * anything else, or before the classifier had bucketed the rows (#8a). The definition is
   * read RAW from `definitionJson` — `TemplateFormDefinition` (the typed form view) drops
   * `rules`, which lives only on the stored shape. Stays manual: this only decides
   * visibility, never fires the rule.
   */
  public hasReworkRuleConfigured = computed(() => {
    const def = this.report()?.definitionJson as
      { rules?: unknown[] } | null | undefined;
    const rules = def?.rules;
    if (!Array.isArray(rules)) return false;
    return rules.some((rule) => {
      const then = (rule as { then?: { action?: unknown } } | null)?.then;
      return then?.action === 'upsertChildReport';
    });
  });

  // Static tab attention badges (no animation). Same conditions the old pulse used,
  // minus any persisted per-tab dismissal (localStorage pulse prefs are no longer read).
  public serialsUninspectedCount = computed(
    () =>
      this.serials().filter(
        (sn) => sn.approvalStatus === SERIAL_STATUSES.NOT_INSPECTED,
      ).length,
  );
  public pendingApprovalCount = computed(
    () =>
      this.approvalBatches().filter(
        (batch) => batch.batch.status === BATCH_STATUSES.SUBMITTED,
      ).length,
  );

  // Search Filter Signals
  public snSearchQuery = signal('');
  public filteredSerials = computed(() => {
    const query = this.snSearchQuery().trim().toLowerCase();
    const serials = this.serials();
    const baseList = !query
      ? serials
      : serials.filter((sn) => sn.value.toLowerCase().includes(query));

    // Sort by value (serial number) alphanumeric
    return baseList.sort((a, b) =>
      a.value.localeCompare(b.value, undefined, {
        numeric: true,
        sensitivity: 'base',
      }),
    );
  });

  // The standalone global-comment editor's model. The rest of the header-scope
  // `form*` scaffold (grade/nomWT/equipment/…) was retired in Phase D step 2 —
  // header editing is now the generic definition-driven `header-edit` component
  // writing a single `headerData` map (see `onSaveHeader`).
  public formGlobalComment = '';

  public isEditingMeta = signal<boolean>(false);
  public isEditingGlobalComment = signal<boolean>(false);
  // Restored workflow modal — a signal (not the old plain field) so a reopen after an
  // await re-renders under zoneless change detection.
  public isWorkflowModalOpen = signal<boolean>(false);

  ngAfterViewInit(): void {
    this.setupShellScrollTracking();
  }

  ngOnDestroy(): void {
    if (this.shellScrollEl) {
      this.shellScrollEl.removeEventListener('scroll', this.onShellScrollBound);
    }
  }

  @HostListener('window:resize')
  public onViewportResize(): void {
    const isMobileTablet = window.innerWidth < 1024;
    this.isMobileTabletViewport.set(isMobileTablet);

    if (!isMobileTablet) {
      this.headerPastThreshold.set(false);
      return;
    }

    this.onShellScroll();
  }

  private setupShellScrollTracking(): void {
    if (this.shellScrollEl) {
      this.shellScrollEl.removeEventListener('scroll', this.onShellScrollBound);
    }

    this.shellScrollEl = document.getElementById('main-content');
    if (!this.shellScrollEl) {
      return;
    }

    this.shellScrollEl.addEventListener('scroll', this.onShellScrollBound, {
      passive: true,
    });
    this.onShellScroll();
  }

  private onShellScroll(): void {
    if (!this.isMobileTabletViewport() || !this.shellScrollEl) {
      this.headerPastThreshold.set(false);
      this.headerCondenseProgress.set(0);
      return;
    }

    const scrollTop = this.shellScrollEl.scrollTop;
    // We delay the condense start until we actually hit the top of the viewport
    // On mobile, padding offset is ~40px. On tablet, ~56px.
    const start =
      this.isMobileTabletViewport() && window.innerWidth < 640 ? 40 : 56;
    const end = start + 50;
    const ratio = Math.max(0, Math.min(1, (scrollTop - start) / (end - start)));

    this.headerCondenseProgress.set(ratio);

    if (!this.headerPastThreshold() && scrollTop > start) {
      this.headerPastThreshold.set(true);
    } else if (this.headerPastThreshold() && scrollTop <= start - 10) {
      this.headerPastThreshold.set(false);
    }

    const scrollbarWidth = Math.max(
      0,
      this.shellScrollEl.offsetWidth - this.shellScrollEl.clientWidth,
    );
    this.shellScrollbarWidth.set(scrollbarWidth);
  }

  // The hardcoded drill-pipe METHOD_OPTIONS / EQUIPMENT_OPTIONS dropdown lists were
  // retired in Phase D step 2 with the `saveMeta` scaffold — the generic header
  // edit uses free-text `{ name, number }` rows (no per-template option lists).

  public uiState: InspectionReportUiState | null = null;
  public userRole = computed(
    () => (this.session.profile()?.role?.toUpperCase() as AppRole) || '',
  );
  public allowedTransitions: {
    toStatus: string;
    requiresReason: boolean;
    enabled: boolean;
    label?: string;
    disabledReason?: string;
  }[] = [];
  public selectedTransition: {
    toStatus: string;
    requiresReason: boolean;
    label?: string;
  } | null = null;

  public validationResult: ValidationResult | null = null;

  public isInspectorCapable = computed(() => {
    const role = this.userRole().toUpperCase();
    return (
      role === APP_ROLES.INSPECTOR ||
      role === APP_ROLES.SUPERVISOR ||
      role === APP_ROLES.ADMIN
    );
  });

  public canSubmitBatch = computed(() => {
    const role = this.userRole().toUpperCase();
    return (
      role === APP_ROLES.INSPECTOR ||
      role === APP_ROLES.ADMIN ||
      role === APP_ROLES.SUPERVISOR
    );
  });

  public inspectionProgress = computed(() => {
    const sns = this.serials();
    if (!sns || sns.length === 0) return { approved: 0, total: 0, percent: 0 };
    const approved = sns.filter(
      (sn) => sn.approvalStatus === SERIAL_STATUSES.APPROVED,
    ).length;
    return {
      approved,
      total: sns.length,
      percent: Math.round((approved / sns.length) * 100),
    };
  });

  public inspectedByName = 'N/A';
  public approvedByName = 'N/A';
  public customerAddress = 'N/A';
  public customerName = 'N/A';

  /**
   * Derived values for system-owned (roled) header fields — assembled from the SAME
   * inspectedByName/approvedByName/date derivation below (no second derivation) and
   * passed to the read-only header surfaces so a roled field renders its derived value,
   * a "System" badge, and a neutral pending state when not yet inspected/approved.
   */
  public systemRoleValues: SystemRoleValues = {};

  // Statistics (ADR-0015): COMPUTED from the report's serials by the template's statistic
  // rules, so they follow every serial edit. Statistics typed under ADR-0013 (free entry)
  // stay on reports that have them, as read-only history after the computed ones.
  // They only mean something once the inspection has started: before that (draft, received,
  // cleaning, ready for inspection) every serial is empty, so no computed figure is shown.
  public inspectionStarted = computed<boolean>(
    () => !PRE_INSPECTION_STATUSES.includes(this.report()?.status ?? ''),
  );

  public statistics = computed<ReportStatistic[]>(() => [
    ...(this.inspectionStarted()
      ? computeStatistics(
          this.report()?.definitionJson as TemplateFormDefinition | null,
          this.serials(),
          (this.report()?.headerData as Record<string, unknown> | null) ??
            undefined,
        )
      : []),
    ...(this.report()?.statistics ?? []),
  ]);

  /** A manual statistic is typed by whoever may edit the report's header. */
  public canEditManualStatistics(): boolean {
    return (
      this.isInspectorCapable() &&
      !!this.uiState?.actions?.['IR_EDIT_META']?.visible
    );
  }

  /** Save a manual statistic's typed value into the report's header data (merged). */
  public async onSaveManualStatistic(e: {
    field: string;
    value: string;
  }): Promise<void> {
    this.formError = '';
    try {
      const r = this.report();
      const merged: Record<string, unknown> = {
        ...(r?.headerData && typeof r.headerData === 'object'
          ? (r.headerData as Record<string, unknown>)
          : {}),
        [e.field]: e.value,
      };
      await this.irService.saveReportUpdates(this.reportId, {
        headerData: merged,
      });
      await this.refreshData();
    } catch (error) {
      this.formError =
        (error as Error).message || 'Failed to save the statistic.';
    }
  }

  // Serials modal — opened by clicking a statistic that lists serials.
  public activeStatistic = signal<ReportStatistic | null>(null);
  public modalEquipmentList: LocalSerialNumber[] = [];

  public inspectingSn = signal<LocalSerialNumber | null>(null);
  public inspectionFormData: Record<string, unknown> = {};
  /** Save-in-flight for the SN drawer → drives the Save button's busy state. */
  public isSavingInspection = signal(false);
  /** Save error surfaced INSIDE the drawer (not the hidden workflow panel). */
  public inspectionSaveError = signal('');

  public isExporting = false;

  /** Latest template-signature state, reported by the signatures panel (null = unknown). */
  public signatureStates = signal<ReportSignatureStates | null>(null);
  /** Customer view: sections render only when there is something to show. */
  public hasSpecs = signal(false);
  public attachmentCount = signal(0);

  /** Required signature fields still unsigned on a report that is approved/closed. */
  private get pendingRequiredSignatures(): ReportSignatureField[] {
    const status = this.report()?.status;
    if (status !== 'APPROVED' && status !== 'CLOSED') return [];
    return (this.signatureStates()?.fields ?? []).filter(
      (f) => f.required && !f.signed,
    );
  }

  private get exportAction() {
    // Both entries always exist (the policy seeds them hidden + disabled), so pick the
    // one this role can actually see rather than the first that is defined.
    const actions = this.uiState?.actions;
    return actions?.['CUSTOMER_EXPORT']?.visible
      ? actions['CUSTOMER_EXPORT']
      : actions?.['ADMIN_EXPORT'];
  }

  /** Why Export is unavailable right now ('' = it is available). One source for every Export button. */
  public get exportBlockedReason(): string {
    const action = this.exportAction;
    if (action && !action.enabled && action.disabledReason) {
      return action.disabledReason;
    }
    if (!this.isOnline) return 'Export requires an internet connection.';
    const pending = this.pendingRequiredSignatures;
    if (pending.length > 0) {
      const who = pending
        .map(
          (f) =>
            `${f.label} (${f.signer === 'CUSTOMER' ? 'customer' : 'supervisor'})`,
        )
        .join(', ');
      return `Export is locked until the report is signed. Waiting for: ${who}.`;
    }
    return '';
  }

  public get exportAllowed(): boolean {
    return !!this.exportAction?.enabled && this.exportBlockedReason === '';
  }

  public isCustomer = computed(
    () => this.userRole().toUpperCase() === APP_ROLES.CUSTOMER,
  );
  /**
   * Milestone dates for the customer document identity band, derived from the
   * transition log (the report entity carries no created/received/approved
   * timestamps). `received` = first entry into RECEIVED; `completed` = the most
   * recent entry into APPROVED/CLOSED. Both null until the milestone is reached.
   */
  public customerKeyDates = computed<{
    received: string | null;
    completed: string | null;
  }>(() => {
    const logs = this.enrichedTransitionLogs(); // newest-first
    const received =
      [...logs].reverse().find((l) => l.toStatus === REPORT_STATUSES.RECEIVED)
        ?.timestamp ?? null;
    const completed =
      logs.find(
        (l) =>
          l.toStatus === REPORT_STATUSES.APPROVED ||
          l.toStatus === REPORT_STATUSES.CLOSED,
      )?.timestamp ?? null;
    return { received, completed };
  });
  /**
   * The customer's organisation name for the identity band. Reads the session
   * profile (`customer.name`, falling back to the tenant name) — the SAME source
   * the report list uses — rather than the ops `customerName` property, which is
   * resolved from the customers repo cache that never hydrates for a non-admin
   * (AdminCustomersService.canHydrate is ADMIN-only), so it would read 'N/A' here.
   * Customer surface only; the ops resolution of `customerName` is left untouched.
   */
  public customerDisplayName = computed<string>(() => {
    const p = this.session.profile();
    return p?.customer?.name || p?.tenant?.name || 'N/A';
  });

  // ---- Customer app frame (sidebar views + docked serial inspector) ----

  @ViewChild('cxaPane') cxaPaneRef?: ElementRef<HTMLElement>;

  /** The view the customer asked for (`?view=`); see `activeCustomerView` for what renders. */
  public customerView = signal<CustomerView>('overview');

  /**
   * Sidebar entries — a section appears only when it has something to show, from the
   * same signals that used to hide the document bands. Overview is always present.
   */
  public customerNav = computed<CustomerNavItem[]>(() => {
    const items: CustomerNavItem[] = [{ view: 'overview', label: 'Overview' }];
    if (this.hasSpecs()) items.push({ view: 'specs', label: 'Specifications' });
    if (this.statistics().length > 0) {
      items.push({ view: 'findings', label: 'Findings' });
    }
    const serialCount = this.filteredSerials().length;
    if (serialCount > 0) {
      items.push({
        view: 'serials',
        label: 'Serials',
        count: serialCount,
        unit: 'serial',
      });
    }
    const childCount = this.customerChildReports().length;
    if (childCount > 0) {
      items.push({
        view: 'children',
        label: 'Child reports',
        count: childCount,
        unit: 'report',
      });
    }
    const docCount = this.attachmentCount();
    if (docCount > 0) {
      items.push({
        view: 'documents',
        label: 'Documents',
        count: docCount,
        unit: 'file',
      });
    }
    if (this.enrichedTransitionLogs().length > 0) {
      items.push({ view: 'history', label: 'History' });
    }
    return items;
  });

  /**
   * What actually renders: the requested view while it has content, else Overview.
   * Sections measured after first render (specs, documents) fall back briefly and then
   * resolve to the requested view once their content is known — the request is kept.
   */
  public activeCustomerView = computed<CustomerView>(() => {
    const wanted = this.customerView();
    return this.customerNav().some((i) => i.view === wanted)
      ? wanted
      : 'overview';
  });

  public activeCustomerNavItem = computed<CustomerNavItem>(
    () =>
      this.customerNav().find((i) => i.view === this.activeCustomerView()) ?? {
        view: 'overview',
        label: 'Overview',
      },
  );

  /** Below 1024px the sidebar is a horizontal segmented bar: keep the active segment visible. */
  private readonly keepActiveSegmentInView = effect(() => {
    this.activeCustomerView();
    setTimeout(() => {
      const item = document.querySelector<HTMLElement>(
        '.cxa-nav-item.is-active',
      );
      const bar = item?.closest<HTMLElement>('.cxa-sidebar');
      if (!item || !bar || bar.scrollWidth <= bar.clientWidth) return;
      bar.scrollTo({
        left: item.offsetLeft - (bar.clientWidth - item.offsetWidth) / 2,
        behavior: 'smooth',
      });
    });
  });

  public setCustomerView(view: CustomerView): void {
    if (view === this.activeCustomerView()) return;
    // The inspector belongs to one list (report serials or a child's) — never carry it over.
    this.closeInspectionForm();
    this.customerView.set(view);
    this.selectedChildId.set(null);
    this.selectedFindingId.set(null);
    this.cxaPaneRef?.nativeElement.scrollTo({ top: 0 });
    this.syncCustomerQuery();
  }

  private syncCustomerQuery(): void {
    const view = this.customerView();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        view: view === 'overview' ? null : view,
        child: view === 'children' ? this.selectedChildId() : null,
        finding: view === 'findings' ? this.selectedFindingId() : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Child report picked from the list (`?child=`); ignored when there is only one. */
  public selectedChildId = signal<string | null>(null);

  /** The child shown in detail: the only one, or the one picked from the list. */
  public activeChild = computed<LocalChildReport | null>(() => {
    const children = this.customerChildReports();
    if (children.length === 1) return children[0] ?? null;
    const id = this.selectedChildId();
    return children.find((c) => c.id === id) ?? null;
  });

  /** The active child's serials, in the shape the shared customer table and inspector read. */
  public activeChildSerials = computed<LocalSerialNumber[]>(() => {
    const child = this.activeChild();
    if (!child) return [];
    return [...child.serialNumbers]
      .sort((a, b) =>
        a.serial.localeCompare(b.serial, undefined, {
          numeric: true,
          sensitivity: 'base',
        }),
      )
      .map(
        (s) =>
          ({
            id: s.id,
            inspectionReportId: child.inspectionReportId,
            value: s.serial,
            version: 0,
            inspectionJson: s.inspectionData,
            approvalStatus: s.approvalStatus,
          }) as LocalSerialNumber,
      );
  });

  // ---- Findings (master-detail: statistic list → its serials) ----

  /** Statistic picked in the Findings list (`?finding=`); defaults to the first one. */
  public selectedFindingId = signal<string | null>(null);

  public activeFinding = computed<ReportStatistic | null>(() => {
    const stats = this.statistics();
    const id = this.selectedFindingId();
    return stats.find((s) => s.id === id) ?? stats[0] ?? null;
  });

  /** The report serials a statistic links to, in the table's (natural-sorted) order. */
  public findingSerials = computed<LocalSerialNumber[]>(() => {
    const finding = this.activeFinding();
    if (!finding) return [];
    const wanted = new Set(finding.serials);
    return this.filteredSerials().filter((sn) => wanted.has(sn.value));
  });

  /** Share of the report's serials a statistic links to (0–1). */
  public findingCoverage(stat: ReportStatistic): number {
    const total = this.serials().length;
    return total > 0 ? Math.min(1, stat.serials.length / total) : 0;
  }

  public selectFinding(id: string): void {
    if (id === this.activeFinding()?.id) return;
    this.closeInspectionForm();
    this.selectedFindingId.set(id);
    this.syncCustomerQuery();
  }

  // ---- History (plain event log; timing analytics are admin-only, see features/metrics) ----

  public readonly historyEventLabel = eventLabel;

  public openChild(id: string): void {
    this.closeInspectionForm();
    this.selectedChildId.set(id);
    this.cxaPaneRef?.nativeElement.scrollTo({ top: 0 });
    this.syncCustomerQuery();
  }

  public closeChild(): void {
    this.closeInspectionForm();
    this.selectedChildId.set(null);
    this.syncCustomerQuery();
  }

  /** Step to the previous/next visible sidebar view (`←` / `→`). */
  public stepCustomerView(delta: number): void {
    const nav = this.customerNav();
    const index = nav.findIndex((i) => i.view === this.activeCustomerView());
    const next = nav[index + delta];
    if (next) this.setCustomerView(next.view);
  }

  /** Docked inspector width (px) — resizable, remembered per browser. */
  public inspectorWidth = signal<number>(this.readInspectorWidth());
  private resizePointerId: number | null = null;

  private readInspectorWidth(): number {
    try {
      const stored = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
      if (Number.isFinite(stored) && stored >= INSPECTOR_MIN_WIDTH)
        return stored;
    } catch {
      /* storage unavailable — default width */
    }
    return INSPECTOR_DEFAULT_WIDTH;
  }

  private setInspectorWidth(px: number): void {
    const max = Math.max(INSPECTOR_MIN_WIDTH, window.innerWidth * 0.5);
    this.inspectorWidth.set(
      Math.round(Math.min(max, Math.max(INSPECTOR_MIN_WIDTH, px))),
    );
  }

  private persistInspectorWidth(): void {
    try {
      localStorage.setItem(INSPECTOR_WIDTH_KEY, String(this.inspectorWidth()));
    } catch {
      /* storage unavailable — the width just won't persist */
    }
  }

  public startInspectorResize(event: PointerEvent): void {
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    this.resizePointerId = event.pointerId;
    event.preventDefault();
  }

  public onInspectorResize(event: PointerEvent): void {
    if (this.resizePointerId !== event.pointerId) return;
    const inspector = (event.currentTarget as HTMLElement).parentElement;
    if (!inspector) return;
    this.setInspectorWidth(
      inspector.getBoundingClientRect().right - event.clientX,
    );
  }

  public endInspectorResize(event: PointerEvent): void {
    if (this.resizePointerId !== event.pointerId) return;
    this.resizePointerId = null;
    this.persistInspectorWidth();
  }

  /** Keyboard resize on the focused handle: ←/→ widen/narrow by 24px. */
  public nudgeInspector(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    this.setInspectorWidth(
      this.inspectorWidth() + (event.key === 'ArrowLeft' ? 24 : -24),
    );
    this.persistInspectorWidth();
  }

  /** Esc closes the statistic serials modal wherever focus is. */
  @HostListener('document:keydown.escape')
  public onEscapeStatisticModal(): void {
    if (this.activeStatistic()) this.closeStatisticModal();
  }

  /** App-style shortcuts for the customer frame. Ignored while typing or under a modal. */
  @HostListener('document:keydown', ['$event'])
  public onCustomerShortcut(event: KeyboardEvent): void {
    if (!this.isCustomer() || event.defaultPrevented || this.activeStatistic())
      return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest(
        'input, textarea, select, [contenteditable="true"], [role="dialog"]',
      )
    ) {
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === 'Escape' && this.inspectingSn()) {
      event.preventDefault();
      this.closeInspectionForm();
    } else if (
      (event.key === 'ArrowDown' || event.key === 'j') &&
      this.inspectingSn()
    ) {
      event.preventDefault();
      this.goToNextSn();
    } else if (
      (event.key === 'ArrowUp' || event.key === 'k') &&
      this.inspectingSn()
    ) {
      event.preventDefault();
      this.goToPrevSn();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.stepCustomerView(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.stepCustomerView(-1);
    }
  }

  /** The list prev/next walks: customers step through the rows they see. */
  private navSerials(): LocalSerialNumber[] {
    if (!this.isCustomer()) return this.serials();
    switch (this.activeCustomerView()) {
      case 'children':
        return this.activeChildSerials();
      case 'findings':
        return this.findingSerials();
      default:
        return this.filteredSerials();
    }
  }
  /**
   * Badge severity for the report status shown in the customer identity band —
   * a settled/approved report reads success, a held one warning, one under
   * review info, everything mid-flight neutral. Presentational only.
   */
  public reportStatusSeverity = computed<BadgeSeverity>(() => {
    switch (this.report()?.status) {
      case REPORT_STATUSES.APPROVED:
      case REPORT_STATUSES.CLOSED:
        return 'success';
      case REPORT_STATUSES.ON_HOLD:
        return 'warning';
      case REPORT_STATUSES.PENDING_APPROVAL:
        return 'info';
      default:
        return 'neutral';
    }
  });
  public isReceiver = computed(
    () => this.userRole().toUpperCase() === APP_ROLES.RECEIVER,
  );
  public isSupervisor = computed(
    () => this.userRole().toUpperCase() === APP_ROLES.SUPERVISOR,
  );
  public canAccessBatchApprovals = computed(() => {
    const role = this.userRole().toUpperCase();
    return (
      role === APP_ROLES.INSPECTOR ||
      role === APP_ROLES.SUPERVISOR ||
      role === APP_ROLES.ADMIN
    );
  });
  /** SUPERVISOR has the same powers as ADMIN on a report, so both count here. */
  public isAdmin = computed(() => {
    const role = this.userRole().toUpperCase();
    return role === APP_ROLES.ADMIN || role === APP_ROLES.SUPERVISOR;
  });
  public isLocked = computed(() => {
    const report = this.report();
    if (!report) return false;
    return (
      report.status === REPORT_STATUSES.APPROVED ||
      report.status === REPORT_STATUSES.CLOSED
    );
  });

  public isTransitionExpanded = true;

  public canPublishReport = computed(() => {
    const role = this.userRole().toUpperCase();
    const isSuperOrAdmin =
      role === APP_ROLES.SUPERVISOR || role === APP_ROLES.ADMIN;
    const currentStatus = this.report()?.status;
    const serials = this.serials();

    const hasSerials = serials && serials.length > 0;
    const allSerialsApproved =
      hasSerials &&
      serials.every((sn) => sn.approvalStatus === SERIAL_STATUSES.APPROVED);

    return (
      isSuperOrAdmin &&
      allSerialsApproved &&
      currentStatus !== REPORT_STATUSES.APPROVED &&
      currentStatus !== REPORT_STATUSES.CLOSED
    );
  });

  public historyNotes = computed(() => {
    const sn = this.activeHistorySn();
    if (!sn) return [];

    return this.approvalBatches()
      .filter((b) => b.batch.notes && b.serials.some((s) => s.id === sn.id))
      .map((b) => ({
        notes: b.batch.notes,
        date: b.batch.submittedAt,
        user: b.submittedByName,
      }))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  });

  public historySerialIds = computed(() => {
    const ids = new Set<string>();

    for (const batch of this.approvalBatches()) {
      if (
        batch.batch.status !== BATCH_STATUSES.RETURNED ||
        !batch.batch.notes
      ) {
        continue;
      }

      for (const serial of batch.serials) {
        ids.add(serial.id);
      }
    }

    return ids;
  });

  public get isOnline(): boolean {
    return this.connectivity.isOnline();
  }

  public getDisposition(sn: LocalSerialNumber): string | null {
    if (!sn.inspectionJson) return null;
    // Resolve through the shared definition-driven resolver so the detail KPIs/Findings
    // read disposition from wherever THIS template declares (disposition.source) —
    // identical to the server gate and every other client surface. No hardcoded field.
    return resolveDisposition(sn.inspectionJson, this.reportDefinition);
  }

  async ngOnInit() {
    this.reportId = this.route.snapshot.paramMap.get('id') || '';
    const requestedView = this.route.snapshot.queryParamMap.get('view');
    if (CUSTOMER_VIEWS.includes(requestedView as CustomerView)) {
      this.customerView.set(requestedView as CustomerView);
    }
    this.selectedChildId.set(this.route.snapshot.queryParamMap.get('child'));
    this.selectedFindingId.set(
      this.route.snapshot.queryParamMap.get('finding'),
    );
    if (this.reportId && this.reportId !== 'reports') {
      void this.refreshData();

      toObservable(this.irService.reports, {
        injector: this.injector,
      }).subscribe(() => {
        void this.refreshData();
      });

      this.crService.changes$.subscribe(() => {
        void this.refreshData();
      });

      if (
        !this.reportId.startsWith('local-ir-') &&
        this.reportId !== 'create'
      ) {
        await this.irService.refreshAvailableTransitions(this.reportId);
        await this.irService.refreshTransitionLogs(this.reportId);
        if (this.canAccessBatchApprovals()) {
          await this.irService.pullBatchesForReport(this.reportId);
        }
        await this.crService.pullForInspectionFromServer(this.reportId);
      }
    }
  }

  private async refreshData() {
    // 1. Fetch all data asynchronously without mutating component state yet
    const list = await this.irService.irRepo.list();
    const r =
      list.find((x: LocalInspectionReport) => x.id === this.reportId) || null;

    const snList = await this.irService.getSnForReport(this.reportId);
    const logs = await this.irService.getTransitionLogsLocally(this.reportId);

    // Enrich logs with user names
    const enrichedLogs = [];
    for (const log of logs) {
      // A customer sees stages only, never who handled them.
      if (this.isCustomer()) {
        enrichedLogs.push({ ...log, userName: '' });
        continue;
      }
      let userName = log.userName || '';
      if (!userName && log.userId) {
        const u = await this.userRepo.getById(log.userId);
        if (u) userName = u.name || u.email;
      }
      // A transition made offline by the signed-in user is not on the server yet.
      if (!userName && log.userId === this.session.profile()?.id) {
        userName =
          this.session.profile()?.name || this.session.profile()?.email || '';
      }
      userName ||= 'Unknown';
      enrichedLogs.push({ ...log, userName });
    }
    // Sort by timestamp desc for timeline feel (newest first)
    enrichedLogs.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );

    const childReports = await this.crService.getChildReportsForInspection(
      this.reportId,
    );

    // Load batches
    const batches = await this.approvalBatchRepo.listByReportId(this.reportId);
    const enrichedBatches = [];
    for (const batch of batches) {
      const bsnList = await this.batchSnRepo.listByBatchId(batch.id);
      const snMap = new Map(
        bsnList.map((b) => [b.serialNumberId, b.status || 'PENDING']),
      );
      const batchSerials = snList
        .filter((sn) => snMap.has(sn.id))
        .map((sn) => ({
          ...sn,
          batchStatus: snMap.get(sn.id),
        }));

      let submittedByName = batch.submittedByName || '';
      if (!submittedByName && batch.submittedByUserId) {
        const u = await this.userRepo.getById(batch.submittedByUserId);
        if (u) submittedByName = u.name || u.email;
      }

      let reviewedByName = batch.reviewedByName || '';
      if (!reviewedByName && batch.reviewedByUserId) {
        const reviewer = await this.userRepo.getById(batch.reviewedByUserId);
        if (reviewer) {
          reviewedByName = reviewer.name || reviewer.email;
        }
      }
      submittedByName ||= 'Unknown';
      reviewedByName ||= 'Unknown';

      enrichedBatches.push({
        batch,
        serials: batchSerials,
        submittedByName,
        reviewedByName,
      });
    }
    // Sort batches by submittedAt desc
    enrichedBatches.sort(
      (a, b) =>
        new Date(b.batch.submittedAt).getTime() -
        new Date(a.batch.submittedAt).getTime(),
    );

    let vResult = null;
    let previousStatus: string | null = null;
    let onHoldReason: string | null = null;
    let newUiState = null;
    let newCustomerAddress = 'N/A';
    let newCustomerName = 'N/A';
    let newInspectedByName = 'N/A';
    let newApprovedByName = 'N/A';

    if (r) {
      vResult = this.validationService.validate(r, snList);
      if (this.isReceiver()) {
        vResult = this.validationService.scopeToReceiver(vResult);
      }

      const pending = await this.outboxRepo.getPendingItems();
      const conflicts = await this.outboxRepo.getConflictItems();
      const transitionOutbox = [...pending, ...conflicts].filter(
        (i) =>
          i.entityType === ENTITY_TYPES.INSPECTION_REPORT &&
          i.entityId === this.reportId &&
          i.operation === 'TRANSITION' &&
          i.lastError,
      );

      for (const t of transitionOutbox) {
        vResult.issues.push({
          code: 'BACKEND_REJECTION',
          level: 'BLOCKER',
          message: `Server Rejected Transition: ${t.lastError}`,
          scope: 'REPORT',
        });
        vResult.isReady = false;
      }

      if (r.status === REPORT_STATUSES.ON_HOLD && logs.length > 0) {
        const sortedLogs = [...logs].sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        );
        const toHold = sortedLogs.find(
          (l) => l.toStatus === REPORT_STATUSES.ON_HOLD,
        );
        if (toHold) {
          previousStatus = toHold.fromStatus;
          onHoldReason = toHold.reason || null;
        }
      }

      newUiState = getInspectionReportUiState({
        role: this.userRole() as AppRole,
        reportStatus: r.status as ReportStatus,
        isOffline: !this.isOnline,
        hasValidationIssues: !vResult.isReady,
        syncState: r.syncState as SyncState,
        previousStatus: previousStatus,
        onHoldReason: onHoldReason,
        version: r.version,
      });

      // Meta Card Calcs
      if (r.customerId) {
        const cust = await this.customerRepo.getById(r.customerId);
        if (cust) {
          newCustomerName = cust.name?.trim() || 'N/A';
          const parts = [
            cust.addressLine1,
            cust.addressLine2,
            cust.city,
            cust.country,
          ].filter((x) => x && x.trim().length > 0);
          newCustomerAddress = parts.length > 0 ? parts.join(', ') : 'N/A';
        }
      }

      if (logs.length > 0) {
        const sortedAsc = [...logs].sort(
          (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
        );
        // Inspected By: whoever last acted on the inspection (server-derived and
        // name-resolved, so a reopen with nothing new done keeps the earlier inspector
        // and every role sees it). Reports not yet pulled with detail fall back to who
        // first started the inspection, via the local user cache.
        if (r.inspectorName) {
          newInspectedByName = r.inspectorName;
        } else {
          const starter = sortedAsc.find(
            (l) => l.toStatus === REPORT_STATUSES.IN_INSPECTION,
          )?.userId;
          if (starter) {
            const u = await this.userRepo.getById(starter);
            newInspectedByName = u?.name || u?.email || 'N/A';
          }
        }

        // Approved By: Last user who transitioned to APPROVED
        const approveLog = [...sortedAsc]
          .reverse()
          .find(
            (l) =>
              l.toStatus === REPORT_STATUSES.APPROVED ||
              l.toStatus === REPORT_STATUSES.CLOSED,
          );
        if (approveLog && approveLog.userId) {
          const u = await this.userRepo.getById(approveLog.userId);
          newApprovedByName = u?.name || u?.email || 'N/A';
        } else {
          const latestApprovedBatch = enrichedBatches
            .filter((b) => b.batch.status === BATCH_STATUSES.APPROVED)
            .sort(
              (a, b) =>
                new Date(b.batch.reviewedAt || b.batch.submittedAt).getTime() -
                new Date(a.batch.reviewedAt || a.batch.submittedAt).getTime(),
            )[0];

          if (latestApprovedBatch?.reviewedByName) {
            newApprovedByName = latestApprovedBatch.reviewedByName;
          }
        }
      }
    }

    // System-owned (roled) header values — assembled from the SAME derivation just
    // computed (inspector/approver names) plus the report's updatedAt for the date. No
    // second derivation: a roled field's row reads straight from this map. 'N/A' (the
    // no-actor sentinel above) → a neutral pending state naming what it waits on.
    const latestTransitionDate = (statuses: string[]): string => {
      let best = -Infinity;
      for (const l of logs) {
        if (!statuses.includes(String(l.toStatus)) || !l.timestamp) continue;
        const t = new Date(l.timestamp).getTime();
        if (!Number.isNaN(t) && t > best) best = t;
      }
      return Number.isFinite(best)
        ? formatDate(best, 'mediumDate', 'en-US')
        : '';
    };
    const inspectorSignedOn = latestTransitionDate([
      REPORT_STATUSES.PENDING_APPROVAL,
    ]);
    const supervisorSignedOn = latestTransitionDate([
      REPORT_STATUSES.APPROVED,
      REPORT_STATUSES.CLOSED,
    ]);
    const dateValue = r?.updatedAt
      ? formatDate(r.updatedAt, 'mediumDate', 'en-US')
      : '';
    const reportNumberValue = r?.reportNumber?.trim() || '';
    const poNumberValue = r?.poNumber?.trim() || '';
    const newSystemRoleValues: SystemRoleValues = {
      // Set-at-creation roles: the report already carries these once it exists, so they are
      // never pending in practice — but keep the neutral pending fallback for a not-yet-
      // assigned value rather than showing a blank cell.
      customer: {
        value: newCustomerName,
        pending: newCustomerName === 'N/A',
        pendingLabel: 'Awaiting customer',
        source: 'Set at creation',
      },
      reportNumber: {
        value: reportNumberValue,
        pending: !reportNumberValue,
        pendingLabel: 'Assigned on first sync',
        source: 'Set at creation',
      },
      poNumber: {
        value: poNumberValue,
        pending: !poNumberValue,
        pendingLabel: 'Awaiting PO number',
        source: 'Set at creation',
      },
      inspector: {
        value: newInspectedByName,
        pending: newInspectedByName === 'N/A',
        pendingLabel: 'Awaiting inspection',
        source: 'Set at inspection',
      },
      supervisor: {
        value: newApprovedByName,
        pending: newApprovedByName === 'N/A',
        pendingLabel: 'Awaiting approval',
        source: 'Set at approval',
      },
      inspectionDate: {
        value: dateValue,
        pending: !dateValue,
        pendingLabel: 'Set on first save',
        source: 'Set automatically',
      },
      // Not entered anywhere: the inspector's account signature is frozen at submission
      // and placed on the exported workbook. Always shown as a neutral pending state.
      inspectorSignature: {
        value: '',
        pending: true,
        pendingLabel: 'Applied at export',
        source: "From the inspector's account signature",
      },
      // Same: the approving supervisor's account signature is frozen at approval.
      supervisorSignature: {
        value: '',
        pending: true,
        pendingLabel: 'Applied at export',
        source: "From the approver's account signature",
      },
      // Dates beside the two signatures: read from the transition log, never typed.
      inspectorSignatureDate: {
        value: inspectorSignedOn,
        pending: !inspectorSignedOn,
        pendingLabel: 'Set when submitted',
        source: 'Set at submission',
      },
      supervisorSignatureDate: {
        value: supervisorSignedOn,
        pending: !supervisorSignedOn,
        pendingLabel: 'Set when approved',
        source: 'Set at approval',
      },
    };

    // --- APPLY ALL STATE SYNCHRONOUSLY AT THE END ---
    this.report.set(r);
    this.serials.set(snList);
    this.transitionLogs.set(logs);
    this.enrichedTransitionLogs.set(enrichedLogs);
    this.childReports.set(childReports);
    this.approvalBatches.set(enrichedBatches);

    if (r) {
      this.validationResult = vResult;
      this.uiState = newUiState;
      this.allowedTransitions = newUiState ? newUiState.transitionChoices : [];
      this.customerAddress = newCustomerAddress;
      this.customerName = newCustomerName;
      this.inspectedByName = newInspectedByName;
      this.approvedByName = newApprovedByName;
      this.systemRoleValues = newSystemRoleValues;

      // Set default tab if not set
      if (this.activeTab() === 'summary') {
        const hasRedirectedTab = sessionStorage.getItem('hasRedirectedTab');

        if (!hasRedirectedTab) {
          const role = this.userRole().toUpperCase();
          if (role === APP_ROLES.INSPECTOR) {
            this.activeTab.set('serials');
            sessionStorage.setItem('hasRedirectedTab', 'true');
          } else if (role === APP_ROLES.SUPERVISOR) {
            this.activeTab.set(
              this.hasPendingApprovals() ? 'approvals' : 'serials',
            );
            sessionStorage.setItem('hasRedirectedTab', 'true');
          }
        }
      }

      // Header-scope fields are no longer hydrated into a `form*` scaffold — the
      // generic header-edit component seeds itself from `[data]` (the header view).
      // Only the standalone global-comment editor keeps a model here, read from the
      // generic `headerData` store (the sole header source after step 3) so a Specs
      // edit of the comment shows through.
      if (!this.isEditingGlobalComment()) {
        const generic =
          r.headerData && typeof r.headerData === 'object'
            ? (r.headerData as Record<string, unknown>)
            : {};
        this.formGlobalComment =
          typeof generic['inspectorComment'] === 'string'
            ? (generic['inspectorComment'] as string)
            : '';
      }
    } else {
      this.validationResult = null;
      this.uiState = null;
      this.allowedTransitions = [];
    }

    setTimeout(() => this.setupShellScrollTracking(), 0);
  }

  public async onAddSerials() {
    this.formError = '';
    const rawLines = this.formBulkSerials
      .split('\n')
      .filter((l) => l.trim().length > 0);
    if (rawLines.length === 0) return;

    const lines = rawLines.map((l) => l.trim());
    const uniqueLines = [...new Set(lines)];
    if (uniqueLines.length !== lines.length) {
      this.formError = 'Duplicate serial numbers found in the input list.';
      return;
    }

    const existingSns = this.serials();
    const existingVals = new Set(existingSns.map((s) => s.value.toLowerCase()));
    const duplicates = uniqueLines.filter((l) =>
      existingVals.has(l.toLowerCase()),
    );

    if (duplicates.length > 0) {
      this.formError = `These serial numbers already exist in this report: ${duplicates.join(', ')}`;
      return;
    }

    try {
      await this.irService.addSerialNumbers(this.reportId, uniqueLines);
      this.formBulkSerials = '';
      void this.refreshData();
    } catch (error) {
      const e = error as Error;
      this.formError = e.message || 'Failed to add serials.';
    }
  }

  public openReasonSelect(transition: {
    toStatus: string;
    requiresReason: boolean;
  }): void {
    this.selectedTransition = transition;
    this.formReason = '';
    this.formError = '';
  }

  public async onTransition() {
    this.formError = '';
    if (!this.selectedTransition) return;

    try {
      await this.irService.transitionReport(
        this.reportId,
        this.selectedTransition.toStatus,
        this.formReason,
      );
      this.selectedTransition = null;
      this.formReason = '';
      void this.refreshData();
    } catch (error) {
      const e = error as Error;
      this.formError = e.message || 'Failed to transition report.';
      // Skill: Focusable Error Summary — move focus to the validation summary so
      // keyboard/screen-reader users land on why the transition was rejected.
      this.focusValidationSummary();
    }
  }

  /** Move focus to the role="alert" validation summary if it is currently rendered. */
  private focusValidationSummary(): void {
    setTimeout(() => this.validationSummaryRef?.nativeElement?.focus(), 0);
  }

  public onEditSn(sn: LocalSerialNumber): void {
    this.editingSnId = sn.id;
    this.editingSnValue = sn.value;
  }

  public cancelEditSn(): void {
    this.editingSnId = null;
    this.editingSnValue = '';
  }

  public async saveEditSn(sn: LocalSerialNumber): Promise<void> {
    const newValue = this.editingSnValue.trim();
    if (!newValue || newValue === sn.value) {
      this.cancelEditSn();
      return;
    }

    const existingSns = this.serials();
    const duplicateExists = existingSns.some(
      (s) => s.id !== sn.id && s.value.toLowerCase() === newValue.toLowerCase(),
    );
    if (duplicateExists) {
      this.formError = `Serial number '${newValue}' already exists in this report.`;
      return;
    }

    try {
      await this.irService.renameSerialNumber(sn.id, newValue);
      this.cancelEditSn();
      void this.refreshData();
    } catch (error) {
      const e = error as Error;
      this.formError = e.message || 'Failed to rename serial number.';
    }
  }

  // ---- Permanent report delete (ADMIN only; the API refuses every other role) ----

  public isStrictAdmin = computed(
    () => this.userRole().toUpperCase() === APP_ROLES.ADMIN,
  );
  public isDeletingReport = signal(false);
  public deleteError = signal('');

  /** Why the delete button is disabled, or null when it can be used. */
  public deleteBlockedReason = computed<string | null>(() => {
    const report = this.report();
    if (!report) return 'Report not loaded.';
    // Read here so the computed re-evaluates on connectivity changes.
    this.connectivity.isOnline();
    return this.deleteFlow.blockedReason(report, this.serials());
  });

  public async deleteReport(): Promise<void> {
    const report = this.report();
    if (!report || this.deleteBlockedReason()) return;
    this.deleteError.set('');
    this.isDeletingReport.set(true);
    try {
      if (await this.deleteFlow.run(report, this.serials())) {
        await this.router.navigate(['/', AppRoutes.ADMIN, 'reports']);
      }
    } catch (error) {
      this.deleteError.set((error as Error).message);
    } finally {
      this.isDeletingReport.set(false);
    }
  }

  public async onDeleteSn(sn: LocalSerialNumber): Promise<void> {
    const ok = await this.confirmService.confirm({
      title: `Delete ${sn.value}?`,
      message:
        'This serial number will be removed from the report. This cannot be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    try {
      await this.irService.deleteSerialNumber(sn.id);
      void this.refreshData();
    } catch (error) {
      const e = error as Error;
      this.formError = e.message || 'Failed to delete serial number.';
    }
  }

  public openInspectionForm(sn: LocalSerialNumber): void {
    // Customer frame: the inspector docks beside a serials list — the report's, a child
    // report's, or a finding's. Opened from anywhere else, bring Serials forward.
    const view = this.activeCustomerView();
    if (
      this.isCustomer() &&
      view !== 'serials' &&
      view !== 'children' &&
      view !== 'findings'
    ) {
      this.setCustomerView('serials');
    }
    this.inspectingSn.set(sn);
    this.inspectionSaveError.set('');
    this.inspectionFormData = sn.inspectionJson
      ? JSON.parse(JSON.stringify(sn.inspectionJson))
      : {};

    this.formError = '';
    this.isTransitionExpanded = false; // Auto-collapse transition bar to save screen space
  }

  public closeInspectionForm(): void {
    if (this.hasUnrefreshedAutosave) {
      // Drafts were autosaved while the drawer was open: refresh once they've landed.
      this.hasUnrefreshedAutosave = false;
      void this.autosaveChain.then(() => this.refreshData());
    }
    this.inspectingSn.set(null);
    this.inspectionFormData = {};
    this.inspectionSaveError.set('');
    this.isTransitionExpanded = true; // Auto-expand when done
  }

  public goToNextSn(): void {
    const snList = this.navSerials();
    const currentSn = this.inspectingSn();
    if (!currentSn || snList.length === 0) return;
    const index = snList.findIndex((s) => s.id === currentSn.id);
    if (index >= 0 && index < snList.length - 1) {
      const next = snList[index + 1];
      if (next) this.openInspectionForm(next);
    }
  }

  public goToPrevSn(): void {
    const snList = this.navSerials();
    const currentSn = this.inspectingSn();
    if (!currentSn || snList.length === 0) return;
    const index = snList.findIndex((s) => s.id === currentSn.id);
    if (index > 0) {
      const prev = snList[index - 1];
      if (prev) this.openInspectionForm(prev);
    }
  }

  public get hasNextSn(): boolean {
    const snList = this.navSerials();
    const currentSn = this.inspectingSn();
    if (!currentSn) return false;
    const index = snList.findIndex((s) => s.id === currentSn.id);
    return index >= 0 && index < snList.length - 1;
  }

  public get hasPrevSn(): boolean {
    const snList = this.navSerials();
    const currentSn = this.inspectingSn();
    if (!currentSn) return false;
    const index = snList.findIndex((s) => s.id === currentSn.id);
    return index > 0;
  }

  /** Serialises autosaves (and the explicit save) so no two writes read the same version. */
  private autosaveChain: Promise<unknown> = Promise.resolve();
  private hasUnrefreshedAutosave = false;

  /**
   * Draft autosave for the serial form: writes `inspectionData` for exactly `snId` through
   * the normal save path (same online PATCH / offline outbox), without validation, closing
   * the drawer or touching the rework child. Arrow property so the form can hold it.
   */
  public autosaveInspection = (
    snId: string,
    data: Record<string, unknown>,
  ): Promise<void> => {
    const run = this.autosaveChain.then(() =>
      this.irService.saveSerialNumberInspection(snId, data),
    );
    this.autosaveChain = run.catch(() => undefined);
    return run.then(() => {
      if (this.inspectingSn()) {
        this.hasUnrefreshedAutosave = true;
      } else {
        void this.refreshData();
      }
    });
  };

  /**
   * Spreadsheet-style entry (ADR-0016): the serials table types straight into the cells
   * whenever the drawer form would be editable — the same field-mode gate, never for a
   * customer. Per-serial lock (submitted / approved) is applied by the table itself.
   */
  public canEditInGrid(): boolean {
    if (this.isCustomer()) return false;
    const modes = this.uiState?.fieldModes;
    return (
      modes?.['inspectionData'] === 'editable' ||
      modes?.['disposition'] === 'editable'
    );
  }

  /**
   * The grid's writer: one serialised write per changed serial through the SAME path as
   * the drawer (online PATCH, or the offline outbox), then the rework child sync and one
   * refresh for the whole batch. Rejects with the first failure after refreshing, so the
   * table shows what actually saved.
   */
  public saveGridRows = async (
    rows: { id: string; data: Record<string, unknown> }[],
  ): Promise<void> => {
    const run = this.autosaveChain.then(async () => {
      for (const row of rows) {
        await this.irService.saveSerialNumberInspection(row.id, row.data);
      }
    });
    this.autosaveChain = run.catch(() => undefined);
    let failure: unknown;
    try {
      await run;
      if (
        this.hasReworkRuleConfigured() &&
        !this.reportId.startsWith('local-ir-')
      ) {
        try {
          await this.crService.generateReworkChildReport(this.reportId);
        } catch {
          // non-fatal — the serial writes succeeded; rework re-syncs on the next save
        }
      }
    } catch (e) {
      failure = e;
    }
    await this.refreshData();
    if (failure) throw failure;
  };

  public async saveInspectionForm(
    inspectionData: Record<string, unknown>,
  ): Promise<void> {
    const currentSn = this.inspectingSn();
    if (!currentSn) return;
    await this.autosaveChain;

    this.inspectionSaveError.set('');
    this.isSavingInspection.set(true);
    try {
      await this.irService.saveSerialNumberInspection(
        currentSn.id,
        inspectionData as Record<string, unknown>,
      );

      // Auto-collect rework: when the template defines a rework rule, re-sync the child
      // report after every serial save so each newly-inspected serial that matches the
      // rule is folded in automatically ("au fil de l'eau") — no button. The server
      // endpoint re-evaluates the rule against ALL serials and upserts (removing the child
      // when none match), so it is idempotent and safe to run on each save. Best-effort:
      // wrapped so a sync hiccup never fails or blocks the serial save the user just made.
      // Skipped for an unsynced parent (temp local id) — sync-rework needs a real report id;
      // it is picked up on the next save once the report has synced.
      if (
        this.hasReworkRuleConfigured() &&
        !this.reportId.startsWith('local-ir-')
      ) {
        try {
          await this.crService.generateReworkChildReport(this.reportId);
        } catch {
          // non-fatal — the serial save succeeded; rework re-syncs on the next save
        }
      }

      this.hasUnrefreshedAutosave = false;
      await this.refreshData();
      this.closeInspectionForm();
    } catch (error) {
      const e = error as Error;
      // Surface inside the drawer where the user is looking (the shared `formError`
      // renders only on the workflow-actions panel, hidden behind the drawer).
      this.inspectionSaveError.set(
        e.message || 'Failed to save inspection data.',
      );
    } finally {
      this.isSavingInspection.set(false);
    }
  }

  /**
   * Persist a generic header edit. The header-edit component emits ONE
   * definition-keyed map (fieldKey -> value); it is written to the report's
   * generic `headerData` store via the existing report-update path (same offline
   * outbox), never per-named-column. On export the engine reads header fields off
   * this map (overlaid on the legacy columns). The map is the FULL header slice, so
   * the offline cache's shallow `{ ...rep, ...updates }` correctly replaces it.
   */
  public async onSaveHeader(
    headerData: Record<string, unknown>,
  ): Promise<void> {
    this.formError = '';
    try {
      await this.irService.saveReportUpdates(this.reportId, { headerData });
      this.isEditingMeta.set(false);
      await this.refreshData();
    } catch (error) {
      const e = error as Error;
      this.formError = e.message || 'Failed to save details.';
    }
  }

  /** The effective inspector comment, read from the generic headerData store. */
  private effectiveInspectorComment(): string {
    const r = this.report();
    const generic =
      r?.headerData && typeof r.headerData === 'object'
        ? (r.headerData as Record<string, unknown>)
        : {};
    return typeof generic['inspectorComment'] === 'string'
      ? (generic['inspectorComment'] as string)
      : '';
  }

  public startEditingGlobalComment(): void {
    this.formGlobalComment = this.effectiveInspectorComment();
    this.isEditingGlobalComment.set(true);
  }

  public cancelEditingGlobalComment(): void {
    this.formGlobalComment = this.effectiveInspectorComment();
    this.isEditingGlobalComment.set(false);
  }

  public async saveGlobalComment(): Promise<void> {
    this.formError = '';
    try {
      // Write through the generic header store too (merged full map), so the
      // comment lands on the SAME axis the Specs edit uses — no column-vs-headerData
      // masking. Named columns are retired in step 3.
      const r = this.report();
      const merged: Record<string, unknown> = {
        ...(r?.headerData && typeof r.headerData === 'object'
          ? (r.headerData as Record<string, unknown>)
          : {}),
        inspectorComment: this.formGlobalComment,
      };
      await this.irService.saveReportUpdates(this.reportId, {
        headerData: merged,
      });
      this.isEditingGlobalComment.set(false);
      await this.refreshData();
    } catch (error) {
      const e = error as Error;
      this.formError = e.message || 'Failed to save global comment.';
    }
  }

  public async exportReport(format: ExportFormat = 'pdf'): Promise<void> {
    if (!this.isOnline) {
      this.formError = 'Export requires internet connection.';
      return;
    }

    this.isExporting = true;
    this.formError = '';

    try {
      const observer = this.http.get(
        `${environment.apiUrl}/inspection-reports/${this.reportId}/export?format=${format}`,
        {
          responseType: 'blob',
          observe: 'response',
        },
      );

      const response = await new Promise<HttpResponse<Blob>>(
        (resolve, reject) => {
          observer.subscribe({
            next: (res) => resolve(res as HttpResponse<Blob>),
            error: (err) => reject(err as HttpErrorResponse),
          });
        },
      );

      const blob = response.body;
      if (!blob) throw new Error('No blob data received');
      const contentDisposition = response.headers.get('Content-Disposition');

      let filename = '';
      if (contentDisposition) {
        const parts = contentDisposition.split(';');
        const filenameStar = parts.find((p: string) =>
          p.trim().startsWith('filename*='),
        );
        const filenameNormal = parts.find((p: string) =>
          p.trim().startsWith('filename='),
        );

        if (filenameStar) {
          // String() preserves the prior implicit coercion: a header lacking the
          // RFC-5987 "''" delimiter yielded the literal string "undefined" here.
          filename = decodeURIComponent(String(filenameStar.split("''")[1]));
        } else if (filenameNormal) {
          // startsWith('filename=') guarantees split('=')[1] exists; ?? '' only
          // satisfies the compiler and never triggers at runtime.
          filename = (filenameNormal.split('=')[1] ?? '').replace(/["']/g, '');
        }
      }

      if (!filename) {
        const ext =
          blob.type === 'application/zip'
            ? '.zip'
            : blob.type === 'application/pdf'
              ? '.pdf'
              : '.xlsx';
        const currentReport = this.report();
        const displayId = currentReport?.reportNumber || this.reportId;
        filename = `inspection-report-${displayId}${ext}`;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      // Defer click so Angular's change detection can process isExporting=false
      // before the browser download dialog takes focus
      setTimeout(() => {
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 0);
    } catch (err: unknown) {
      const error = err as HttpErrorResponse;
      if (error.status === 0) {
        this.formError = 'Export requires internet connection.';
      } else if (error.status === 400) {
        this.formError =
          'Report mapping validation failed or template mismatch.';
      } else if (error.status === 403) {
        this.formError = 'Not allowed.';
      } else if (error.status === 404) {
        this.formError = 'Report not found.';
      } else if (error.status === 503) {
        this.formError =
          'PDF export is temporarily unavailable. Try the Excel export.';
      } else if (error.status === 409) {
        const pending = await readSignaturePending(error);
        this.formError = pending
          ? describeSignaturePending(pending)
          : 'Failed to export report.';
      } else {
        this.formError = 'Failed to export report.';
      }
    } finally {
      this.isExporting = false;
      this.cdr.detectChanges();
    }
  }

  public openStatisticModal(stat: ReportStatistic): void {
    const wanted = new Set(stat.serials);
    this.activeStatistic.set(stat);
    this.modalEquipmentList = this.serials().filter((sn) =>
      wanted.has(sn.value),
    );
  }

  public closeStatisticModal(): void {
    this.activeStatistic.set(null);
    this.modalEquipmentList = [];
  }

  public get isAllEligibleSelected(): boolean {
    const eligible = this.filteredSerials().filter(
      (sn) => sn.approvalStatus === SERIAL_STATUSES.INSPECTED_DRAFT,
    );
    if (eligible.length === 0) return false;
    const selected = this.selectedForApproval();
    return eligible.every((sn) => selected.has(sn.id));
  }

  public toggleAllEligible(): void {
    const eligible = this.filteredSerials().filter(
      (sn) => sn.approvalStatus === SERIAL_STATUSES.INSPECTED_DRAFT,
    );
    if (eligible.length === 0) return;

    if (this.isAllEligibleSelected) {
      this.selectedForApproval.set(new Set());
    } else {
      const newSet = new Set<string>();
      eligible.forEach((sn) => newSet.add(sn.id));
      this.selectedForApproval.set(newSet);
    }
  }

  public toggleSelection(sn: LocalSerialNumber): void {
    if (sn.approvalStatus !== SERIAL_STATUSES.INSPECTED_DRAFT) return;
    const current = new Set(this.selectedForApproval());
    if (current.has(sn.id)) {
      current.delete(sn.id);
    } else {
      current.add(sn.id);
    }
    this.selectedForApproval.set(current);
  }

  public async submitSelectedForApproval(): Promise<void> {
    if (!this.canSubmitBatch()) return;
    const selectedIds = Array.from(this.selectedForApproval());
    if (selectedIds.length === 0) return;

    this.isSubmittingBatch = true;
    this.formError = '';

    try {
      await this.irService.submitApprovalBatch(this.reportId, selectedIds);

      this.selectedForApproval.set(new Set());
      void this.refreshData();
    } catch (e) {
      const err = e as Error;
      this.formError = err.message || 'Failed to submit batch for approval.';
    } finally {
      this.isSubmittingBatch = false;
    }
  }

  public openReturnBatchModal(batchId: string): void {
    this.activeActionBatchId.set(batchId);
    // We NO LONGER reset selection here so pre-selected items carry over
    this.returnNotes = '';
    this.batchError = '';
  }

  public closeReturnBatchModal(): void {
    this.activeActionBatchId.set(null);
    this.returnNotes = '';
    this.batchError = '';
  }

  public toggleBatchSnSelection(snId: string) {
    const current = new Set(this.selectedInBatch());
    if (current.has(snId)) {
      current.delete(snId);
    } else {
      current.add(snId);
    }
    this.selectedInBatch.set(current);
  }

  public async approveBatch(batchId: string): Promise<void> {
    const selected = Array.from(this.selectedInBatch());

    // Safety check: ensure selection belongs to this batch
    const batch = this.approvalBatches().find((b) => b.batch.id === batchId);
    if (!batch) return;

    const batchSnIds = batch.serials.map((s) => s.id);
    const filteredSelection = selected.filter((id) => batchSnIds.includes(id));

    // If no selection, we default to all ELIGIBLE serials (those still pending)
    const ids = filteredSelection.length > 0 ? filteredSelection : undefined;

    this.isActioningBatch = true;
    this.batchError = '';
    try {
      await this.irService.approveBatch(batchId, ids);
      this.selectedInBatch.set(new Set());
      await this.refreshData();
    } catch (e) {
      const err = e as Error;
      this.batchError = err.message || 'Failed to approve batch';
    } finally {
      this.isActioningBatch = false;
    }
  }

  public async returnBatch(): Promise<void> {
    const activeBatchId = this.activeActionBatchId();
    if (!activeBatchId) return;
    const selected = Array.from(this.selectedInBatch());

    // Safety check: ensure selection belongs to this batch
    const batch = this.approvalBatches().find(
      (b) => b.batch.id === activeBatchId,
    );
    const batchSnIds = batch?.serials.map((s) => s.id) || [];
    const filteredSelection = selected.filter((id) => batchSnIds.includes(id));

    const ids = filteredSelection.length > 0 ? filteredSelection : undefined;

    this.isActioningBatch = true;
    this.batchError = '';
    try {
      await this.irService.returnBatch(activeBatchId, this.returnNotes, ids);
      this.selectedInBatch.set(new Set());
      this.closeReturnBatchModal();
      await this.refreshData();
    } catch (e) {
      const err = e as Error;
      this.batchError = err.message || 'Failed to return batch';
      this.isActioningBatch = false; // Reset if error so user can retry
    } finally {
      this.isActioningBatch = false;
    }
  }

  public async onPublishReport(): Promise<void> {
    if (!this.canPublishReport() || this.isPublishingReport()) return;

    this.isPublishingReport.set(true);
    this.formError = '';
    try {
      await this.irService.publishReport(this.reportId);
      void this.refreshData();
    } catch (e) {
      const err = e as Error;
      this.formError = err.message || 'Failed to publish report.';
    } finally {
      this.isPublishingReport.set(false);
    }
  }

  public onTabClick(
    tab: 'summary' | 'serials' | 'approvals' | 'specs' | 'history',
  ) {
    this.activeTab.set(tab);
  }

  /** Enter metadata-edit mode and jump to the Specs tab (from the Summary card). */
  public editMetadataFromSummary(): void {
    this.isEditingMeta.set(true);
    this.onTabClick('specs');
  }

  /**
   * Whether a tab should surface a static attention badge. Same role/status/data
   * conditions the old pulse used, minus the persisted per-tab dismissal — the
   * localStorage pulse preferences are intentionally no longer read.
   */
  public tabNeedsAttention(tab: string): boolean {
    const report = this.report();
    if (!report || this.isCustomer()) {
      return false;
    }

    const status = report.status as string;
    const sns = this.serials();
    const hasUninspected =
      sns.length === 0 ||
      sns.some((sn) => sn.approvalStatus === SERIAL_STATUSES.NOT_INSPECTED);

    if (tab === 'approvals') {
      return this.canAccessBatchApprovals() && this.hasPendingApprovals();
    }

    if (tab === 'serials') {
      if (
        (this.isReceiver() || this.isAdmin()) &&
        ['DRAFT', 'RECEIVED', 'READY_FOR_CLEANING'].includes(status)
      ) {
        return true;
      }

      if (
        (this.userRole() === APP_ROLES.INSPECTOR || this.isAdmin()) &&
        (status === REPORT_STATUSES.READY_FOR_INSPECTION ||
          status === REPORT_STATUSES.IN_INSPECTION)
      ) {
        if (hasUninspected) return true;
      }

      if (
        (this.isSupervisor() || this.isAdmin()) &&
        (status === REPORT_STATUSES.IN_INSPECTION ||
          status === REPORT_STATUSES.PENDING_APPROVAL)
      ) {
        if (!this.hasPendingApprovals()) return true;
      }
      return false;
    }

    if (tab === 'summary' || tab === 'specs') {
      if (
        (this.userRole() === APP_ROLES.INSPECTOR || this.isAdmin()) &&
        (status === REPORT_STATUSES.READY_FOR_INSPECTION ||
          status === REPORT_STATUSES.IN_INSPECTION)
      ) {
        if (!hasUninspected && sns.length > 0) {
          return true;
        }
      }
      return false;
    }

    return false;
  }

  public tabTooltip(tab: 'serials' | 'approvals'): string {
    if (tab === 'approvals' && this.tabNeedsAttention('approvals')) {
      return 'Pending approvals require review';
    }

    if (tab === 'serials' && this.tabNeedsAttention('serials')) {
      return 'Inspect pipes and set dispositions';
    }

    return '';
  }

  public openHistory(sn: LocalSerialNumber): void {
    this.activeHistorySn.set(sn);
  }

  public closeHistory(): void {
    this.activeHistorySn.set(null);
  }
}
