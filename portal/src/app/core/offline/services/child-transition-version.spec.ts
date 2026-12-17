/**
 * A queued rework report move is sent with the version the server has by then:
 * an earlier queued change to the same record (notes) raises it.
 */
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';

import { environment } from '@app-env/environment';
import { OutboxItem } from '@portal/core/offline/models/types';
import { OutboxService } from '@portal/core/offline/services/outbox.service';
import { SyncDispatcherService } from '@portal/core/offline/services/sync-dispatcher.service';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import { UserLocalRepo } from '@portal/core/offline/repos/user-local.repo';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { InspectionReportLocalRepo } from '@portal/core/offline/repos/inspection-report-local.repo';
import { SerialNumberLocalRepo } from '@portal/core/offline/repos/serial-number-local.repo';
import { ChildReportLocalRepo } from '@portal/core/offline/repos/child-report-local.repo';
import { ApprovalBatchLocalRepo } from '@portal/core/offline/repos/approval-batch-local.repo';
import { BatchSerialNumberLocalRepo } from '@portal/core/offline/repos/batch-serial-number-local.repo';
import { SessionService } from '@portal/core/auth/services/session.service';

/**
 * In-memory stand-in for the IndexedDB-backed OutboxLocalRepo. Implements only
 * the methods that OutboxService.processQueue and SyncDispatcherService.dispatch
 * touch. Clones on read and write to mimic IndexedDB value (structured-clone)
 * semantics, so callers never share a reference with the store.
 */
class FakeOutboxLocalRepo {
  private readonly store = new Map<string, OutboxItem>();

  private clone(item: OutboxItem): OutboxItem {
    // OutboxItem is plain JSON data; a JSON round-trip is an exact deep clone and
    // avoids relying on structuredClone (not exposed as a jsdom global here).
    return JSON.parse(JSON.stringify(item)) as OutboxItem;
  }

  async getById(id: string): Promise<OutboxItem | null> {
    const found = this.store.get(id);
    return found ? this.clone(found) : null;
  }

  async getPendingItems(): Promise<OutboxItem[]> {
    return [...this.store.values()]
      .filter((i) => i.status === 'PENDING')
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      )
      .map((i) => this.clone(i));
  }

  async getConflictItems(): Promise<OutboxItem[]> {
    return [...this.store.values()]
      .filter((i) => i.status === 'CONFLICT')
      .map((i) => this.clone(i));
  }

  async upsert(item: OutboxItem): Promise<void> {
    this.store.set(item.id, this.clone(item));
  }

  async countPendingItems(): Promise<number> {
    return [...this.store.values()].filter((i) => i.status === 'PENDING')
      .length;
  }

  async hasConflictItems(): Promise<boolean> {
    return [...this.store.values()].some((i) => i.status === 'CONFLICT');
  }
}

/** Drain the microtask chain up to the next macrotask (zoneless-safe). */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const TRANSITION_URL = `${environment.apiUrl}/child-reports/cr-1/transition`;

function queuedMove(version: number): OutboxItem {
  return {
    id: 'outbox-1',
    idempotencyKey: 'idem-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
    entityType: 'CHILD_REPORT',
    entityId: 'cr-1',
    operation: 'TRANSITION',
    payload: { toStatus: 'IN_INSPECTION', version },
    status: 'PENDING',
    attemptCount: 0,
    lastError: null,
  };
}

describe('Offline sync: rework report move version', () => {
  let outbox: OutboxService;
  let httpMock: HttpTestingController;
  let localVersion: number;

  beforeEach(() => {
    const noopRepo = {} as unknown;
    localVersion = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: OutboxLocalRepo, useClass: FakeOutboxLocalRepo },
        {
          provide: SessionService,
          useValue: { isAuthenticated: signal(true), profile: signal(null) },
        },
        {
          provide: ChildReportLocalRepo,
          useValue: {
            getById: async () => ({ id: 'cr-1', version: localVersion }),
            upsert: async () => undefined,
          },
        },
        { provide: UserLocalRepo, useValue: noopRepo },
        { provide: CustomerLocalRepo, useValue: noopRepo },
        { provide: InspectionReportLocalRepo, useValue: noopRepo },
        { provide: SerialNumberLocalRepo, useValue: noopRepo },
        { provide: ApprovalBatchLocalRepo, useValue: noopRepo },
        { provide: BatchSerialNumberLocalRepo, useValue: noopRepo },
        OutboxService,
        SyncDispatcherService,
      ],
    });
    outbox = TestBed.inject(OutboxService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  async function send(queued: number): Promise<TestRequest> {
    await outbox.enqueue(queuedMove(queued));
    const processing = outbox.processQueue();
    await flush();
    const req = httpMock.expectOne(TRANSITION_URL);
    req.flush({ id: 'cr-1', version: 9, status: 'IN_INSPECTION' });
    await processing;
    return req;
  }

  it('uses the newer version when an earlier queued change raised it', async () => {
    localVersion = 4;
    const req = await send(3);
    expect(req.request.body.version).toBe(4);
  });

  it('keeps the queued version when the device has nothing newer', async () => {
    localVersion = 2;
    const req = await send(3);
    expect(req.request.body.version).toBe(3);
  });
});
