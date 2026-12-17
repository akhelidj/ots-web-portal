import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-offline-sync-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Offline" title="Working without a connection">
      <ul class="space-y-2">
        @if (role === 'CUSTOMER') {
          <li>
            <strong>Viewing:</strong> reports already loaded stay readable and
            refresh when you reconnect.
          </li>
          <li>
            <strong>Online:</strong> export and signing need a connection.
          </li>
        }
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>Works offline:</strong> on reports already loaded on the
            device: status changes, pipes, results, submit, approve, return and
            rework.
          </li>
          <li>
            <strong>Sync:</strong> changes are sent when the connection returns.
            The header shows what is waiting; a dot shows each pipe's state.
          </li>
          <li>
            <strong>Sync conflicts:</strong> if someone else changed the same
            record, or the server refused your change, review it and choose
            which version to keep, or try again. Later entries on that record
            wait until you do.
          </li>
          <li>
            <strong>Online only:</strong> first sign in, password, creating a
            report, export, signatures, files and pictures, templates, equipment
            management, branding and deleting a report.
          </li>
        }
      </ul>
    </app-help-card>
  `,
})
export class HelpOfflineSyncSectionComponent {
  @Input() role!: AppRole;
}
