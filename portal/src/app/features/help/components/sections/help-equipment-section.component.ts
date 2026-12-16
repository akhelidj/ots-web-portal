import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-equipment-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Equipment" title="Tool inventory">
      <ul class="space-y-2">
        @if (role === 'SUPERVISOR' || role === 'ADMIN') {
          <li>
            <strong>Manage:</strong> on the Equipment screen, create categories
            and tools. A tool has a name and one or several batch or serial
            numbers separated by a semicolon. Name and number must be unique
            together.
          </li>
          <li>
            <strong>Remove:</strong> tools can be deactivated or deleted.
            Deleting a category leaves its tools uncategorised.
          </li>
        }
        <li>
          <strong>Fixed tool fields:</strong> pick one of the tool's numbers, or
          N/A.
        </li>
        <li>
          <strong>Tool lists:</strong> type a name or pick from the inventory. A
          batch number can only come from the inventory.
        </li>
        <li>
          <strong>Reports keep a copy:</strong> changing or deleting a tool does
          not change existing reports.
        </li>
        <li>
          <strong>Offline:</strong> the inventory can be read, not managed.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpEquipmentSectionComponent {
  @Input() role!: AppRole;
}
