import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-account-settings-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Account" title="Sign in and settings">
      <ul class="space-y-2">
        <li>
          <strong>Password:</strong> accounts are created by an Admin with a
          temporary password, to change at first sign in (8 characters minimum).
          Change it later in Settings.
        </li>
        <li>
          <strong>Forgot password:</strong> there is no self-service link: ask
          an Admin.
        </li>
        @if (role !== 'CUSTOMER' && role !== 'RECEIVER') {
          <li>
            <strong>My Signature:</strong> draw it in Settings and use Replace
            signature to change it. Needs a connection.
          </li>
        }
        <li>
          <strong>Settings:</strong> connection status, Compact View and
          password.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpAccountSettingsSectionComponent {
  @Input() role!: AppRole;
}
