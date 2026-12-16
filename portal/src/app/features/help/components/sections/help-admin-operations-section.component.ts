import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-admin-operations-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Administration" title="Users, customers, reports">
      <ul class="space-y-2">
        <li>
          <strong>Users:</strong> create with email, name, temporary password
          and role. A Customer user needs a customer. Edit, reset the password,
          deactivate or delete. No email is sent: give the password yourself.
        </li>
        <li>
          <strong>Customers:</strong> name (unique), code, email, phone. The
          code starts report numbers. Deactivate (reason required) or delete.
          Deletion asks for confirmation; reports and users stay but lose the
          link.
        </li>
        <li>
          <strong>Branding:</strong> an optional logo (PNG, JPEG or WebP, 1 MB)
          and colour for the customer's portal.
        </li>
        <li>
          <strong>Delete a report:</strong> Admin only, online. A reason is
          required, and its pipes, results, follow-up, batches, signatures and
          files go with it.
        </li>
        <li>
          <strong>Metrics:</strong> turnaround time, time in each stage, per
          report and on average, filtered by customer and period.
        </li>
        <li>
          <strong>Deletions:</strong> cannot be undone from the application.
          Prefer Deactivate or Deprecate.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpAdminOperationsSectionComponent {
  @Input() role!: AppRole;
}
