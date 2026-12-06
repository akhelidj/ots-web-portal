import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface WorkflowTransitionChoice {
  toStatus: string;
  requiresReason: boolean;
  enabled: boolean;
  label?: string;
  disabledReason?: string;
}

export interface WorkflowTransitionRequest {
  transition: WorkflowTransitionChoice;
  reason: string;
}

/**
 * The report's workflow actions, in the page header.
 *
 * One primary button names the next step and runs it in a single click. A step that needs
 * a reason (hold, reopen, anything out of Closed) opens a small popover with the reason box
 * right under the button. The exceptional steps live in a "More" menu. A step that cannot run
 * is disabled and says why. Replaces the old "open a dialog, pick a step, confirm" flow.
 */
@Component({
  selector: 'app-workflow-actions',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './workflow-actions.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block w-full sm:w-auto' },
})
export class WorkflowActionsComponent {
  public readonly transitions = input<WorkflowTransitionChoice[]>([]);
  public readonly canPublish = input(false);
  public readonly isPublishing = input(false);
  /** True while a move to APPROVED must stay blocked (open quality issues). */
  public readonly approveBlocked = input(false);
  public readonly pendingStatus = input<string | null>(null);

  public readonly runTransition = output<WorkflowTransitionRequest>();
  public readonly publish = output<void>();

  protected readonly menuOpen = signal(false);
  protected readonly reasonFor = signal<WorkflowTransitionChoice | null>(null);
  protected reason = '';

  /** The next step: the first one that needs no reason (the exceptional steps need one). */
  protected readonly primary = computed(
    () => this.transitions().find((t) => !t.requiresReason) ?? null,
  );
  protected readonly others = computed(() =>
    this.transitions().filter((t) => t !== this.primary()),
  );
  protected readonly hasMenu = computed(
    () => this.others().length > 0 || (this.canPublish() && !!this.primary()),
  );
  protected readonly publishIsPrimary = computed(
    () => this.canPublish() && !this.primary(),
  );
  /** Why the primary step cannot run right now ('' when it can). */
  protected readonly primaryBlocked = computed(() => {
    const p = this.primary();
    return p ? this.blockedReason(p) : '';
  });

  protected label(t: WorkflowTransitionChoice): string {
    return t.label || t.toStatus;
  }

  protected blockedReason(t: WorkflowTransitionChoice): string {
    if (!t.enabled) return t.disabledReason || 'Not available right now.';
    if (t.toStatus === 'APPROVED' && this.approveBlocked()) {
      return 'Resolve all quality issues before approving.';
    }
    return '';
  }

  protected choose(t: WorkflowTransitionChoice): void {
    this.menuOpen.set(false);
    if (this.blockedReason(t)) return;
    if (t.requiresReason) {
      this.reason = '';
      this.reasonFor.set(t);
      return;
    }
    this.runTransition.emit({ transition: t, reason: '' });
  }

  protected confirmReason(): void {
    const t = this.reasonFor();
    if (!t || !this.reason.trim()) return;
    this.runTransition.emit({ transition: t, reason: this.reason.trim() });
    this.closeReason();
  }

  protected closeReason(): void {
    this.reasonFor.set(null);
    this.reason = '';
  }

  protected doPublish(): void {
    this.menuOpen.set(false);
    if (!this.isPublishing()) this.publish.emit();
  }
}
