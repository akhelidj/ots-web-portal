import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-overview-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Getting started" title="Your role in Trackline">
      <p>
        Trackline follows a tubular inspection report from reception to the
        signed document delivered to the customer.
      </p>
      <ul class="space-y-2">
        @if (role === 'RECEIVER') {
          <li>
            <strong>You:</strong> create reports, register the pipes received
            and move reports up to Ready for Inspection.
          </li>
          <li><strong>Menu:</strong> Reports and Equipment (view).</li>
        }
        @if (role === 'INSPECTOR') {
          <li>
            <strong>You:</strong> inspect pipes, record results and submit them
            for approval.
          </li>
          <li><strong>Menu:</strong> Reports and Equipment (view).</li>
        }
        @if (role === 'SUPERVISOR') {
          <li>
            <strong>You:</strong> review and approve. On reports you have the
            same powers as an Admin. You also upload templates and manage
            equipment.
          </li>
          <li><strong>Menu:</strong> Reports, Templates and Equipment.</li>
        }
        @if (role === 'ADMIN') {
          <li>
            <strong>You:</strong> can do every step, and manage users,
            customers, templates and equipment.
          </li>
          <li>
            <strong>Menu:</strong> Users, Customers, Reports, Templates,
            Equipment and Metrics.
          </li>
        }
        @if (role === 'CUSTOMER') {
          <li>
            <strong>You:</strong> follow your company's reports, export once a
            report is approved and sign it if you wish. Apart from signing,
            everything is read-only.
          </li>
        }
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>Report list:</strong> filter by status (including Open) and
            customer, search by PO or serial number (2 characters minimum), and
            sort.
          </li>
        }
        <li>
          <strong>Install:</strong> Trackline can be installed on a computer,
          tablet or phone from the browser. When a new version is ready, a
          System Update message offers Refresh Now or Later.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpOverviewSectionComponent {
  @Input() role!: AppRole;
}
