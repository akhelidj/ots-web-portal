import { CommonModule } from '@angular/common';
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { LocalTransitionLog } from '@portal/core/offline/models/types';

@Component({
  selector: 'app-inspection-report-transition-history',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './inspection-report-transition-history.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    class: 'block w-full',
  },
})
export class InspectionReportTransitionHistoryComponent {
  /** Off on a customer's screen: stages only, never who handled them. */
  @Input() showNames = true;
  @Input() logs: (LocalTransitionLog & { userName?: string })[] = [];
}
