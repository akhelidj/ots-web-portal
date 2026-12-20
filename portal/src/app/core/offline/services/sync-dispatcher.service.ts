import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, Observable } from 'rxjs';
import { OutboxItem, LocalUser } from '@portal/core/offline/models/types';
import { UserLocalRepo } from '@portal/core/offline/repos/user-local.repo';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { InspectionReportLocalRepo } from '@portal/core/offline/repos/inspection-report-local.repo';
import { SerialNumberLocalRepo } from '@portal/core/offline/repos/serial-number-local.repo';
import { ChildReportLocalRepo } from '@portal/core/offline/repos/child-report-local.repo';
import { ApprovalBatchLocalRepo } from '@portal/core/offline/repos/approval-batch-local.repo';
import { BatchSerialNumberLocalRepo } from '@portal/core/offline/repos/batch-serial-number-local.repo';
import {
  LocalInspectionReport,
  LocalSerialNumber,
  LocalChildReport,
  LocalInspectionApprovalBatch,
  LocalBatchSerialNumber,
  LocalCustomer,
} from '@portal/core/offline/models/types';
import { environment } from '@app-env/environment';
import { ENTITY_TYPES } from '@portal/core/constants/app.constants';

/** The HTTP verbs a handler uses, each carrying the queued item's `Idempotency-Key`. */
interface Http {
  get: <T>(url: string) => Observable<T>;
  post: <T>(url: string, body: unknown) => Observable<T>;
  patch: <T>(url: string, body: unknown) => Observable<T>;
  delete: (url: string) => Observable<unknown>;
}

/** Sends one queued change and updates the device with the answer. True when it is done. */
type Handler = (item: OutboxItem, http: Http) => Promise<boolean>;

type ReviewResponse = {
  updatedReport?: LocalInspectionReport;
  batch?: LocalInspectionApprovalBatch;
};

type ApiSerial = { serialNumber: string; [key: string]: unknown };

const API = environment.apiUrl;

@Injectable({
  providedIn: 'root',
})
export class SyncDispatcherService {
  private http = inject(HttpClient);
  private userRepo = inject(UserLocalRepo);
  private outboxRepo = inject(OutboxLocalRepo);
  private customerRepo = inject(CustomerLocalRepo);
  private irRepo = inject(InspectionReportLocalRepo);
  private snRepo = inject(SerialNumberLocalRepo);
  private crRepo = inject(ChildReportLocalRepo);
  private approvalBatchRepo = inject(ApprovalBatchLocalRepo);
  private batchSnRepo = inject(BatchSerialNumberLocalRepo);

  /** One handler per `ENTITY:OPERATION` the outbox can hold. */
  private readonly handlers: Record<string, Handler> = {
    'USER:CREATE': (i, h) => this.createUser(i, h),
    'USER:SET_ACTIVE': (i, h) => this.setUserActive(i, h),
    'USER:UPDATE_PROFILE': (i, h) => this.updateUserProfile(i, h),
    'USER:DELETE': (i, h) => this.deleteUser(i, h),
    'CUSTOMER:CREATE': (i, h) => this.createCustomer(i, h),
    'CUSTOMER:UPDATE': (i, h) => this.updateCustomer(i, h),
    'CUSTOMER:SET_ACTIVE': (i, h) => this.setCustomerActive(i, h),
    'CUSTOMER:DELETE': (i, h) => this.deleteCustomer(i, h),
    'INSPECTION_REPORT:CREATE': (i, h) => this.createReport(i, h),
    'INSPECTION_REPORT:UPDATE': (i, h) => this.updateReport(i, h),
    'INSPECTION_REPORT:TRANSITION': (i, h) => this.transitionReport(i, h),
    'SERIAL_NUMBER:BULK_CREATE': (i, h) => this.bulkCreateSerials(i, h),
    'SERIAL_NUMBER:UPDATE': (i, h) =>
      this.updateSerial(i, h, {
        serialNumber: i.payload['value'] as string,
        version: i.payload['version'] as number,
      }),
    'SERIAL_NUMBER:SN_UPDATE_INSPECTION': (i, h) =>
      this.updateSerial(i, h, {
        inspectionData: i.payload['inspectionData'],
        version: i.payload['version'] as number,
      }),
    'SERIAL_NUMBER:SN_DELETE': (i, h) => this.deleteSerial(i, h),
    'CHILD_REPORT:CREATE': (i, h) => this.createChildReport(i, h),
    'CHILD_REPORT:SYNC_REWORK': (i, h) => this.syncRework(i, h),
    'CHILD_REPORT:SN_UPDATE_INSPECTION': (i, h) => this.updateChildSerial(i, h),
    'CHILD_REPORT:UPDATE': (i, h) => this.updateChildReport(i, h),
    'CHILD_REPORT:TRANSITION': (i, h) => this.transitionChildReport(i, h),
    'APPROVAL_BATCH:SUBMIT': (i, h) => this.submitBatch(i, h),
    'APPROVAL_BATCH:APPROVE': (i, h) => this.reviewBatch(i, h, 'approve'),
    'APPROVAL_BATCH:RETURN': (i, h) => this.reviewBatch(i, h, 'return'),
    'System:ping': async (i) => {
      // eslint-disable-next-line no-console -- diagnostic ping handler
      console.log(
        `[SyncDispatcher] Simulated success for ping idempotencyKey: ${i.idempotencyKey}`,
      );
      return true;
    },
  };

