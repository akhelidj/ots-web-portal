import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';
import { environment } from '@app-env/environment';
import type {
  StatisticCondition,
  StatisticDefinition,
} from '@portal/core/statistics/statistic-rules';
import { APP_ROLES } from '@portal/core/constants/app.constants';
import {
  DataHydrationContext,
  DataHydrationSource,
} from '@portal/core/offline/services/data-hydration.token';

/** The admin validation gate on a template version. Mirrors the API's
 *  TemplateApprovalStatus (no shared DTO package — see ADR-0008). A SUPERVISOR upload is
 *  born PENDING_APPROVAL and only an APPROVED version can back a report. */
export type TemplateApprovalStatus =
  'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface AdminTemplateItem {
  id: string;
  templateKey: string;
  templateVersion: number;
  status: 'ACTIVE' | 'DEPRECATED';
  changeNote: string;
  createdAt: string;
  createdById: string;
  /** The validation gate — drives the row badge, the admin's Approve/Reject actions, and
   *  the rejection reason shown back to the uploader. */
  approvalStatus: TemplateApprovalStatus;
  approvedById: string | null;
  approvedAt: string | null;
  /** Why an admin refused this version (null unless REJECTED). */
  rejectionReason: string | null;
  /** The row's CURRENT stored definition (null for a never-defined template). Carried on the
   *  list so the row action can read DEFINED-vs-undefined via `isTemplateDefined` — the SAME
   *  predicate the Define page's read-only recap keys off, so the two can never disagree. */
  definitionJson: StoredDefinition | null;
  /** When the Define wizard last saved work in progress (null: no draft). */
  draftSavedAt?: string | null;
  /** How many reports were created with this version (what deleting it would also delete). */
  reportCount?: number;
}

/** One extracted `{{token}}` from `GET /templates/:id/tokens`. Mirrors the API's
 *  ExtractedToken (no shared DTO package — see ADR-0008). */
/** What an admin delete of a template version would remove (GET /templates/:id/delete-impact). */
export interface TemplateDeleteImpact {
  templateKey: string;
  templateVersion: number;
  defined: boolean;
  reports: number;
  childReports: number;
  serialNumbers: number;
  attachments: number;
  signatures: number;
}

export interface ExtractedToken {
  token: string;
  cell: string;
  row: number;
}

/** Portal-side mirror of the API's ops field type. `date` is renderable (Phase D 2b).
 *  `signature` marks where a signer's picture is placed at export — a header field that is
 *  never a form input (it names its signer instead). `object-list` is a repeated
 *  name/number list (the tools; header-only), offered the equipment inventory in reports. */
export type OpsFieldType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'date'
  | 'object-list'
  | 'signature'
  | 'statistic'
  | 'image';

/** Who provides a `signature` field's picture (mirrors the API's SignatureSigner). A CUSTOMER
 *  draws it per report once approved; a SUPERVISOR's account signature is applied at approval. */
export type SignatureSigner = 'CUSTOMER' | 'SUPERVISOR';

/**
 * A field's SYSTEM role (mirrors the API's FieldRole). Roles split by scope: the eight
 * HEADER roles derive their value from a computed token (inspector→inspectedBy,
 * supervisor→approvedBy, inspectionDate→reportDate, customer→customerName,
 * reportNumber→reportNumber, poNumber→poNumber, inspectorSignature/supervisorSignature→the
 * signature picture placed at export); the single ITEM role `serialNumber`
 * marks the serial's own token — the one sent as `region.marker`. At most one field per
 * role in a definition.
 */
export type FieldRole =
  | 'inspector'
  | 'supervisor'
  | 'inspectionDate'
  | 'customer'
  | 'reportNumber'
  | 'poNumber'
  | 'inspectorSignature'
  | 'supervisorSignature'
  | 'inspectorSignatureDate'
  | 'supervisorSignatureDate'
  | 'serialNumber';

/** One ops-described field for `PUT /templates/:id/definition`. Mirrors OpsTokenField. */
export interface OpsTokenField {
  token: string;
  label: string;
  type: OpsFieldType;
  required: boolean;
  scope: 'header' | 'item';
  /** Optional system role — a header role (derived value) or the item role `serialNumber`. */
  role?: FieldRole;
  section?: string;
  options?: string[];
  /** Only for `type: 'signature'` — who signs it. */
  signer?: SignatureSigner;
  /** Only for `type: 'object-list'` — the inventory equipment (by name) this token stands for. */
  tool?: string;
}

/** The child report types a rework rule may upsert. Mirrors the API's ChildReportType. */
export type ChildReportTypeChoice = 'REWORK' | 'SCRAP' | 'HOLD';

/** The ops-authorable slice of an `upsertChildReport` rule — only the shape the server's
 *  ReworkRulesInterpreter consumes. Mirrors the API's OpsReworkRule. The trigger is the SAME
 *  condition list a statistic uses (ADR-0017); `op`/`action`/`membership` are fixed
 *  server-side and NOT authored here. */
