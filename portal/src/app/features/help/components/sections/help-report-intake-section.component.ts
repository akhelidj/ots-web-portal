import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-report-intake-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Intake" title="Reports and pipes">
      <ul class="space-y-2">
        <li>
          <strong>Create Report:</strong> choose the customer, the PO number and
          the template. All three are required, and you must be online. The
          report number is automatic: customer code, date and time.
        </li>
        <li>
          <strong>Templates offered:</strong> only the latest approved and
          defined version of each. The report keeps that version for good.
        </li>
        <li>
          <strong>Add pipes:</strong> type or paste the serial numbers, one per
          line, while the report is Draft, Received or Ready for Cleaning. The
          same number cannot appear twice, capitals ignored.
        </li>
        <li>
          <strong>Rename or remove:</strong> pipes can be removed only in Draft,
          Received or Ready for Cleaning. A removal cannot be undone.
        </li>
        <li>
          <strong>Move forward:</strong> Draft, Received, Ready for Cleaning,
          Ready for Inspection.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpReportIntakeSectionComponent {
  @Input() role!: AppRole;
}
