/**
 * What the dispatcher sends for each queued operation, and what it does locally with the
 * answer. It pins the behaviour so the handlers can be reorganised without changing it.
 */
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';

import { environment } from '@app-env/environment';
import { OutboxItem } from '@portal/core/offline/models/types';
import { SyncDispatcherService } from '@portal/core/offline/services/sync-dispatcher.service';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import { UserLocalRepo } from '@portal/core/offline/repos/user-local.repo';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { InspectionReportLocalRepo } from '@portal/core/offline/repos/inspection-report-local.repo';
import { SerialNumberLocalRepo } from '@portal/core/offline/repos/serial-number-local.repo';
import { ChildReportLocalRepo } from '@portal/core/offline/repos/child-report-local.repo';
import { ApprovalBatchLocalRepo } from '@portal/core/offline/repos/approval-batch-local.repo';
import { BatchSerialNumberLocalRepo } from '@portal/core/offline/repos/batch-serial-number-local.repo';

const API = environment.apiUrl;

type Row = Record<string, unknown> & { id: string };

/** A local table: remembers its rows and every write, answers the repo calls handlers make. */
class FakeRepo {
  rows = new Map<string, Row>();
  writes: string[] = [];

  seed(...rows: Row[]) {
    for (const r of rows) this.rows.set(r.id, r);
    return this;
  }
  async getById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async upsert(row: Row) {
    this.writes.push(`upsert:${row.id}`);
    this.rows.set(row.id, row);
  }
  async delete(id: string) {
    this.writes.push(`delete:${id}`);
    this.rows.delete(id);
  }
  async remapId(oldId: string, row: Row) {
    this.writes.push(`remap:${oldId}->${row.id}`);
    this.rows.delete(oldId);
    this.rows.set(row.id, row);
  }
  async remapReportId(from: string, to: string) {
    this.writes.push(`remapReport:${from}->${to}`);
  }
  async listByReportId(reportId: string) {
    return [...this.rows.values()].filter((r) => r['reportId'] === reportId);
  }
  async listByBatchId() {
    return [...this.rows.values()];
  }
  async deleteByBatchId(id: string) {
    this.writes.push(`deleteByBatch:${id}`);
  }
  async bulkUpsert(rows: Row[]) {
    this.writes.push(`bulk:${rows.map((r) => r.id).join(',')}`);
  }
  /** Outbox only. */
  async getPendingItems(): Promise<OutboxItem[]> {
    return this.pending;
  }
  pending: OutboxItem[] = [];
}

