import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ReportStatistic } from '@portal/core/offline/models/types';

/**
 * Statistic cards. The cards are COMPUTED from the report's serials by the
 * template's statistic rules (ADR-0015) — plus, on reports that predate them, the
 * free-entry statistics typed under ADR-0013, kept as history. A card that lists serials is
 * clickable and emits the statistic so the parent can open the serials modal; one without
 * is static. A manual statistic (typed, no rule) shows an input for those who may edit.
 * `variant` only changes the chrome (ops cards vs. the customer document grid).
 */
@Component({
  selector: 'app-report-statistics',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './report-statistics.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block w-full' },
})
export class ReportStatisticsComponent {
  @Input() statistics: ReportStatistic[] = [];
  @Input() variant: 'ops' | 'customer' = 'ops';

  /** May the user type a manual statistic's value? (Same right as editing the header.) */
  @Input() canEditManual = false;

  @Output() statisticOpen = new EventEmitter<ReportStatistic>();
  @Output() manualSave = new EventEmitter<{ field: string; value: string }>();

  protected saveManual(stat: ReportStatistic, raw: string): void {
    const field = stat.manualField;
    const value = raw.trim();
    if (!field || value === (stat.value === '-' ? '' : stat.value)) return;
    this.manualSave.emit({ field, value });
  }

  protected open(stat: ReportStatistic): void {
    if (stat.serials.length > 0) this.statisticOpen.emit(stat);
  }
}
