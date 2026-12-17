/**
 * A change the server refused is not forgotten: it needs the user's decision like a conflict
 * does, and later changes to the same record wait behind it.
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

describe('A change the server refused', () => {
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
    await repo.upsert({
      ...change('first', 'sn-1'),
      status: 'FAILED',
      lastError: 'Bad request',
    });
  });

  afterEach(() => db.close());

  it('is raised for the user to resolve', async () => {
    expect(await repo.hasConflictItems()).toBe(true);
    expect((await repo.getConflictItems()).map((i) => i.id)).toEqual(['first']);

    await outbox.rehydrateCount();
    expect(outbox.hasConflict()).toBe(true);
  });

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
