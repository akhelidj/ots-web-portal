import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-exports-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Export" title="Downloading the report">
      <ul class="space-y-2">
        <li>
          <strong>Formats:</strong> PDF or Excel, in the template layout. The
          blank template can also be downloaded.
        </li>
        <li>
          <strong>When:</strong> the report is Approved or Closed and you are
          online.
        </li>
        <li>
          <strong>Rework:</strong> the main report can be exported even if its
          rework is not finished, with rework pipes listed last. When both are
          approved, you get both files in a zip. If only the rework is approved,
          you get the rework file, without the main report signatures.
        </li>
        <li>
          <strong>Scrap and Hold:</strong> these follow-ups have no file of
          their own: their pipes are in the main report.
        </li>
        <li>
          <strong>Attached files:</strong> added to the zip in an attachments
          folder.
        </li>
        <li>
          <strong>Several files:</strong> some templates split long reports
          (drill pipe: 10 pipes per file) or make one file per pipe.
        </li>
        <li>
          <strong>Content:</strong> the report as it is now, with pictures and
          signatures in their cells.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpExportsSectionComponent {
  @Input() role!: AppRole;
}
