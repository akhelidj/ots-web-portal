import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-approvals-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Approvals" title="Submitting and approving">
      <ul class="space-y-2">
        <li>
          <strong>Submit:</strong> tick the pipes that are ready and submit them
          as a batch, all at once or a few at a time.
        </li>
        <li>
          <strong>Required:</strong> every required field and the decision must
          be filled, otherwise submission and approval are refused.
        </li>
        <li>
          <strong>Locked:</strong> a submitted pipe cannot be changed unless it
          is returned.
        </li>
        @if (role === 'SUPERVISOR' || role === 'ADMIN') {
          <li>
            <strong>Review:</strong> in the Approvals tab, approve or return all
            or part of a batch while the report is In Inspection or Pending
            Approval. A return needs a reason.
          </li>
          <li>
            <strong>Your signature:</strong> approving applies your saved
            signature. Without one, approval is refused.
          </li>
          <li>
            <strong>Publish to client:</strong> approves a report whose pipes
            are all approved but which is not yet Approved.
          </li>
        }
        <li>
          <strong>Automatic approval:</strong> when every pipe and batch is
          approved, the report becomes Approved. A report cannot be approved any
          other way while a pipe is not approved.
        </li>
        <li>
          <strong>Names on the document:</strong> Inspected by is the last
          person who worked on the report while it was In Inspection. Approved
          by is the person who approved it.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpApprovalsSectionComponent {
  @Input() role!: AppRole;
}
