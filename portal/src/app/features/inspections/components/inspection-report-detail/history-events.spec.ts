/**
 * Activity tab entries: batch submits and reviews appear between the status changes, with
 * who did them, built from local data only (so identical online and offline).
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HistoryEntry, mergeBatchEvents } from './history-events';
import { InspectionReportTransitionHistoryComponent } from './sections/inspection-report-transition-history/inspection-report-transition-history.component';

const logs: HistoryEntry[] = [
  {
    id: 'l1',
    fromStatus: 'READY_FOR_INSPECTION',
    toStatus: 'IN_INSPECTION',
    timestamp: '2026-12-08T15:29:00Z',
    userName: 'Anis Khelidj',
  },
  {
    id: 'l2',
    fromStatus: 'IN_INSPECTION',
    toStatus: 'APPROVED',
    timestamp: '2026-12-09T18:16:25Z',
    userName: 'Anis Khelidj',
  },
];

const batch = (over: Record<string, unknown> = {}) => ({
  batch: {
    id: 'b1',
    status: 'APPROVED',
    submittedAt: '2026-12-09T18:14:07Z',
    reviewedAt: '2026-12-09T18:16:08Z',
    notes: null,
    ...over,
  },
  serials: [1, 2, 3, 4],
  submittedByName: 'Arezki Aoulaiche',
  reviewedByName: 'Anis Khelidj',
});

describe('mergeBatchEvents', () => {
  it('puts the submit and the approval between the status changes, newest first', () => {
    const out = mergeBatchEvents(logs, [batch()]);
    expect(out.map((e) => e.id)).toEqual([
      'l2',
      'batch-review-b1',
      'batch-submit-b1',
      'l1',
    ]);
    expect(out[2]).toMatchObject({
      userName: 'Arezki Aoulaiche',
      label: 'Batch submitted, 4 pipes',
    });
    expect(out[1]).toMatchObject({
      userName: 'Anis Khelidj',
      label: 'Batch approved',
    });
  });

  it('a pending batch shows only its submit', () => {
    const out = mergeBatchEvents(
      [],
      [batch({ status: 'SUBMITTED', reviewedAt: null })],
    );
    expect(out.map((e) => e.label)).toEqual(['Batch submitted, 4 pipes']);
  });

  it('a returned batch shows the reason', () => {
    const out = mergeBatchEvents(
      [],
      [batch({ status: 'RETURNED', notes: 'Redo pipe 2' })],
    );
    expect(out[0]).toMatchObject({
      label: 'Batch returned',
      reason: 'Redo pipe 2',
    });
  });

  it('never prints "Unknown" as a name', () => {
    const b = { ...batch(), submittedByName: 'Unknown' };
    expect(mergeBatchEvents([], [b]).at(-1)?.userName).toBe('');
  });

  it('leaves the logs alone when there are no batches', () => {
    expect(mergeBatchEvents(logs, []).map((e) => e.id)).toEqual(['l2', 'l1']);
  });
});

describe('Activity timeline rendering of batch events', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows a batch event as one labelled badge, not a status change', async () => {
    TestBed.configureTestingModule({
      imports: [InspectionReportTransitionHistoryComponent],
    });
    const f: ComponentFixture<InspectionReportTransitionHistoryComponent> =
      TestBed.createComponent(InspectionReportTransitionHistoryComponent);
    f.componentInstance.logs = mergeBatchEvents(logs, [batch()]);
    f.autoDetectChanges();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const badges = [...el.querySelectorAll('[data-testid="batch-event"]')].map(
      (b) => b.textContent?.trim(),
    );
    expect(badges).toEqual(['Batch approved', 'Batch submitted, 4 pipes']);
    expect(el.textContent).toContain('Arezki Aoulaiche');
    expect(el.textContent).toContain('4 Events');
  });
});