  /**
   * The HTTP verbs the dispatcher uses, each carrying the queued item's `Idempotency-Key`. The
   * key is minted once at enqueue and survives every retry, so the API can recognise a
   * repeat of a request that already committed and answer it without executing it twice.
   * Scoped per call: other HTTP traffic never carries a key.
   */
  private withIdempotencyKey(key: string | undefined): Http {
    const options = key ? { headers: { 'Idempotency-Key': key } } : {};
    return {
      get: <T>(url: string) => this.http.get<T>(url),
      post: <T>(url: string, body: unknown) =>
        this.http.post<T>(url, body, options),
      patch: <T>(url: string, body: unknown) =>
        this.http.patch<T>(url, body, options),
      delete: (url: string) => this.http.delete(url, options),
    };
  }

  public async dispatch(item: OutboxItem): Promise<boolean> {
    const operationKey = `${item.entityType}:${item.operation}`;
    const handler = this.handlers[operationKey];
    if (!handler) {
      console.error(
        `[SyncDispatcher] No dispatcher implemented yet for operation pattern: ${operationKey}`,
      );
      return false;
    }

    try {
      return await handler(item, this.withIdempotencyKey(item.idempotencyKey));
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 409) {
          await this.markLocalCopy(item, 'CONFLICT');
          throw this.refusal(error, 409, 'Conflict processing entity');
        }
        if (error.status === 400 || error.status === 403) {
          await this.markLocalCopy(item, 'ERROR');
          throw this.refusal(
            error,
            error.status,
            `Application logic error: ${error.status}`,
          );
        }
      }
      throw error;
    }
  }

  // ---- Failures -----------------------------------------------------------------------

  /** The error the outbox reads to file the item as a conflict or a refusal. */
  private refusal(
    error: HttpErrorResponse,
    status: number,
    fallback: string,
  ): Error & { status?: number } {
    const err = new Error(error.error?.message || fallback) as Error & {
      status?: number;
    };
    err.status = status;
    return err;
  }

  /**
   * Marks the record the change was about, so the screen can say so. The change stays queued.
   * A customer refused with 400 or 403 keeps its state: only a conflict marks it.
   */
  private async markLocalCopy(
    item: OutboxItem,
    state: 'CONFLICT' | 'ERROR',
  ): Promise<void> {
    const id = item.entityId;
    switch (item.entityType) {
      case ENTITY_TYPES.INSPECTION_REPORT: {
        const rep = await this.irRepo.getById(id);
        if (!rep) return;
        // A refused move is no longer pending.
        await this.irRepo.upsert(
          state === 'ERROR'
            ? { ...rep, syncState: state, pendingTransitionToStatus: null }
            : { ...rep, syncState: state },
        );
        return;
      }
      case ENTITY_TYPES.SERIAL_NUMBER: {
        const sn = await this.snRepo.getById(id);
        if (sn) await this.snRepo.upsert({ ...sn, syncState: state });
        return;
      }
      case ENTITY_TYPES.CUSTOMER: {
        if (state !== 'CONFLICT') return;
        const cust = await this.customerRepo.getById(id);
        if (cust) {
          await this.customerRepo.upsert({ ...cust, syncState: state });
        }
        return;
      }
      case ENTITY_TYPES.CHILD_REPORT: {
        const cr = await this.crRepo.getById(id);
        if (cr) await this.crRepo.upsert({ ...cr, syncState: state });
        return;
      }
      case ENTITY_TYPES.APPROVAL_BATCH: {
        const batch = await this.approvalBatchRepo.getById(id);
        if (batch) {
          await this.approvalBatchRepo.upsert({
            ...batch,
            syncState: state,
          } as unknown as LocalInspectionApprovalBatch);
        }
        return;
      }
    }
  }

  // ---- Shared steps -------------------------------------------------------------------

  /**
   * A new record got its server id: queued changes that still name the temporary one are
   * pointed at the real one. `edit` returns true when it changed the item.
   */
  private async repointQueued(
    edit: (pending: OutboxItem) => boolean,
  ): Promise<void> {
    for (const pending of await this.outboxRepo.getPendingItems()) {
      if (edit(pending)) await this.outboxRepo.upsert(pending);
    }
  }

  /** Queued changes to the record itself move to its new id. */
  private repointOwn(
    entityType: string,
    from: string,
    to: string,
  ): Promise<void> {
    return this.repointQueued((pending) => {
      if (pending.entityType !== entityType || pending.entityId !== from) {
        return false;
      }
      pending.entityId = to;
      return true;
    });
  }

  /** The API names a serial `serialNumber` and its form `inspectionData`; the device does not. */
  private async storeSerial(id: string, answer: ApiSerial): Promise<void> {
    const mapped = {
      ...answer,
      value: answer.serialNumber,
      inspectionJson: answer['inspectionData'],
    } as Partial<{ serialNumber: unknown }> & {
      value: string;
      [key: string]: unknown;
    };
    delete mapped.serialNumber;
    delete mapped['inspectionData'];

    const existing = await this.snRepo.getById(id);
    await this.snRepo.upsert({
      ...existing,
      ...mapped,
      syncState: 'SYNCED',
    } as unknown as LocalSerialNumber);
  }

  private async markSerialsSynced(ids: string[]): Promise<void> {
    for (const id of ids) {
      const sn = await this.snRepo.getById(id);
      if (sn) await this.snRepo.upsert({ ...sn, syncState: 'SYNCED' });
    }
  }

  private async refreshChildReport(id: string, http: Http): Promise<void> {
    const childReport = await firstValueFrom(
      http.get<LocalChildReport>(`${API}/child-reports/${id}`),
    );
    await this.crRepo.upsert({ ...childReport, syncState: 'SYNCED' });
  }

  // ---- Users --------------------------------------------------------------------------

  private async createUser(item: OutboxItem, http: Http) {
    const created = await firstValueFrom(
      http.post<LocalUser & { temporaryPassword?: string }>(
        `${API}/users`,
        item.payload,
      ),
    );

    // Atomic temporal ID remap
    if (await this.userRepo.getById(item.entityId)) {
      await this.userRepo.upsert({ ...created, syncState: 'CLEAN' });
      await this.userRepo.delete(item.entityId);
    }
    await this.repointOwn(ENTITY_TYPES.USER, item.entityId, created.id);
    return true;
  }

  private async setUserActive(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalUser>(`${API}/users/${item.entityId}/active`, {
        isActive: item.payload['isActive'] as boolean,
      }),
    );
    // Overwrite local UI store with truth and clear syncState
    await this.userRepo.upsert({ ...updated, syncState: 'CLEAN' });
    return true;
  }

  private async updateUserProfile(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalUser>(`${API}/users/${item.entityId}`, {
        name: item.payload['name'],
        password: item.payload['password'], // Will be hashed by server
      }),
    );
    await this.userRepo.upsert({ ...updated, syncState: 'CLEAN' });
    return true;
  }

  private async deleteUser(item: OutboxItem, http: Http) {
    await firstValueFrom(http.delete(`${API}/users/${item.entityId}`));
    await this.userRepo.delete(item.entityId);
    return true;
  }

  // ---- Customers ----------------------------------------------------------------------

  private async createCustomer(item: OutboxItem, http: Http) {
    const created = await firstValueFrom(
      http.post<LocalCustomer>(`${API}/customers`, item.payload),
    );

    if (await this.customerRepo.getById(item.entityId)) {
      await this.customerRepo.remapId(item.entityId, created);
    }

    // The customer's own changes, and reports that name it.
    await this.repointQueued((pending) => {
      let changed = false;
      if (
        pending.entityType === ENTITY_TYPES.CUSTOMER &&
        pending.entityId === item.entityId
      ) {
        pending.entityId = created.id;
        changed = true;
      }
      if (
        pending.entityType === ENTITY_TYPES.INSPECTION_REPORT &&
        pending.payload['customerId'] === item.entityId
      ) {
        pending.payload['customerId'] = created.id;
        changed = true;
      }
      return changed;
    });
    return true;
  }

  private async updateCustomer(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalCustomer>(
        `${API}/customers/${item.entityId}`,
        item.payload,
      ),
    );
    await this.customerRepo.upsert({ ...updated, syncState: 'SYNCED' });
    return true;
  }

  private async setCustomerActive(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalCustomer>(`${API}/customers/${item.entityId}/active`, {
        isActive: item.payload['isActive'] as boolean,
        version: item.payload['version'] as number,
        reason: item.payload['reason'] as string | undefined,
      }),
    );
    await this.customerRepo.upsert({ ...updated, syncState: 'SYNCED' });
    return true;
  }

  private async deleteCustomer(item: OutboxItem, http: Http) {
    await firstValueFrom(http.delete(`${API}/customers/${item.entityId}`));
    await this.customerRepo.delete(item.entityId);
    return true;
  }

  // ---- Inspection reports -------------------------------------------------------------

  private async createReport(item: OutboxItem, http: Http) {
    const created = await firstValueFrom(
      http.post<LocalInspectionReport>(
        `${API}/inspection-reports`,
        item.payload,
      ),
    );

    if (await this.irRepo.getById(item.entityId)) {
      await this.irRepo.remapId(item.entityId, {
        ...created,
        syncState: 'SYNCED',
      });
    }
    await this.snRepo.remapReportId(item.entityId, created.id);

    // The report's own changes, and its serials' changes.
    await this.repointQueued((pending) => {
      let changed = false;
      if (
        pending.entityType === 'INSPECTION_REPORT' &&
        pending.entityId === item.entityId
      ) {
        pending.entityId = created.id;
        changed = true;
      }
      if (
        pending.entityType === 'SERIAL_NUMBER' &&
        pending.payload['inspectionReportId'] === item.entityId
      ) {
        pending.payload['inspectionReportId'] = created.id;
        if (pending.entityId === item.entityId) {
          pending.entityId = created.id;
        }
        changed = true;
      }
      return changed;
    });
    return true;
  }

  private async updateReport(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalInspectionReport>(
        `${API}/inspection-reports/${item.entityId}`,
        item.payload,
      ),
    );
    await this.irRepo.upsert({ ...updated, syncState: 'SYNCED' });
    return true;
  }

  private async transitionReport(item: OutboxItem, http: Http) {
    const moved = await firstValueFrom(
      http.post<LocalInspectionReport>(
        `${API}/inspection-reports/${item.entityId}/transitions`,
        item.payload,
      ),
    );
    const rep = await this.irRepo.getById(item.entityId);
    if (rep) {
      await this.irRepo.upsert({
        ...rep,
        ...moved,
        syncState: 'SYNCED',
        pendingTransitionToStatus: null,
      });
    }
    await this.refreshAvailableTransitions(item.entityId, http);
    return true;
  }

  /** The moves the screen offers next. A failure here never fails the move itself. */
  private async refreshAvailableTransitions(reportId: string, http: Http) {
    try {
      const available = await firstValueFrom(
        http.get<{
          fromStatus: string;
          transitions: { toStatus: string; requiresReason: boolean }[];
        }>(`${API}/inspection-reports/${reportId}/available-transitions`),
      );
      const rep = await this.irRepo.getById(reportId);
      if (rep) {
        await this.irRepo.upsert({
          ...rep,
          availableTransitions: JSON.stringify(available),
        });
      }
    } catch (err) {
      console.error('Failed to update available transitions after sync', err);
    }
  }

  // ---- Serial numbers -----------------------------------------------------------------

  private async bulkCreateSerials(item: OutboxItem, http: Http) {
    const reportId = item.payload['inspectionReportId'] as string;
    const items = item.payload['items'] as Record<string, unknown>[];
    if (!items || items.length === 0) return true;

    const created = await firstValueFrom(
      http.post<{
        items: {
          clientRef: string;
          id: string;
          serialNumber: string;
          version: number;
        }[];
      }>(`${API}/inspection-reports/${reportId}/serial-numbers`, { items }),
    );

    // Remap each returned item by clientRef
    for (const mapped of created.items || []) {
      const tempId = mapped.clientRef;
      const tempSn = await this.snRepo.getById(tempId);
      if (tempSn) {
        await this.snRepo.remapId(tempId, {
          ...tempSn,
          ...mapped,
          value: mapped.serialNumber,
          inspectionReportId: reportId,
          syncState: 'SYNCED',
        } as unknown as LocalSerialNumber);
      }
      await this.repointOwn('SERIAL_NUMBER', tempId, mapped.id);
    }
    return true;
  }

  private async updateSerial(
    item: OutboxItem,
    http: Http,
    body: Record<string, unknown>,
  ) {
    const updated = await firstValueFrom(
      http.patch<ApiSerial>(`${API}/serial-numbers/${item.entityId}`, body),
    );
    await this.storeSerial(item.entityId, updated);
    return true;
  }

  private async deleteSerial(item: OutboxItem, http: Http) {
    await firstValueFrom(http.delete(`${API}/serial-numbers/${item.entityId}`));
    // Already deleted locally, so just return true
    return true;
  }

  // ---- Rework reports -----------------------------------------------------------------

  private async createChildReport(item: OutboxItem, http: Http) {
    const created = await firstValueFrom(
      http.post<LocalChildReport>(`${API}/child-reports`, item.payload),
    );

    if (await this.crRepo.getById(item.entityId)) {
      await this.crRepo.delete(item.entityId);
      await this.crRepo.upsert({ ...created, syncState: 'SYNCED' });
    }
    // Queued downstream changes relying on the old temporary ID
    await this.repointOwn(ENTITY_TYPES.CHILD_REPORT, item.entityId, created.id);
    return true;
  }

  private async syncRework(item: OutboxItem, http: Http) {
    const synced = await firstValueFrom(
      http.post<LocalChildReport | null>(
        `${API}/inspection-reports/${item.entityId}/child-reports/sync-rework`,
        {},
      ),
    );
    if (synced) {
      await this.crRepo.upsert({ ...synced, syncState: 'SYNCED' });
      return true;
    }
    // The server has no rework report any more.
    const local = await this.crRepo.listByReportId(item.entityId);
    const rework = local.find((cr) => cr.type === 'REWORK');
    if (rework) await this.crRepo.delete(rework.id);
    return true;
  }

  private async updateChildSerial(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalChildReport>(
        `${API}/child-reports/${item.entityId}/serial-numbers/${item.payload['serialNumberId']}`,
        {
          inspectionData: item.payload['inspectionData'],
          disposition: item.payload['disposition'],
        },
      ),
    );
    await this.crRepo.upsert({ ...updated, syncState: 'SYNCED' });
    return true;
  }

  private async updateChildReport(item: OutboxItem, http: Http) {
    const updated = await firstValueFrom(
      http.patch<LocalChildReport>(
        `${API}/child-reports/${item.entityId}`,
        item.payload,
      ),
    );
    await this.crRepo.upsert({ ...updated, syncState: 'SYNCED' });
    return true;
  }

  private async transitionChildReport(item: OutboxItem, http: Http) {
    // An earlier queued change to this record (notes) has raised its version since
    // this move was queued; send the version the device holds now.
    const current = await this.crRepo.getById(item.entityId);
    const queued = item.payload['version'] as number;
    const moved = await firstValueFrom(
      http.post<LocalChildReport>(
        `${API}/child-reports/${item.entityId}/transition`,
        { ...item.payload, version: Math.max(queued, current?.version ?? 0) },
      ),
    );
    const rep = await this.crRepo.getById(item.entityId);
    if (rep) {
      await this.crRepo.upsert({ ...rep, ...moved, syncState: 'SYNCED' });
    }
    return true;
  }

  // ---- Approval batches ---------------------------------------------------------------

  private async submitBatch(item: OutboxItem, http: Http) {
    const reportId = item.payload['inspectionReportId'] as string;
    const serialNumberIds = item.payload['serialNumberIds'] as string[];
    const reportVersion = item.payload['reportVersion'] as number;
    const childReportId = item.payload['childReportId'] as string | undefined;

    const created = await firstValueFrom(
      http.post<{
        batch: LocalInspectionApprovalBatch & {
          serialNumbers: Array<{
            id: string;
            serialNumberId: string;
            status?: string;
          }>;
        };
      }>(`${API}/inspection-reports/${reportId}/approval-batches`, {
        serialNumberIds,
        reportVersion,
        childReportId,
      }),
    );

    // Clear local temporary batch and its associations
    await this.approvalBatchRepo.delete(item.entityId);
    await this.batchSnRepo.deleteByBatchId(item.entityId);

    const b = created.batch;
    await this.approvalBatchRepo.upsert({
      id: b.id,
      tenantId: b.tenantId,
      inspectionReportId: b.inspectionReportId,
      childReportId: b.childReportId,
      submittedByUserId: b.submittedByUserId,
      submittedAt: b.submittedAt,
      reviewedByUserId: b.reviewedByUserId,
      reviewedAt: b.reviewedAt,
      status: b.status,
      notes: b.notes,
      version: b.version,
      syncState: 'SYNCED',
    });

    if (b.serialNumbers) {
      const associations: LocalBatchSerialNumber[] = b.serialNumbers.map(
        (sn) => ({
          id: sn.id,
          inspectionApprovalBatchId: b.id,
          serialNumberId: sn.serialNumberId,
        }),
      );
      await this.batchSnRepo.bulkUpsert(associations);
    }

    await this.repointOwn(ENTITY_TYPES.APPROVAL_BATCH, item.entityId, b.id);
    await this.markSerialsSynced(serialNumberIds);
    return true;
  }

  /** Approving and returning a batch differ only in the path and the reason sent. */
  private async reviewBatch(
    item: OutboxItem,
    http: Http,
    verb: 'approve' | 'return',
  ) {
    const batch = await this.approvalBatchRepo.getById(item.entityId);
    if (!batch) return true;

    const body = {
      batchVersion: item.payload['batchVersion'],
      reportVersion: item.payload['reportVersion'],
      serialNumberIds: item.payload['serialNumberIds'],
    };
    const res = await firstValueFrom(
      http.post<ReviewResponse>(
        `${API}/inspection-reports/${batch.inspectionReportId}/approval-batches/${item.entityId}/${verb}`,
        verb === 'return'
          ? {
              reason: item.payload['reason'] || item.payload['notes'], // Fix payload key
              ...body,
            }
          : body,
      ),
    );

    await this.storeReviewedReport(batch.inspectionReportId, res);
    await this.storeReviewedBatch(batch, res, verb);

    const targetSnIds = item.payload['serialNumberIds'] as string[] | undefined;
    const batchSns = await this.batchSnRepo.listByBatchId(item.entityId);
    await this.markSerialsSynced(
      targetSnIds || batchSns.map((b) => b.serialNumberId),
    );

    if (batch.childReportId) {
      await this.refreshChildReport(batch.childReportId, http);
    }
    return true;
  }

  private async storeReviewedReport(reportId: string, res: ReviewResponse) {
    if (!res?.updatedReport) return;
    const localRep = await this.irRepo.getById(reportId);
    if (localRep) {
      await this.irRepo.upsert({
        ...localRep,
        status: res.updatedReport.status,
        version: res.updatedReport.version,
        syncState: 'SYNCED',
      });
    }
  }

  private async storeReviewedBatch(
    batch: LocalInspectionApprovalBatch,
    res: ReviewResponse,
    verb: 'approve' | 'return',
  ) {
    if (res?.batch) {
      await this.approvalBatchRepo.upsert({
        ...batch,
        status: res.batch.status,
        version: res.batch.version,
        ...(verb === 'return' ? { notes: res.batch.notes } : {}),
        syncState: 'SYNCED',
      });
    } else {
      // Fallback for older API versions or if batch not returned
      await this.approvalBatchRepo.upsert({ ...batch, syncState: 'SYNCED' });
    }
  }
}
