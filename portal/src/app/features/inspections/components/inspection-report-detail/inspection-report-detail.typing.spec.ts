/**
 * On a phone the fixed tab bar steps aside while a text field has focus (the keyboard is up).
 */
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { InspectionReportDetailComponent } from './inspection-report-detail.component';
import { InspectionReportsService } from '@portal/features/inspections/services/inspection-reports.service';
import { ChildReportsService } from '@portal/features/inspections/services/child-reports.service';
import { SessionService } from '@portal/core/auth/services/session.service';
import { ReportValidationService } from '@portal/core/validation/services/report-validation.service';
import { OutboxLocalRepo } from '@portal/core/offline/repos/outbox-local.repo';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';
import { UserLocalRepo } from '@portal/core/offline/repos/user-local.repo';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { ApprovalBatchLocalRepo } from '@portal/core/offline/repos/approval-batch-local.repo';
import { BatchSerialNumberLocalRepo } from '@portal/core/offline/repos/batch-serial-number-local.repo';
import { UserPreferencesService } from '@portal/core/services/user-preferences.service';

describe('InspectionReportDetailComponent typing state', () => {
  afterEach(() => TestBed.resetTestingModule());

  function create(): InspectionReportDetailComponent {
    const loose = { useValue: {} };
    TestBed.configureTestingModule({
      imports: [InspectionReportDetailComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 'ir-1' } } },
        },
        { provide: HttpClient, ...loose },
        { provide: InspectionReportsService, ...loose },
        { provide: ChildReportsService, ...loose },
        { provide: SessionService, ...loose },
        { provide: ReportValidationService, ...loose },
        { provide: OutboxLocalRepo, ...loose },
        { provide: ConnectivityService, ...loose },
        { provide: UserLocalRepo, ...loose },
        { provide: CustomerLocalRepo, ...loose },
        { provide: ApprovalBatchLocalRepo, ...loose },
        { provide: BatchSerialNumberLocalRepo, ...loose },
        { provide: UserPreferencesService, ...loose },
      ],
    });
    return TestBed.createComponent(InspectionReportDetailComponent)
      .componentInstance;
  }

  const focus = (tag: string) =>
    ({ target: document.createElement(tag) }) as unknown as FocusEvent;

  it('is on while an input has focus and off when focus leaves', () => {
    const c = create() as unknown as {
      typing: () => boolean;
      onFocusIn: (e: FocusEvent) => void;
      onFocusOut: () => void;
    };
    expect(c.typing()).toBe(false);
    c.onFocusIn(focus('input'));
    expect(c.typing()).toBe(true);
    c.onFocusOut();
    expect(c.typing()).toBe(false);
  });

  it('stays off for a button', () => {
    const c = create() as unknown as {
      typing: () => boolean;
      onFocusIn: (e: FocusEvent) => void;
    };
    c.onFocusIn(focus('button'));
    expect(c.typing()).toBe(false);
  });
});
