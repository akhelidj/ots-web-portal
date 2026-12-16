import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-report-lifecycle-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Reports" title="Report lifecycle">
      <div class="overflow-x-auto">
        <table class="w-full text-left">
          <thead>
            <tr class="text-neutral-900">
              <th class="py-2 pr-4 font-semibold">Status</th>
              <th class="py-2 pr-4 font-semibold">Meaning</th>
              <th class="py-2 pr-4 font-semibold">Moved forward by</th>
            </tr>
          </thead>
          <tbody>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Draft</td>
              <td class="py-2 pr-4">Just created.</td>
              <td class="py-2 pr-4">Receiver</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Received</td>
              <td class="py-2 pr-4">Material received.</td>
              <td class="py-2 pr-4">Receiver</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Ready for Cleaning</td>
              <td class="py-2 pr-4">Waiting for cleaning.</td>
              <td class="py-2 pr-4">Receiver</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Ready for Inspection</td>
              <td class="py-2 pr-4">Waiting for the inspector.</td>
              <td class="py-2 pr-4">Inspector</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">In Inspection</td>
              <td class="py-2 pr-4">Results are entered.</td>
              <td class="py-2 pr-4">Inspector (submits pipes)</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Pending Approval</td>
              <td class="py-2 pr-4">Under review.</td>
              <td class="py-2 pr-4">Supervisor</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Approved</td>
              <td class="py-2 pr-4">
                Locked. Customer signature and export possible.
              </td>
              <td class="py-2 pr-4"></td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Closed</td>
              <td class="py-2 pr-4">Finished or stopped. Locked.</td>
              <td class="py-2 pr-4"></td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">On Hold</td>
              <td class="py-2 pr-4">Suspended.</td>
              <td class="py-2 pr-4">Supervisor (Release Hold)</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul class="space-y-2">
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>Buttons:</strong> the main button at the top of the report
            is the next step. Other steps are under More. An Admin can do every
            step.
          </li>
          <li>
            <strong>Hold:</strong> needs a reason. An Inspector can hold a
            report that is In Inspection. A Supervisor or Admin can hold one at
            any time before it is Closed. Release Hold returns to the previous
            status.
          </li>
        }
        @if (role === 'SUPERVISOR' || role === 'ADMIN') {
          <li>
            <strong>Close:</strong> possible from any status, even before
            approval. A report closed without approval shows no approver and no
            supervisor signature.
          </li>
          <li>
            <strong>Reopen:</strong> an Approved report goes back to In
            Inspection. A Closed report goes back to Approved or In Inspection.
            A reason is required.
          </li>
        }
        <li>
          <strong>Revisions:</strong> reopening creates a new revision and
          clears the customer signature. Approved pipes become editable again.
          Past revisions are kept.
        </li>
        <li>
          <strong>Locked:</strong> an Approved or Closed report cannot be
          edited: data, pipes, files and pictures.
        </li>
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>History:</strong> the Activity tab shows who did what, when
            and why.
          </li>
          <li>
            <strong>Two people at once:</strong> if someone else saved the
            record first, your save is refused instead of overwriting theirs.
          </li>
        }
      </ul>
    </app-help-card>
  `,
})
export class HelpReportLifecycleSectionComponent {
  @Input() role!: AppRole;
}
