import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ReportStatistic } from '@portal/core/offline/models/types';

/**
 * Read-only statistic cards. The cards are COMPUTED from the report's serials by the
 * template's statistic rules (ADR-0015) — plus, on reports that predate them, the
 * free-entry statistics typed under ADR-0013, kept as history. A card that lists serials is
 * clickable and emits the statistic so the parent can open the serials modal; one without
 * is static. `variant` only changes the chrome (ops cards vs. the customer document grid).
 */
@Component({
  selector: 'app-report-statistics',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './report-statistics.component.html',
  host: { class: 'block w-full' },
})
export class ReportStatisticsComponent {
  @Input() statistics: ReportStatistic[] = [];
  @Input() variant: 'ops' | 'customer' = 'ops';

  @Output() statisticOpen = new EventEmitter<ReportStatistic>();

  protected open(stat: ReportStatistic): void {
    if (stat.serials.length > 0) this.statisticOpen.emit(stat);
  }
}
