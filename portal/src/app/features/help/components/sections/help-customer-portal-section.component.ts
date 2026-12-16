import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-customer-portal-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Your portal" title="Finding and reading reports">
      <ul class="space-y-2">
        <li>
          <strong>List:</strong> total, open and closed counts filter your
          reports. Search by PO or serial number, and sort.
        </li>
        <li>
          <strong>Report:</strong> overview and progress, specifications,
          findings, pipes, rework, documents and history.
        </li>
        <li>
          <strong>Keyboard:</strong> left and right arrows change view. With a
          pipe open, up and down (or K and J) change pipe and Esc closes it.
        </li>
        <li><strong>Display:</strong> light or dark.</li>
      </ul>
    </app-help-card>
  `,
})
export class HelpCustomerPortalSectionComponent {
  @Input() role!: AppRole;
}
