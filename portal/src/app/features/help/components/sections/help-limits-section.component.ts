import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-limits-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Good to know" title="Before reporting a problem">
      <div class="overflow-x-auto">
        <table class="w-full text-left">
          <thead>
            <tr class="text-neutral-900">
              <th class="py-2 pr-4 font-semibold">What you see</th>
              <th class="py-2 pr-4 font-semibold">Check</th>
            </tr>
          </thead>
          <tbody>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Export unavailable</td>
              <td class="py-2 pr-4">
                Is the report Approved or Closed? Are all required signatures
                there? Are you online?
              </td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Report cannot be edited</td>
              <td class="py-2 pr-4">
                It is Approved or Closed: it must be reopened.
              </td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Specs cannot be edited</td>
              <td class="py-2 pr-4">Is the report In Inspection?</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Pipe is read-only</td>
              <td class="py-2 pr-4">
                It is submitted or approved: it must be returned.
              </td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Cannot add or remove pipes</td>
              <td class="py-2 pr-4">Has the inspection already started?</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Inspector cannot save anything</td>
              <td class="py-2 pr-4">Has the inspector saved a signature?</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Approval refused</td>
              <td class="py-2 pr-4">
                Are all required fields filled? Has the approver saved a
                signature?
              </td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Template missing</td>
              <td class="py-2 pr-4">
                Is it active, defined and approved? Are you online?
              </td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Unexpected statistic</td>
              <td class="py-2 pr-4">Check the template rule.</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">No follow-up report</td>
              <td class="py-2 pr-4">
                Does the template have a follow-up rule, and do the results
                match it?
              </td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Change not visible to others</td>
              <td class="py-2 pr-4">
                Is it still waiting to sync, or in Sync conflicts?
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="font-semibold text-neutral-900">What Trackline does not do</p>
      <ul class="space-y-2">
        <li><strong>Messages:</strong> no emails or notifications.</li>
        <li>
          <strong>Verdict:</strong> no overall compliant or not result, and no
          automatic check of measurements against limits.
        </li>
        <li>
          <strong>Equipment:</strong> no calibration or quantity tracking.
        </li>
        <li>
          <strong>Layout:</strong> the Excel layout cannot be edited here: it
          comes from the uploaded file.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpLimitsSectionComponent {
  @Input() role!: AppRole;
}