export interface OpsReworkRule {
  /** How the conditions combine. */
  combinator: 'and' | 'or';
  /** The serials that raise the follow-up report: field / test / value (or other field). */
  conditions: StatisticCondition[];
  /** The child report type to upsert. */
  childType: ChildReportTypeChoice;
  /** Optional suffix appended to the parent reportNumber for the child. */
  reportNumberSuffix?: string;
}

/** The request body for `PUT /templates/:id/definition`. Mirrors the API's
 *  DefineTemplateDto — the front/back HTTP contract, duplicated by design. The UI does
 *  NOT author `computed`/`disposition`/transforms; the server gate is the sole authority
 *  on validity, and this ships only what the describe screen collects. */
export interface DefineTemplateDto {
  displayName?: string;
  /** The repeating region — present for a REGION template, OMITTED for a FLAT one (the
   *  server then builds `regions: []`). Mirrors the API's optional `region`. */
  region?: {
    id: string;
    label?: string;
    marker: string;
    singleSerial?: boolean;
  };
  fields: OpsTokenField[];
  /** Optional single rework trigger (slice A). Omitted → no rule. Mirrors the API's
   *  optional `reworkRule`. */
  reworkRule?: OpsReworkRule;
  /** One rule per `statistic` header field (ADR-0015); omitted when there are none. */
  statistics?: StatisticDefinition[];
}

/**
 * Portal-side mirror of ONE stored field in `Template.definitionJson` (the API's
 * CandidateDefinition — no shared DTO package, ADR-0008). `key` is the token stripped of its
 * braces (e.g. `poNumber`); the `serialNumber`-roled field is kept here (it marks the
 * serial's own token). Only the slice the read-only recap needs is typed.
 */
export interface StoredDefinitionField {
  key: string;
  label: string;
  type: OpsFieldType;
  required: boolean;
  scope: 'header' | 'item';
  role?: FieldRole;
  section?: string;
  options?: string[];
  signer?: SignatureSigner;
  tool?: string;
}

/** Portal-side mirror of one stored export entry — the recap reads it only to recover the
 *  exact serial-marker token (`source: 'rowSerial'`), which is not on the field itself. */
export interface StoredExportEntry {
  token: string;
  field?: string;
  source?: string;
}

/**
 * Portal-side mirror of the stored `Template.definitionJson` — the authoritative CURRENT
 * definition. Only the slice the read-only recap hydrates from is typed here; the engine
 * carries more (transforms, disposition, computed export). The rework rule is read back from
 * `rules[0]` in the interpreter's stored shape.
 */
export interface StoredDefinition {
  displayName?: string;
  regions?: {
    id: string;
    label?: string;
    chunkSize?: number | null;
    singleSerial?: boolean;
  }[];
  fields: StoredDefinitionField[];
  export?: {
    global?: StoredExportEntry[];
    regions?: Record<string, StoredExportEntry[]>;
  };
  rules?: unknown[];
  /** The stored statistic rules (ADR-0015). */
  statistics?: StatisticDefinition[];
  /** Stored disposition slice — the recap/authoring UI reads `source[0]` as the default
   *  disposition field. */
  disposition?: { source?: string[]; requiredForApproval?: boolean };
}

/**
 * DEFINED-STATE detection — the single source of truth for "is this template defined?".
 * A template counts as defined once its stored `definitionJson` carries at least one field
 * (the engine rejects an empty definition at the gate, so an empty/garbled `{}` reads as
 * undefined). Both the templates-list row action (View vs Define) and the Define page's
 * read-only recap branch call THIS, so the label and the recap can never drift apart.
 */
export function isTemplateDefined(
  def: StoredDefinition | null | undefined,
): def is StoredDefinition {
  return !!def && Array.isArray(def.fields) && def.fields.length > 0;
}

/** The `GET /templates/:id/definition` payload — the light read the Define page opens with.
 *  `definitionJson` is null for a never-defined template, the stored definition once set. */
export interface TemplateDefinitionDetail {
  templateKey: string;
  templateVersion: number;
  status: 'ACTIVE' | 'DEPRECATED';
  approvalStatus: TemplateApprovalStatus;
  rejectionReason: string | null;
  definitionJson: StoredDefinition | null;
  /** Work in progress saved from the wizard (null when none, or once defined). `data` is
   *  the wizard's own snapshot; the API stores it without looking inside. */
  draft?: { data: unknown; savedAt: string; savedById: string | null } | null;
  /** For an undefined version: the nearest earlier defined version of the same key, the
   *  source the wizard pre-fills from on an upgrade. Null when there is none. */
  previousDefinition: {
    templateVersion: number;
    definitionJson: StoredDefinition;
  } | null;
}

@Injectable({
  providedIn: 'root',
})
export class AdminTemplatesService implements DataHydrationSource {
  private http = inject(HttpClient);

  public readonly templates = signal<AdminTemplateItem[]>([]);
  public readonly resourceKey = 'admin-templates';

