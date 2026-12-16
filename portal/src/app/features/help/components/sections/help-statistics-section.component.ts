import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-statistics-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Statistics" title="Report statistics">
      <ul class="space-y-2">
        <li>
          <strong>Calculated:</strong> from the pipes, using rules set in the
          template. They update as results change.
        </li>
        <li>
          <strong>Matching pipes:</strong> select a statistic to see them.
        </li>
        @if (role !== 'CUSTOMER') {
          <li>
            <strong>Manual:</strong> a statistic set to entered manually in the
            template is the only kind you type.
          </li>
          <li>
            <strong>Possible results:</strong> number of matching fields (a pipe
            with two rejected ends counts 2), number of pipes, percentage, sum,
            average, smallest, largest.
          </li>
          <li>
            <strong>Conditions:</strong> is, is not, greater, at least, less, at
            most, contains, one of, empty, not empty, against a value or another
            field. All must be true (AND) or any one (OR).
          </li>
        }
        <li>
          <strong>Older reports:</strong> statistics typed by hand in the past
          are kept, read-only.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpStatisticsSectionComponent {
  @Input() role!: AppRole;
}
