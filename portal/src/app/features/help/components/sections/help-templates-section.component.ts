import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-templates-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Templates" title="Uploading and defining templates">
      <ul class="space-y-2">
        <li>
          <strong>Upload:</strong> an Excel file (.xlsx) containing tags such as
          <code ngNonBindable>{{grade}}</code>, with a name (key) and a change
          note. Uploading under the same key creates a new version.
        </li>
        @if (role === 'SUPERVISOR') {
          <li>
            <strong>Validation:</strong> your upload waits as Pending until an
            Admin approves it. The previous version stays in use. A rejection
            shows its reason; upload a new version.
          </li>
          <li>
            <strong>Delete:</strong> you can delete only a template that is not
            defined and not used.
          </li>
        }
        @if (role === 'ADMIN') {
          <li>
            <strong>Validation:</strong> a Supervisor's upload waits as Pending
            until you approve it. Approving replaces the previous version;
            rejecting needs a reason and is final. Your own uploads are approved
            at once. There is no notification.
          </li>
          <li>
            <strong>Deprecate:</strong> removes a version from new reports. The
            only active version cannot be deprecated.
          </li>
          <li>
            <strong>Delete:</strong> deleting a template also deletes every
            report created with that version. A reason is required.
          </li>
        }
        <li>
          <strong>Usable:</strong> a report can use a version only if it is
          active, defined and approved.
        </li>
        <li>
          <strong>Define:</strong> steps: Detect (tags found), Metadata (report
          fields), Serial (pipe fields), Statistics, Follow-up, Review. You can
          save a draft.
        </li>
        <li>
          <strong>Field types:</strong> text, number, yes / no, choice list,
          date, picture. A yes / no value prints as Yes or No in the Excel and
          PDF export. Report fields only: list of tools, customer signature,
          statistic. Fields can be required.
        </li>
        <li>
          <strong>System fields:</strong> ten must be placed: customer, report
          number, PO, inspector, supervisor, inspection date, inspector and
          supervisor signature, and their two signature dates.
        </li>
        <li>
          <strong>Customer signature:</strong> optional for the customer. It
          needs two more tags, the customer's name and the sign date.
        </li>
        <li>
          <strong>Pipe fields:</strong> exactly one is the serial number. All
          pipe tags must be on one Excel row, which is repeated for each pipe.
        </li>
        <li>
          <strong>Read-only:</strong> a defined version cannot be edited. Upload
          a new one; the definition is pre-filled from the previous version.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpTemplatesSectionComponent {
  @Input() role!: AppRole;
}
