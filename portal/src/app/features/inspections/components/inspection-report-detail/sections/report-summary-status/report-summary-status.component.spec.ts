/**
 * Summary status block: stage stepper, what blocks the report (each a link to the tab that
 * fixes it) and progress counts. Real DOM events, autoDetectChanges (zoneless).
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ReportSummaryStatusComponent,
  SummaryTab,
} from './report-summary-status.component';

describe('ReportSummaryStatusComponent', () => {
  let fixture: ComponentFixture<ReportSummaryStatusComponent>;
  let opened: SummaryTab[];

  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      await fixture.whenStable();
    }
  };

  async function render(inputs: Record<string, unknown>) {
    opened = [];
    TestBed.configureTestingModule({ imports: [ReportSummaryStatusComponent] });
    fixture = TestBed.createComponent(ReportSummaryStatusComponent);
    for (const [k, v] of Object.entries(inputs)) {
      fixture.componentRef.setInput(k, v);
    }
    fixture.componentInstance.openTab.subscribe((t) => opened.push(t));
    fixture.autoDetectChanges();
    await settle();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('marks the stages before the current one done, and the current one as the step', async () => {
    await render({ status: 'IN_INSPECTION' });
    const states = Array.from(
      el().querySelectorAll('[data-testid="summary-stages"] li'),
    ).map((li) => li.getAttribute('data-state'));
    const current = states.indexOf('current');
    expect(current).toBeGreaterThan(0);
    expect(states.slice(0, current).every((s) => s === 'done')).toBe(true);
    expect(states.slice(current + 1).every((s) => s === 'upcoming')).toBe(true);
    expect(el().querySelector('[aria-current="step"]')).not.toBeNull();
    expect(el().querySelector('[data-testid="summary-off-track"]')).toBeNull();
  });

  it('says so when the status is outside the standard flow', async () => {
    await render({ status: 'ON_HOLD' });
    expect(
      el().querySelector('[data-testid="summary-off-track"]')?.textContent,
    ).toContain('on hold');
  });

  it('lists each blocker as a link that opens the tab that fixes it', async () => {
    await render({
      status: 'IN_INSPECTION',
      blockers: [
        {
          message: 'Missing disposition on Serial S-1.',
          level: 'BLOCKER',
          tab: 'serials',
        },
      ],
    });
    const btn = el().querySelector(
      '[data-testid="summary-blockers"] button',
    ) as HTMLButtonElement;
    expect(btn.textContent).toContain('Missing disposition on Serial S-1.');
    btn.click();
    await settle();
    expect(opened).toEqual(['serials']);
  });

  it('says nothing is blocking when there are no issues', async () => {
    await render({ status: 'IN_INSPECTION' });
    expect(el().querySelector('[data-testid="summary-clear"]')).not.toBeNull();
    expect(el().querySelector('[data-testid="summary-blockers"]')).toBeNull();
  });

  it('labels the person who closed a never-approved report as Closed by', async () => {
    await render({
      status: 'CLOSED',
      approvedBy: 'Arezki',
      approverLabel: 'Closed by',
    });
    expect(el().textContent).toContain('Closed by Arezki');
    expect(el().textContent).not.toContain('Approved by');
  });

  it('shows pipes and people, no hardcoded result card, and the approvals tile only when asked', async () => {
    await render({
      status: 'IN_INSPECTION',
      serialCount: 4,
      inspectedBy: 'Sidi',
    });
    const text = el().querySelector('[data-testid="summary-progress"]')
      ?.textContent as string;
    expect(text).toContain('Pipes');
    expect(text).toContain('Inspected by Sidi');
    expect(text).not.toContain('With a result');
    expect(text).not.toContain('Awaiting approval');
    expect(
      el().querySelectorAll('[data-testid="summary-statistic"]').length,
    ).toBe(0);

    TestBed.resetTestingModule();
    await render({
      status: 'PENDING_APPROVAL',
      showApprovals: true,
      pendingApprovals: 2,
      pendingPipes: 5,
    });
    expect(el().textContent).toContain('Awaiting approval');
    expect(el().textContent).toContain('5');
    expect(el().textContent).toContain('pipes');
    expect(el().textContent).toContain('in 2 batches');
    const link = Array.from(el().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open Approvals'),
    ) as HTMLButtonElement;
    link.click();
    await settle();
    expect(opened).toEqual(['approvals']);
  });

  it('shows a card for each statistic the template defines', async () => {
    await render({
      status: 'IN_INSPECTION',
      serialCount: 4,
      statistics: [
        { key: 'passed', label: 'Passed', value: '2', hint: 'of 4 pipes' },
        { key: 'rate', label: 'Pass rate', value: '50%', hint: '2 of 4 pipes' },
      ],
    });
    const cards = Array.from(
      el().querySelectorAll('[data-testid="summary-statistic"]'),
    ).map((c) => c.textContent ?? '');
    expect(cards.length).toBe(2);
    expect(cards[0]).toContain('Passed');
    expect(cards[0]).toContain('of 4 pipes');
    expect(cards[1]).toContain('Pass rate');
    expect(cards[1]).toContain('50%');
    expect(cards[1]).toContain('2 of 4 pipes');
  });
});