  /** Both roles that reach the templates surface hydrate it: ADMIN (validates uploads) and
   *  SUPERVISOR (uploads and defines them, and needs to see their gate state). */
  public canHydrate(context: DataHydrationContext): boolean {
    return (
      context.profile?.role === APP_ROLES.ADMIN ||
      context.profile?.role === APP_ROLES.SUPERVISOR
    );
  }

  public async pullAllAndCache(): Promise<void> {
    try {
      const templates = await firstValueFrom(
        this.http.get<AdminTemplateItem[]>(`${environment.apiUrl}/templates`),
      );
      this.templates.set(templates);
    } catch (e) {
      console.error('Failed to fetch templates:', e);
      throw e;
    }
  }

  public async fetchAll(): Promise<void> {
    await this.pullAllAndCache();
  }

  public async createTemplate(
    templateKey: string,
    changeNote: string,
    file: File,
  ): Promise<void> {
    const formData = new FormData();
    formData.append('templateKey', templateKey);
    formData.append('changeNote', changeNote);
    formData.append('file', file);

    await firstValueFrom(
      this.http.post(`${environment.apiUrl}/templates`, formData),
    );
    await this.fetchAll();
  }

  /** Read-only: the template's CURRENT stored definition (or null for a never-defined
   *  template). The Define page hits this on open to decide defined-vs-undefined and, when
   *  defined, hydrate the read-only recap from the authoritative stored shape — NOT from
   *  re-extracted tokens (fidelity: show what was saved, not what the workbook holds now). */
  public async getDefinition(id: string): Promise<TemplateDefinitionDetail> {
    return firstValueFrom(
      this.http.get<TemplateDefinitionDetail>(
        `${environment.apiUrl}/templates/${id}/definition`,
      ),
    );
  }

  /** Read-only: the workbook's extracted tokens, for the describe screen. */
  public async getTokens(id: string): Promise<ExtractedToken[]> {
    return firstValueFrom(
      this.http.get<ExtractedToken[]>(
        `${environment.apiUrl}/templates/${id}/tokens`,
      ),
    );
  }

  /** Submit the ops-authored description. Resolves on 200 (definition written);
   *  rejects with the server's per-check reason on a 4xx gate rejection.
   *
   *  On success it REFRESHES the cached `templates` list (like createTemplate/
   *  deprecateTemplate do) so the row's `definitionJson` — which drives the View-vs-Define
   *  action — reflects the just-saved definition immediately, rather than showing a stale
   *  "Define" until the next manual reload (#2). */
  public async defineTemplate(
    id: string,
    dto: DefineTemplateDto,
  ): Promise<unknown> {
    const result = await firstValueFrom(
      this.http.put(`${environment.apiUrl}/templates/${id}/definition`, dto),
    );
    await this.fetchAll();
    return result;
  }

  /** Keep the wizard's work in progress (unvalidated) so it can be resumed later. */
  public async saveDraft(id: string, draft: unknown): Promise<string> {
    const res = await firstValueFrom(
      this.http.put<{ savedAt: string }>(
        `${environment.apiUrl}/templates/${id}/draft`,
        { draft },
      ),
    );
    await this.fetchAll();
    return res.savedAt;
  }

  /** Throw the saved work in progress away. */
  public async discardDraft(id: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${environment.apiUrl}/templates/${id}/draft`),
    );
    await this.fetchAll();
  }

  public async deprecateTemplate(id: string): Promise<void> {
    await firstValueFrom(
      this.http.patch(`${environment.apiUrl}/templates/${id}/deprecate`, {}),
    );
    await this.fetchAll();
  }

  /** Delete a template version. A supervisor can only remove a never-defined one (the undo
   *  for a wrong upload); an ADMIN removes any version together with its reports and
   *  files, and must give a `reason` whenever that removes data. */
  public async deleteTemplate(id: string, reason?: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${environment.apiUrl}/templates/${id}`, {
        body: reason ? { reason } : {},
      }),
    );
    await this.fetchAll();
  }

  /** ADMIN-only, read-only: what deleting this version would take with it. */
  public async getDeleteImpact(id: string): Promise<TemplateDeleteImpact> {
    return firstValueFrom(
      this.http.get<TemplateDeleteImpact>(
        `${environment.apiUrl}/templates/${id}/delete-impact`,
      ),
    );
  }

  /** ADMIN clears the validation gate: the version becomes usable for reports and retires
   *  the one it replaces. Refreshes the list so the badge and actions settle immediately. */
  public async approveTemplate(id: string): Promise<void> {
    await firstValueFrom(
      this.http.patch(`${environment.apiUrl}/templates/${id}/approve`, {}),
    );
    await this.fetchAll();
  }

  /** ADMIN refuses the version with a reason the uploader sees on the list. Terminal —
   *  the retry path is a new version upload. */
  public async rejectTemplate(id: string, reason: string): Promise<void> {
    await firstValueFrom(
      this.http.patch(`${environment.apiUrl}/templates/${id}/reject`, {
        reason,
      }),
    );
    await this.fetchAll();
  }
}
