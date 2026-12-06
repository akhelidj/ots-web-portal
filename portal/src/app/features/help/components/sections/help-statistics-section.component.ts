import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';

@Component({
  selector: 'app-help-statistics-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <section
      class="rounded-2xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm"
    >
      <p class="text-xs uppercase tracking-[0.1em] text-neutral-500">
        Statistics
      </p>
      <h2 class="mt-2 text-xl tracking-tight text-neutral-900">
        Report statistics
      </h2>
      <ul class="mt-4 space-y-2 text-sm text-neutral-700">
        <li>
          <strong>Automatic:</strong> Statistics (e.g. "Box need repair") are
          defined in the template and worked out from the report's serials. You
          never type them, and they update as serials change.
        </li>
        @if (
          role === 'INSPECTOR' || role === 'SUPERVISOR' || role === 'ADMIN'
        ) {
          <li>
            <strong>Defining them:</strong> In the template wizard, give a
            metadata field the type "statistic", then describe it in the
            Statistics step: which serials it counts (conditions on serial
            fields, against a value or another field) and how to summarise them
            (count, percentage, sum, average, smallest or largest).
          </li>
        }
        <li>
          <strong>Serials:</strong> A statistic with matching serials is
          clickable and opens the list of those serials; one with none is a
          plain figure. Statistics also fill their cell in the exported file.
        </li>
        <li>
          <strong>Older reports:</strong> Statistics typed on reports created
          before this change are kept as they were, read-only.
        </li>
        @if (role === 'CUSTOMER') {
          <li>
            <strong>Your view:</strong> Statistics appear as a read-only grid on
            the report detail.
          </li>
        }
      </ul>
    </section>
  `,
})
export class HelpStatisticsSectionComponent {
  @Input() role!: AppRole;
}
