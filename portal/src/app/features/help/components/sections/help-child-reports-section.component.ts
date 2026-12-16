import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-child-reports-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card
      eyebrow="Follow-up reports"
      title="Rework, scrap and hold reports"
    >
      <ul class="space-y-2">
        <li>
          <strong>Automatic:</strong> created for the pipes that match the
          template rule. One rule per template; the type is Rework, Scrap or
          Hold.
        </li>
        <li>
          <strong>Number:</strong> the parent number plus a suffix, for example
          _rework.
        </li>
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>Updates:</strong> pipes are added or removed when results
            change. An empty draft follow-up is deleted.
          </li>
          <li>
            <strong>Steps:</strong> Draft, In Inspection, Pending Approval,
            Approved, Closed. The Inspector starts and submits; the Supervisor
            approves, returns (with a reason) or closes. Open it from the
            report.
          </li>
          <li>
            <strong>Entry:</strong> pipes can be edited only while it is In
            Inspection, and cannot be marked Rework again. Notes go in Findings
            &amp; Notes.
          </li>
          <li>
            <strong>Main report:</strong> it is approved on its own pipes and
            does not wait for the follow-up.
          </li>
        }
        @if (role === 'CUSTOMER') {
          <li>
            <strong>Visibility:</strong> follow-ups of your reports appear in
            your list and in the report.
          </li>
        }
      </ul>
    </app-help-card>
  `,
})
export class HelpChildReportsSectionComponent {
  @Input() role!: AppRole;
}
