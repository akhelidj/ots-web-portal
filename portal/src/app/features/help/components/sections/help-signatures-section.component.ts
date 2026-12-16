import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-signatures-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Signatures" title="Signing">
      <ul class="space-y-2">
        @if (role === 'INSPECTOR') {
          <li>
            <strong>Your signature:</strong> save it once. It is applied when
            you submit.
          </li>
        }
        @if (role === 'SUPERVISOR' || role === 'ADMIN') {
          <li>
            <strong>Your signature:</strong> save it in Settings, My Signature.
            It is applied when you approve. You never sign report by report.
          </li>
        }
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>Kept as signed:</strong> changing your saved signature does
            not change reports already submitted or approved.
          </li>
          <li>
            <strong>Customer:</strong> if the template asks for it, the customer
            signs each report once it is Approved or Closed.
          </li>
        }
        @if (role === 'CUSTOMER') {
          <li>
            <strong>Signing:</strong> once a report is Approved or Closed, sign
            it from the report or from Signature pending on your list. The
            signature applies to that report only.
          </li>
        }
        <li>
          <strong>Export:</strong> a missing required signature blocks the
          export. This is the most common reason the Export button is
          unavailable.
        </li>
        <li><strong>Reopened report:</strong> the customer signs again.</li>
        <li><strong>Online:</strong> signing needs a connection.</li>
      </ul>
    </app-help-card>
  `,
})
export class HelpSignaturesSectionComponent {
  @Input() role!: AppRole;
}
