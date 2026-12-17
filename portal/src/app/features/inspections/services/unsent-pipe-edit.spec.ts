/**
 * A pipe holding a change the server has not accepted carries a version this device made
 * up. Saving it straight to the server with that number could be accepted and overwrite
 * someone else's entry, so the save must join the queue behind the earlier change.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';

import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { DbService } from '@portal/core/offline/services/db.service';
import { SerialNumberLocalRepo } from '@portal/core/offline/repos/serial-number-local.repo';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';
import { SessionService } from '@portal/core/auth/services/session.service';
import { InspectionReportsService } from '@portal/features/inspections/services/inspection-reports.service';

const UNSENT = ['PENDING', 'CONFLICT', 'ERROR'] as const;

describe('Saving a pipe that has an unsent change', () => {
  let db: DbService;
  let serials: SerialNumberLocalRepo;
  let outbox: OutboxLocalRepo;
  let service: InspectionReportsService;
  let http: HttpTestingController;

  const pipe = (syncState: string): LocalSerialNumber =>
    ({
      id: 'sn-1',
      inspectionReportId: 'ir-1',
      value: 'PIPE-1',
      version: 2,
      inspectionJson: { wall: '0.500' },
      syncState,
    }) as unknown as LocalSerialNumber;

  beforeEach(async () => {
    const factory = new IDBFactory();
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = factory;
    (window as unknown as { indexedDB: IDBFactory }).indexedDB = factory;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ConnectivityService,
          useValue: {
            isOnline: () => true,
            markApiReachable: () => undefined,
            markApiUnreachable: () => undefined,
          },
        },
        {
          provide: SessionService,
          useValue: { isAuthenticated: signal(true), profile: signal(null) },
        },
      ],
    });

    db = TestBed.inject(DbService);
    serials = TestBed.inject(SerialNumberLocalRepo);
    outbox = TestBed.inject(OutboxLocalRepo);
    service = TestBed.inject(InspectionReportsService);
    http = TestBed.inject(HttpTestingController);
    await db.openForTenant('test-tenant');
  });

  afterEach(() => db.close());

  const queued = async () =>
    (await outbox.getPendingItems()).filter((item) => item.entityId === 'sn-1');

  const saves: [string, () => Promise<void>][] = [
    [
      'results',
      () => service.saveSerialNumberInspection('sn-1', { wall: '0.400' }),
    ],
    ['number', () => service.renameSerialNumber('sn-1', 'PIPE-1B')],
  ];

  describe.each(saves)('its %s', (_name, save) => {
    it.each(UNSENT)('are queued, not sent, while %s', async (state) => {
      await serials.upsert(pipe(state));

      await save();

      http.expectNone((request) => request.url.includes('/serial-numbers/'));
      expect(await queued()).toHaveLength(1);
    });

    it('keep a conflict marked as a conflict', async () => {
      await serials.upsert(pipe('CONFLICT'));

      await save();

      expect((await serials.getById('sn-1'))?.syncState).toBe('CONFLICT');
    });
  });
});
