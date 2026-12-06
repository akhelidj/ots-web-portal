/**
 * Workflow actions in the report header: one primary button for the next step, a reason
 * popover only where a reason is required, the rest under "More". Real DOM events with
 * autoDetectChanges (zoneless), never a manual detectChanges.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  WorkflowActionsComponent,
  WorkflowTransitionChoice,
  WorkflowTransitionRequest,
} from './workflow-actions.component';

const START: WorkflowTransitionChoice = {
  toStatus: 'IN_INSPECTION',
  requiresReason: false,
  enabled: true,
  label: 'Start inspection',
};
const HOLD: WorkflowTransitionChoice = {
  toStatus: 'ON_HOLD',
  requiresReason: true,
  enabled: true,
  label: 'Put on hold',
};
const APPROVE: WorkflowTransitionChoice = {
  toStatus: 'APPROVED',
  requiresReason: false,
  enabled: true,
  label: 'Approve',
};

describe('WorkflowActionsComponent', () => {
  let fixture: ComponentFixture<WorkflowActionsComponent>;
  let emitted: WorkflowTransitionRequest[];
  let published: number;

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(id: string) =>
    el().querySelector(`[data-testid="${id}"]`) as T | null;
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      await fixture.whenStable();
    }
  };

  async function render(inputs: {
    transitions?: WorkflowTransitionChoice[];
    canPublish?: boolean;
    approveBlocked?: boolean;
    pendingStatus?: string | null;
  }) {
    emitted = [];
    published = 0;
    TestBed.configureTestingModule({ imports: [WorkflowActionsComponent] });
    fixture = TestBed.createComponent(WorkflowActionsComponent);
    for (const [k, v] of Object.entries(inputs)) {
      fixture.componentRef.setInput(k, v);
    }
    fixture.componentInstance.runTransition.subscribe((r) => emitted.push(r));
    fixture.componentInstance.publish.subscribe(() => published++);
    fixture.autoDetectChanges();
    await settle();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('runs the next step in a single click when no reason is needed', async () => {
    await render({ transitions: [START, HOLD] });
    expect(q('workflow-primary')?.textContent).toContain('Start inspection');
    q('workflow-primary')?.click();
    await settle();
    expect(emitted).toEqual([{ transition: START, reason: '' }]);
    expect(q('workflow-reason')).toBeNull();
  });

  it('asks for a reason in a popover only for the steps that need one, via More', async () => {
    await render({ transitions: [START, HOLD] });
    expect(q('workflow-item-ON_HOLD')).toBeNull(); // menu closed
    q('workflow-more')?.click();
    await settle();
    q('workflow-item-ON_HOLD')?.click();
    await settle();

    expect(emitted).toEqual([]);
    const confirm = q<HTMLButtonElement>('workflow-reason-confirm');
    expect(q('workflow-reason')).not.toBeNull();
    expect(confirm?.disabled).toBe(true); // reason is required

    const box = el().querySelector('textarea') as HTMLTextAreaElement;
    box.value = 'Waiting for the customer';
    box.dispatchEvent(new Event('input'));
    await settle();
    expect(q<HTMLButtonElement>('workflow-reason-confirm')?.disabled).toBe(
      false,
    );
    q('workflow-reason-confirm')?.click();
    await settle();

    expect(emitted).toEqual([
      { transition: HOLD, reason: 'Waiting for the customer' },
    ]);
    expect(q('workflow-reason')).toBeNull();
  });

  it('disables the approval and says why while quality issues remain open', async () => {
    await render({ transitions: [APPROVE], approveBlocked: true });
    expect(q<HTMLButtonElement>('workflow-primary')?.disabled).toBe(true);
    expect(q('workflow-blocked')?.textContent).toContain(
      'Resolve all quality issues',
    );
    q('workflow-primary')?.click();
    await settle();
    expect(emitted).toEqual([]);
  });

  it('shows a disabled step with the server-given reason', async () => {
    await render({
      transitions: [
        { ...START, enabled: false, disabledReason: 'Add at least 1 serial' },
      ],
    });
    expect(q<HTMLButtonElement>('workflow-primary')?.disabled).toBe(true);
    expect(q('workflow-blocked')?.textContent).toContain(
      'Add at least 1 serial',
    );
  });

  it('publishes from the primary slot when there is no step, and from More otherwise', async () => {
    await render({ transitions: [], canPublish: true });
    q('workflow-publish')?.click();
    await settle();
    expect(published).toBe(1);

    TestBed.resetTestingModule();
    await render({ transitions: [START], canPublish: true });
    q('workflow-more')?.click();
    await settle();
    q('workflow-publish')?.click();
    await settle();
    expect(published).toBe(1);
  });

  it('shows the pending-sync note instead of buttons while a step syncs', async () => {
    await render({ transitions: [START], pendingStatus: 'IN_INSPECTION' });
    expect(q('workflow-pending')?.textContent).toContain('IN_INSPECTION');
    expect(q('workflow-primary')).toBeNull();
  });

  it('renders nothing when there is nothing to do', async () => {
    await render({ transitions: [] });
    expect(q('workflow-primary')).toBeNull();
    expect(q('workflow-more')).toBeNull();
  });
});