function item(
  entityType: string,
  operation: string,
  entityId: string,
  payload: Record<string, unknown> = {},
): OutboxItem {
  return {
    id: 'o-1',
    idempotencyKey: 'idem-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    entityType,
    entityId,
    operation,
    payload,
    status: 'PENDING',
    attemptCount: 0,
    lastError: null,
  } as OutboxItem;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('SyncDispatcherService', () => {
  let dispatcher: SyncDispatcherService;
  let http: HttpTestingController;
  let repos: Record<
    'user' | 'outbox' | 'customer' | 'ir' | 'sn' | 'cr' | 'batch' | 'batchSn',
    FakeRepo
  >;

  beforeEach(() => {
    repos = {
      user: new FakeRepo(),
      outbox: new FakeRepo(),
      customer: new FakeRepo(),
      ir: new FakeRepo(),
      sn: new FakeRepo(),
      cr: new FakeRepo(),
      batch: new FakeRepo(),
      batchSn: new FakeRepo(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: UserLocalRepo, useValue: repos.user },
        { provide: OutboxLocalRepo, useValue: repos.outbox },
        { provide: CustomerLocalRepo, useValue: repos.customer },
        { provide: InspectionReportLocalRepo, useValue: repos.ir },
        { provide: SerialNumberLocalRepo, useValue: repos.sn },
        { provide: ChildReportLocalRepo, useValue: repos.cr },
        { provide: ApprovalBatchLocalRepo, useValue: repos.batch },
        { provide: BatchSerialNumberLocalRepo, useValue: repos.batchSn },
        SyncDispatcherService,
      ],
    });
    dispatcher = TestBed.inject(SyncDispatcherService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Dispatches the item and answers each request in turn, matching by method and url.
   * Returns the requests seen and the dispatch result.
   */
  async function run(
    queued: OutboxItem,
    answers: Array<{
      method: string;
      url: string;
      body?: unknown;
      error?: { status: number; message?: string };
    }>,
  ): Promise<{ requests: TestRequest[]; result: unknown; error?: unknown }> {
    const requests: TestRequest[] = [];
    let result: unknown;
    let error: unknown;
    const done = dispatcher
      .dispatch(queued)
      .then((r) => (result = r))
      .catch((e) => (error = e));
    for (const a of answers) {
      await flush();
      const req = http.expectOne(
        (r) => r.method === a.method && r.url === a.url,
      );
      requests.push(req);
      if (a.error) {
        req.flush(
          { message: a.error.message },
          { status: a.error.status, statusText: 'x' },
        );
      } else {
        req.flush(
          ('body' in a ? a.body : {}) as Record<string, unknown> | null,
        );
      }
    }
    await done;
    return { requests, result, error };
  }

  describe('requests', () => {
    const cases: Array<{
      name: string;
      queued: OutboxItem;
      method: string;
      url: string;
      body: unknown;
      reply?: unknown;
    }> = [
      {
        name: 'USER:CREATE',
        queued: item('USER', 'CREATE', 'tmp', { name: 'A' }),
        method: 'POST',
        url: `${API}/users`,
        body: { name: 'A' },
        reply: { id: 'u-1' },
      },
      {
        name: 'USER:SET_ACTIVE',
        queued: item('USER', 'SET_ACTIVE', 'u-1', { isActive: false }),
        method: 'PATCH',
        url: `${API}/users/u-1/active`,
        body: { isActive: false },
        reply: { id: 'u-1' },
      },
      {
        name: 'USER:UPDATE_PROFILE',
        queued: item('USER', 'UPDATE_PROFILE', 'u-1', {
          name: 'N',
          password: 'p',
          extra: 1,
        }),
        method: 'PATCH',
        url: `${API}/users/u-1`,
        body: { name: 'N', password: 'p' },
        reply: { id: 'u-1' },
      },
      {
        name: 'USER:DELETE',
        queued: item('USER', 'DELETE', 'u-1'),
        method: 'DELETE',
        url: `${API}/users/u-1`,
        body: null,
      },
      {
        name: 'CUSTOMER:CREATE',
        queued: item('CUSTOMER', 'CREATE', 'tmp', { name: 'C' }),
        method: 'POST',
        url: `${API}/customers`,
        body: { name: 'C' },
        reply: { id: 'c-1' },
      },
      {
        name: 'CUSTOMER:UPDATE',
        queued: item('CUSTOMER', 'UPDATE', 'c-1', { name: 'C2' }),
        method: 'PATCH',
        url: `${API}/customers/c-1`,
        body: { name: 'C2' },
        reply: { id: 'c-1' },
      },
      {
        name: 'CUSTOMER:SET_ACTIVE',
        queued: item('CUSTOMER', 'SET_ACTIVE', 'c-1', {
          isActive: true,
          version: 2,
          reason: 'r',
          extra: 1,
        }),
        method: 'PATCH',
        url: `${API}/customers/c-1/active`,
        body: { isActive: true, version: 2, reason: 'r' },
        reply: { id: 'c-1' },
      },
      {
        name: 'CUSTOMER:DELETE',
        queued: item('CUSTOMER', 'DELETE', 'c-1'),
        method: 'DELETE',
        url: `${API}/customers/c-1`,
        body: null,
      },
      {
        name: 'INSPECTION_REPORT:CREATE',
        queued: item('INSPECTION_REPORT', 'CREATE', 'tmp', { po: '1' }),
        method: 'POST',
        url: `${API}/inspection-reports`,
        body: { po: '1' },
        reply: { id: 'r-1' },
      },
      {
        name: 'INSPECTION_REPORT:UPDATE',
        queued: item('INSPECTION_REPORT', 'UPDATE', 'r-1', { po: '2' }),
        method: 'PATCH',
        url: `${API}/inspection-reports/r-1`,
        body: { po: '2' },
        reply: { id: 'r-1' },
      },
      {
        name: 'SERIAL_NUMBER:UPDATE',
        queued: item('SERIAL_NUMBER', 'UPDATE', 's-1', {
          value: 'X',
          version: 3,
          extra: 1,
        }),
        method: 'PATCH',
        url: `${API}/serial-numbers/s-1`,
        body: { serialNumber: 'X', version: 3 },
        reply: { id: 's-1', serialNumber: 'X' },
      },
      {
        name: 'SERIAL_NUMBER:SN_UPDATE_INSPECTION',
        queued: item('SERIAL_NUMBER', 'SN_UPDATE_INSPECTION', 's-1', {
          inspectionData: { a: 1 },
          version: 3,
          extra: 1,
        }),
        method: 'PATCH',
        url: `${API}/serial-numbers/s-1`,
        body: { inspectionData: { a: 1 }, version: 3 },
        reply: { id: 's-1', serialNumber: 'X', inspectionData: { a: 1 } },
      },
      {
        name: 'SERIAL_NUMBER:SN_DELETE',
        queued: item('SERIAL_NUMBER', 'SN_DELETE', 's-1'),
        method: 'DELETE',
        url: `${API}/serial-numbers/s-1`,
        body: null,
      },
      {
        name: 'CHILD_REPORT:CREATE',
        queued: item('CHILD_REPORT', 'CREATE', 'tmp', { type: 'REWORK' }),
        method: 'POST',
        url: `${API}/child-reports`,
        body: { type: 'REWORK' },
        reply: { id: 'cr-1' },
      },
      {
        name: 'CHILD_REPORT:SYNC_REWORK',
        queued: item('CHILD_REPORT', 'SYNC_REWORK', 'r-1'),
        method: 'POST',
        url: `${API}/inspection-reports/r-1/child-reports/sync-rework`,
        body: {},
        reply: { id: 'cr-1' },
      },
      {
        name: 'CHILD_REPORT:SN_UPDATE_INSPECTION',
        queued: item('CHILD_REPORT', 'SN_UPDATE_INSPECTION', 'cr-1', {
          serialNumberId: 's-1',
          inspectionData: { a: 1 },
          disposition: 'PASS',
          extra: 1,
        }),
        method: 'PATCH',
        url: `${API}/child-reports/cr-1/serial-numbers/s-1`,
        body: { inspectionData: { a: 1 }, disposition: 'PASS' },
        reply: { id: 'cr-1' },
      },
      {
        name: 'CHILD_REPORT:UPDATE',
        queued: item('CHILD_REPORT', 'UPDATE', 'cr-1', { notes: 'n' }),
        method: 'PATCH',
        url: `${API}/child-reports/cr-1`,
        body: { notes: 'n' },
        reply: { id: 'cr-1' },
      },
    ];

    it.each(cases)(
      '$name sends the documented request',
      async ({ queued, method, url, body, reply }) => {
        repos.cr.seed({ id: 'cr-1' }, { id: 'tmp' });
        const { requests, result, error } = await run(queued, [
          reply === undefined ? { method, url } : { method, url, body: reply },
        ]);
        expect(error).toBeUndefined();
        expect(result).toBe(true);
        expect(requests[0].request.body).toEqual(body);
        expect(requests[0].request.headers.get('Idempotency-Key')).toBe(
          method === 'GET' ? null : 'idem-1',
        );
      },
    );
  });

  describe('local effects', () => {
    it('USER:CREATE swaps the temporary user for the server one and re-points queued changes', async () => {
      repos.user.seed({ id: 'tmp' });
      repos.outbox.pending = [item('USER', 'UPDATE_PROFILE', 'tmp')];
      await run(item('USER', 'CREATE', 'tmp'), [
        { method: 'POST', url: `${API}/users`, body: { id: 'u-1' } },
      ]);
      expect(repos.user.rows.has('tmp')).toBe(false);
      expect(repos.user.rows.get('u-1')).toMatchObject({ syncState: 'CLEAN' });
      expect(repos.outbox.rows.get('o-1')?.['entityId']).toBe('u-1');
    });

    it('CUSTOMER:CREATE re-points queued customer changes and reports naming the customer', async () => {
      repos.customer.seed({ id: 'tmp' });
      repos.outbox.pending = [
        item('CUSTOMER', 'UPDATE', 'tmp'),
        {
          ...item('INSPECTION_REPORT', 'UPDATE', 'r-1', { customerId: 'tmp' }),
          id: 'o-2',
        },
        {
          ...item('INSPECTION_REPORT', 'UPDATE', 'r-2', {
            customerId: 'other',
          }),
          id: 'o-3',
        },
      ];
      await run(item('CUSTOMER', 'CREATE', 'tmp'), [
        { method: 'POST', url: `${API}/customers`, body: { id: 'c-1' } },
      ]);
      expect(repos.customer.writes).toContain('remap:tmp->c-1');
      expect(repos.outbox.rows.get('o-1')?.['entityId']).toBe('c-1');
      expect(
        (repos.outbox.rows.get('o-2')?.['payload'] as Record<string, unknown>)[
          'customerId'
        ],
      ).toBe('c-1');
      expect(repos.outbox.rows.has('o-3')).toBe(false);
    });

    it('INSPECTION_REPORT:CREATE remaps the report, its serials, and queued changes', async () => {
      repos.ir.seed({ id: 'tmp' });
      repos.outbox.pending = [
        item('INSPECTION_REPORT', 'UPDATE', 'tmp'),
        {
          ...item('SERIAL_NUMBER', 'UPDATE', 'tmp', {
            inspectionReportId: 'tmp',
          }),
          id: 'o-2',
        },
        {
          ...item('SERIAL_NUMBER', 'UPDATE', 's-1', {
            inspectionReportId: 'tmp',
          }),
          id: 'o-3',
        },
      ];
      await run(item('INSPECTION_REPORT', 'CREATE', 'tmp'), [
        {
          method: 'POST',
          url: `${API}/inspection-reports`,
          body: { id: 'r-1' },
        },
      ]);
      expect(repos.ir.writes).toContain('remap:tmp->r-1');
      expect(repos.sn.writes).toContain('remapReport:tmp->r-1');
      expect(repos.outbox.rows.get('o-1')?.['entityId']).toBe('r-1');
      expect(repos.outbox.rows.get('o-2')).toMatchObject({
        entityId: 'r-1',
        payload: { inspectionReportId: 'r-1' },
      });
      expect(repos.outbox.rows.get('o-3')).toMatchObject({
        entityId: 's-1',
        payload: { inspectionReportId: 'r-1' },
      });
    });

    it('INSPECTION_REPORT:TRANSITION stores the report, then its available moves', async () => {
      repos.ir.seed({ id: 'r-1', pendingTransitionToStatus: 'APPROVED' });
      await run(
        item('INSPECTION_REPORT', 'TRANSITION', 'r-1', {
          toStatus: 'APPROVED',
        }),
        [
          {
            method: 'POST',
            url: `${API}/inspection-reports/r-1/transitions`,
            body: { id: 'r-1', status: 'APPROVED', version: 5 },
          },
          {
            method: 'GET',
            url: `${API}/inspection-reports/r-1/available-transitions`,
            body: { fromStatus: 'APPROVED', transitions: [] },
          },
        ],
      );
      expect(repos.ir.rows.get('r-1')).toMatchObject({
        status: 'APPROVED',
        syncState: 'SYNCED',
        pendingTransitionToStatus: null,
        availableTransitions: JSON.stringify({
          fromStatus: 'APPROVED',
          transitions: [],
        }),
      });
    });

    it('INSPECTION_REPORT:TRANSITION still succeeds when the available moves cannot be read', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      repos.ir.seed({ id: 'r-1' });
      const { result } = await run(
        item('INSPECTION_REPORT', 'TRANSITION', 'r-1'),
        [
          {
            method: 'POST',
            url: `${API}/inspection-reports/r-1/transitions`,
            body: { id: 'r-1' },
          },
          {
            method: 'GET',
            url: `${API}/inspection-reports/r-1/available-transitions`,
            error: { status: 500 },
          },
        ],
      );
      expect(result).toBe(true);
    });

    it('SERIAL_NUMBER:BULK_CREATE remaps each serial by its client reference', async () => {
      repos.sn.seed({ id: 'tmp-1', value: 'A' });
      repos.outbox.pending = [item('SERIAL_NUMBER', 'UPDATE', 'tmp-1')];
      const { result } = await run(
        item('SERIAL_NUMBER', 'BULK_CREATE', 'x', {
          inspectionReportId: 'r-1',
          items: [{ clientRef: 'tmp-1' }],
        }),
        [
          {
            method: 'POST',
            url: `${API}/inspection-reports/r-1/serial-numbers`,
            body: {
              items: [
                {
                  clientRef: 'tmp-1',
                  id: 's-1',
                  serialNumber: 'A',
                  version: 1,
                },
              ],
            },
          },
        ],
      );
      expect(result).toBe(true);
      expect(repos.sn.rows.get('s-1')).toMatchObject({
        value: 'A',
        inspectionReportId: 'r-1',
        syncState: 'SYNCED',
      });
      expect(repos.outbox.rows.get('o-1')?.['entityId']).toBe('s-1');
    });

    it('SERIAL_NUMBER:BULK_CREATE with no items sends nothing', async () => {
      const result = await dispatcher.dispatch(
        item('SERIAL_NUMBER', 'BULK_CREATE', 'x', {
          inspectionReportId: 'r-1',
          items: [],
        }),
      );
      expect(result).toBe(true);
    });

    it('SERIAL_NUMBER:UPDATE maps the answer onto the local serial', async () => {
      repos.sn.seed({ id: 's-1', keep: 1 });
      await run(
        item('SERIAL_NUMBER', 'UPDATE', 's-1', { value: 'X', version: 1 }),
        [
          {
            method: 'PATCH',
            url: `${API}/serial-numbers/s-1`,
            body: {
              id: 's-1',
              serialNumber: 'X',
              inspectionData: { a: 1 },
              version: 2,
            },
          },
        ],
      );
      const row = repos.sn.rows.get('s-1') as Record<string, unknown>;
      expect(row).toMatchObject({
        keep: 1,
        value: 'X',
        inspectionJson: { a: 1 },
        version: 2,
        syncState: 'SYNCED',
      });
      expect(row['serialNumber']).toBeUndefined();
      expect(row['inspectionData']).toBeUndefined();
    });

    it('CHILD_REPORT:CREATE swaps the temporary rework report and re-points queued changes', async () => {
      repos.cr.seed({ id: 'tmp' });
      repos.outbox.pending = [item('CHILD_REPORT', 'UPDATE', 'tmp')];
      await run(item('CHILD_REPORT', 'CREATE', 'tmp'), [
        { method: 'POST', url: `${API}/child-reports`, body: { id: 'cr-1' } },
      ]);
      expect(repos.cr.rows.has('tmp')).toBe(false);
      expect(repos.cr.rows.get('cr-1')).toMatchObject({ syncState: 'SYNCED' });
      expect(repos.outbox.rows.get('o-1')?.['entityId']).toBe('cr-1');
    });

    it('CHILD_REPORT:SYNC_REWORK removes the local rework report when the server has none', async () => {
      repos.cr.seed({ id: 'cr-1', reportId: 'r-1', type: 'REWORK' });
      await run(item('CHILD_REPORT', 'SYNC_REWORK', 'r-1'), [
        {
          method: 'POST',
          url: `${API}/inspection-reports/r-1/child-reports/sync-rework`,
          body: null,
        },
      ]);
      expect(repos.cr.rows.has('cr-1')).toBe(false);
    });

    it('CHILD_REPORT:TRANSITION sends the newer of the queued and local versions', async () => {
      repos.cr.seed({ id: 'cr-1', version: 4 });
      const { requests } = await run(
        item('CHILD_REPORT', 'TRANSITION', 'cr-1', {
          toStatus: 'X',
          version: 3,
        }),
        [
          {
            method: 'POST',
            url: `${API}/child-reports/cr-1/transition`,
            body: { id: 'cr-1', version: 5 },
          },
        ],
      );
      expect(requests[0].request.body).toEqual({ toStatus: 'X', version: 4 });
      expect(repos.cr.rows.get('cr-1')).toMatchObject({
        version: 5,
        syncState: 'SYNCED',
      });
    });

    it('APPROVAL_BATCH:SUBMIT replaces the temporary batch and re-points queued changes', async () => {
      repos.batch.seed({ id: 'tmp' });
      repos.sn.seed({ id: 's-1' });
      repos.outbox.pending = [item('APPROVAL_BATCH', 'APPROVE', 'tmp')];
      const { requests } = await run(
        item('APPROVAL_BATCH', 'SUBMIT', 'tmp', {
          inspectionReportId: 'r-1',
          serialNumberIds: ['s-1'],
          reportVersion: 2,
          childReportId: 'cr-1',
        }),
        [
          {
            method: 'POST',
            url: `${API}/inspection-reports/r-1/approval-batches`,
            body: {
              batch: {
                id: 'b-1',
                tenantId: 't',
                inspectionReportId: 'r-1',
                status: 'SUBMITTED',
                version: 1,
                serialNumbers: [{ id: 'j-1', serialNumberId: 's-1' }],
              },
            },
          },
        ],
      );
      expect(requests[0].request.body).toEqual({
        serialNumberIds: ['s-1'],
        reportVersion: 2,
        childReportId: 'cr-1',
      });
      expect(repos.batch.rows.has('tmp')).toBe(false);
      expect(repos.batch.rows.get('b-1')).toMatchObject({
        syncState: 'SYNCED',
      });
      expect(repos.batchSn.writes).toEqual(['deleteByBatch:tmp', 'bulk:j-1']);
      expect(repos.outbox.rows.get('o-1')?.['entityId']).toBe('b-1');
      expect(repos.sn.rows.get('s-1')).toMatchObject({ syncState: 'SYNCED' });
    });

    it.each([
      ['APPROVE', 'approve', {}],
      ['RETURN', 'return', { reason: 'bad' }],
    ])(
      'APPROVAL_BATCH:%s posts the review and refreshes the local copies',
      async (op, path, extra) => {
        repos.batch.seed({
          id: 'b-1',
          inspectionReportId: 'r-1',
          childReportId: 'cr-1',
        });
        repos.ir.seed({ id: 'r-1' });
        repos.sn.seed({ id: 's-1' });
        const { requests } = await run(
          item('APPROVAL_BATCH', op, 'b-1', {
            batchVersion: 1,
            reportVersion: 2,
            serialNumberIds: ['s-1'],
            ...extra,
          }),
          [
            {
              method: 'POST',
              url: `${API}/inspection-reports/r-1/approval-batches/b-1/${path}`,
              body: {
                updatedReport: { status: 'PENDING_APPROVAL', version: 3 },
                batch: { status: 'APPROVED', version: 2, notes: 'n' },
              },
            },
            {
              method: 'GET',
              url: `${API}/child-reports/cr-1`,
              body: { id: 'cr-1' },
            },
          ],
        );
        expect(requests[0].request.body).toEqual({
          ...(op === 'RETURN' ? { reason: 'bad' } : {}),
          batchVersion: 1,
          reportVersion: 2,
          serialNumberIds: ['s-1'],
        });
        expect(repos.ir.rows.get('r-1')).toMatchObject({
          status: 'PENDING_APPROVAL',
          version: 3,
          syncState: 'SYNCED',
        });
        expect(repos.batch.rows.get('b-1')).toMatchObject({
          status: 'APPROVED',
          version: 2,
          syncState: 'SYNCED',
          ...(op === 'RETURN' ? { notes: 'n' } : {}),
        });
        expect(repos.sn.rows.get('s-1')).toMatchObject({ syncState: 'SYNCED' });
        expect(repos.cr.rows.get('cr-1')).toMatchObject({
          syncState: 'SYNCED',
        });
      },
    );

    it('APPROVAL_BATCH:APPROVE does nothing when the batch is gone locally', async () => {
      expect(
        await dispatcher.dispatch(item('APPROVAL_BATCH', 'APPROVE', 'gone')),
      ).toBe(true);
    });
  });

  describe('other operations', () => {
    it('answers the ping without a request', async () => {
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
      expect(await dispatcher.dispatch(item('System', 'ping', 'x'))).toBe(true);
    });

    it('returns false for an operation it does not know', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(await dispatcher.dispatch(item('NOPE', 'NOPE', 'x'))).toBe(false);
    });
  });

  describe('failures', () => {
    const tables: Array<[string, keyof typeof repos, string, string]> = [
      ['INSPECTION_REPORT', 'ir', 'UPDATE', `${API}/inspection-reports/e-1`],
      ['SERIAL_NUMBER', 'sn', 'SN_DELETE', `${API}/serial-numbers/e-1`],
      ['CUSTOMER', 'customer', 'UPDATE', `${API}/customers/e-1`],
      ['CHILD_REPORT', 'cr', 'UPDATE', `${API}/child-reports/e-1`],
    ];

    it.each(tables)(
      'a 409 on %s marks the local copy CONFLICT and throws with status 409',
      async (type, table, op, url) => {
        repos[table].seed({ id: 'e-1' });
        const { error } = await run(item(type, op, 'e-1'), [
          {
            method: type === 'SERIAL_NUMBER' ? 'DELETE' : 'PATCH',
            url,
            error: { status: 409, message: 'stale' },
          },
        ]);
        expect(repos[table].rows.get('e-1')).toMatchObject({
          syncState: 'CONFLICT',
        });
        expect(error).toMatchObject({ message: 'stale', status: 409 });
      },
    );

    it.each(tables.filter(([type]) => type !== 'CUSTOMER'))(
      'a 400 on %s marks the local copy ERROR and throws with status 400',
      async (type, table, op, url) => {
        repos[table].seed({ id: 'e-1', pendingTransitionToStatus: 'X' });
        const { error } = await run(item(type, op, 'e-1'), [
          {
            method: type === 'SERIAL_NUMBER' ? 'DELETE' : 'PATCH',
            url,
            error: { status: 400, message: 'no' },
          },
        ]);
        expect(repos[table].rows.get('e-1')).toMatchObject({
          syncState: 'ERROR',
        });
        expect(error).toMatchObject({ message: 'no', status: 400 });
      },
    );

    it('a 403 uses the same path as a 400', async () => {
      repos.ir.seed({ id: 'e-1', pendingTransitionToStatus: 'X' });
      const { error } = await run(item('INSPECTION_REPORT', 'UPDATE', 'e-1'), [
        {
          method: 'PATCH',
          url: `${API}/inspection-reports/e-1`,
          error: { status: 403 },
        },
      ]);
      expect(repos.ir.rows.get('e-1')).toMatchObject({
        syncState: 'ERROR',
        pendingTransitionToStatus: null,
      });
      expect(error).toMatchObject({
        message: 'Application logic error: 403',
        status: 403,
      });
    });

    it('a 409 on a batch marks the batch CONFLICT', async () => {
      repos.batch.seed({ id: 'b-1', inspectionReportId: 'r-1' });
      const { error } = await run(item('APPROVAL_BATCH', 'APPROVE', 'b-1'), [
        {
          method: 'POST',
          url: `${API}/inspection-reports/r-1/approval-batches/b-1/approve`,
          error: { status: 409 },
        },
      ]);
      expect(repos.batch.rows.get('b-1')).toMatchObject({
        syncState: 'CONFLICT',
      });
      expect(error).toMatchObject({
        status: 409,
        message: 'Conflict processing entity',
      });
    });

    it('a 400 on a batch marks the batch ERROR', async () => {
      repos.batch.seed({ id: 'b-1', inspectionReportId: 'r-1' });
      await run(item('APPROVAL_BATCH', 'RETURN', 'b-1'), [
        {
          method: 'POST',
          url: `${API}/inspection-reports/r-1/approval-batches/b-1/return`,
          error: { status: 400 },
        },
      ]);
      expect(repos.batch.rows.get('b-1')).toMatchObject({ syncState: 'ERROR' });
    });

    it('a 409 or 400 on a type with no local state just throws', async () => {
      const { error } = await run(item('USER', 'DELETE', 'u-1'), [
        {
          method: 'DELETE',
          url: `${API}/users/u-1`,
          error: { status: 400, message: 'm' },
        },
      ]);
      expect(error).toMatchObject({ message: 'm', status: 400 });
    });

    it('a server error is rethrown untouched, leaving local state alone', async () => {
      repos.ir.seed({ id: 'e-1' });
      const { error } = await run(item('INSPECTION_REPORT', 'UPDATE', 'e-1'), [
        {
          method: 'PATCH',
          url: `${API}/inspection-reports/e-1`,
          error: { status: 500 },
        },
      ]);
      expect(error).toBeInstanceOf(HttpErrorResponse);
      expect(repos.ir.writes).toEqual([]);
    });
  });
});
