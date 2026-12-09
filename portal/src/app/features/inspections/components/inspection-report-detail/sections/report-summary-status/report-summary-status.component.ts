import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { LIFECYCLE_STAGES } from '../../../report-lifecycle-rail/report-lifecycle-rail.component';

/** One thing in the way of moving the report forward (a validation issue, trimmed). */
export interface SummaryBlocker {
  message: string;
  level: 'BLOCKER' | 'WARNING';
  /** Which tab fixes it. */
  tab: 'serials' | 'specs';
}

export type SummaryTab = 'serials' | 'approvals' | 'specs';

/**
 * The Summary tab's status block: where the report stands (stage stepper), what stands in
 * the way (open issues, each a link to the tab that fixes it), and the progress counts.
 * The report's data fields live on the Specs tab; this one answers "what do I do next?".
 */
@Component({
  selector: 'app-report-summary-status',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './report-summary-status.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full' },
})
export class ReportSummaryStatusComponent {
  public readonly status = input.required<string>();
  public readonly blockers = input<SummaryBlocker[]>([]);
  public readonly serialCount = input(0);
  public readonly dispositionCounts = input<Record<string, number>>({});
  public readonly pendingApprovals = input(0);
  public readonly inspectedBy = input('');
  public readonly approvedBy = input('');
  /** 'Closed by' for a report closed without approval. */
  public readonly approverLabel = input('Approved by');
  public readonly showApprovals = input(false);

  public readonly openTab = output<SummaryTab>();

  /** The stages shown as a stepper, each marked done / current / upcoming. */
  protected readonly stages = computed(() => {
    const current = this.status();
    const idx = LIFECYCLE_STAGES.findIndex((s) => s.status === current);
    return LIFECYCLE_STAGES.map((s, i) => ({
      label: s.label,
      state:
        s.status === current
          ? ('current' as const)
          : idx >= 0 && i < idx
            ? ('done' as const)
            : ('upcoming' as const),
    }));
  });

  /** True when the status is outside the standard flow (e.g. On Hold). */
  protected readonly offTrack = computed(
    () => !LIFECYCLE_STAGES.some((s) => s.status === this.status()),
  );

  protected readonly decided = computed(() =>
    Object.values(this.dispositionCounts()).reduce((a, b) => a + b, 0),
  );

  protected readonly dispositions = computed(() =>
    Object.entries(this.dispositionCounts()).filter(([, n]) => n > 0),
  );
}
