/**
 * A change queued behind a conflict is held at once. Automatic sync stops while a conflict
 * is open, so an item left PENDING would be sent unchecked once the conflict is resolved.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { OutboxItem } from '@portal/core/offline/models/types';
import { DbService } from '@portal/core/offline/services/db.service';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import { OutboxService } from '@portal/core/offline/services/outbox.service';
import { SessionService } from '@portal/core/auth/services/session.service';

const change = (id: string, entityId: string): OutboxItem => ({
  id,
  idempotencyKey: id,
  createdAt: new Date().toISOString(),
  entityType: 'SERIAL_NUMBER',
  entityId,
  operation: 'SN_UPDATE_INSPECTION',
  payload: { version: 2 },
  status: 'PENDING',
  attemptCount: 0,
  lastError: null,
});

describe('Queuing a change behind a conflict', () => {
  let db: DbService;
  let repo: OutboxLocalRepo;
  let outbox: OutboxService;

  beforeEach(async () => {
    const factory = new IDBFactory();
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = factory;
    (window as unknown as { indexedDB: IDBFactory }).indexedDB = factory;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionService,
          useValue: { isAuthenticated: signal(true), profile: signal(null) },
        },
      ],
    });
    db = TestBed.inject(DbService);
    repo = TestBed.inject(OutboxLocalRepo);
    outbox = TestBed.inject(OutboxService);
    await db.openForTenant('test-tenant');
    await repo.upsert({ ...change('first', 'sn-1'), status: 'CONFLICT' });
  });

  afterEach(() => db.close());

  it('holds a later change to the same record', async () => {
    await outbox.enqueue(change('second', 'sn-1'));

    expect(await repo.getById('second')).toMatchObject({
      status: 'CONFLICT',
      lastError: 'Dependency is in CONFLICT',
    });
  });

  it('leaves a change to another record waiting to be sent', async () => {
    await outbox.enqueue(change('other', 'sn-2'));

    expect((await repo.getById('other'))?.status).toBe('PENDING');
  });
});
