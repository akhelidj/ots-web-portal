import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-files-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Documents" title="Files and pictures">
      <ul class="space-y-2">
        <li>
          <strong>Attachments:</strong> upload a document or take a photo.
          Optional. They can be removed until the report is Approved or Closed.
        </li>
        <li>
          <strong>Picture fields:</strong> PNG or JPEG, 5 MB maximum, one per
          field. They are placed in the exported document.
        </li>
        <li><strong>Online:</strong> both need a connection.</li>
      </ul>
    </app-help-card>
  `,
})
export class HelpFilesSectionComponent {
  @Input() role!: AppRole;
}
