import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { AppRole } from '@portal/core/constants/app.constants';
import { HelpCardComponent } from '@portal/features/help/components/help-card/help-card.component';

@Component({
  selector: 'app-help-inspection-execution-section',
  standalone: true,
  imports: [HelpCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-help-card eyebrow="Inspection" title="Inspecting pipes">
      <ul class="space-y-2">
        @if (role === 'INSPECTOR') {
          <li>
            <strong>Signature first:</strong> save your signature before
            anything else. Until then you cannot change any report.
          </li>
        }
        <li>
          <strong>Start:</strong> Start Inspection moves the report to In
          Inspection.
        </li>
        <li>
          <strong>Report tabs:</strong> Summary (stage, next step and what is
          missing, statistics, files), Pipes, Approvals, Specs (report fields of
          the template) and Activity.
        </li>
        <li>
          <strong>Specs:</strong> use Edit Info while the report is In
          Inspection. Fields marked System (customer, report number, PO,
          inspector, supervisor, dates, signatures) are filled for you.
        </li>
        <li>
          <strong>Table entry:</strong> in the Pipes tab, type like in a
          spreadsheet, on the main report and on the rework report. Enter moves
          down, Tab moves right, F2 edits, Delete clears.
        </li>
        <li>
          <strong>Table tools:</strong> Ctrl+D repeats down, Ctrl+R repeats
          across, or drag the corner square. Copy and paste with Excel, Ctrl+Z
          to undo, full screen button (Esc to leave).
        </li>
        <li>
          <strong>Values:</strong> invalid pasted values are skipped. Decimals
          accept a comma, dates use YYYY-MM-DD. Pictures and tool lists are
          filled in the pipe form.
        </li>
        <li>
          <strong>Pipe form:</strong> Inspect opens one pipe. It saves while you
          type; Save Inspection checks the required fields.
        </li>
        <li>
          <strong>Decision:</strong> Pass, Rework, Scrap or Hold, when the
          template has a decision field.
        </li>
        <li>
          <strong>Read-only pipes:</strong> submitted or approved pipes are
          locked. The history icon shows return notes.
        </li>
      </ul>
    </app-help-card>
  `,
})
export class HelpInspectionExecutionSectionComponent {
  @Input() role!: AppRole;
}
