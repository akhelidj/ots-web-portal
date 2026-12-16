import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-requests-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Support" title="Making a request">
      <div class="overflow-x-auto">
        <table class="w-full text-left">
          <thead>
            <tr class="text-neutral-900">
              <th class="py-2 pr-4 font-semibold">Type</th>
              <th class="py-2 pr-4 font-semibold">Definition</th>
              <th class="py-2 pr-4 font-semibold">Handling</th>
            </tr>
          </thead>
          <tbody>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Bug</td>
              <td class="py-2 pr-4">
                The application does not do what this help describes.
              </td>
              <td class="py-2 pr-4">Fixed within the delivered scope.</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">New feature</td>
              <td class="py-2 pr-4">Adding or improving a function.</td>
              <td class="py-2 pr-4">Quoted and accepted before any work.</td>
            </tr>
            <tr class="border-t border-neutral-200 align-top">
              <td class="py-2 pr-4">Rule change</td>
              <td class="py-2 pr-4">
                The application follows the intended rule and you want a
                different one.
              </td>
              <td class="py-2 pr-4">Quoted and accepted before any work.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        For every request give the report number, your role, what you did, what
        you expected, what happened and a screenshot.
      </p>
    </app-help-card>
  `,
})
export class HelpRequestsSectionComponent {
  @Input() role!: AppRole;
}
