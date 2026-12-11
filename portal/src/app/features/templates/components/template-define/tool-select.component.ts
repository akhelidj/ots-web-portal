import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EquipmentService } from '@portal/features/equipment/services/equipment.service';

/** One category of the picker: its equipment names, each listed once. */
export interface ToolNameGroup {
  label: string;
  names: string[];
}

/**
 * The equipment picker of the Define wizard: shows the WHOLE inventory (grouped by category)
 * so the author can say which piece of equipment a "List of tools" token stands for. The
 * choice is the equipment's NAME; a report then offers that equipment's batch / serial numbers.
 *
 * A name already chosen that the inventory no longer lists (renamed, deactivated, deleted)
 * stays visible and selected, so opening an older template never silently drops it.
 */
@Component({
  selector: 'app-tool-select',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <select
      class="field-control"
      [ngModel]="value"
      (ngModelChange)="valueChange.emit($event)"
      [attr.aria-label]="ariaLabel"
      [attr.data-testid]="testid"
    >
      <option value="">Select equipment...</option>
      @for (group of groups(); track group.label) {
        <optgroup [label]="group.label">
          @for (name of group.names; track name) {
            <option [value]="name">{{ name }}</option>
          }
        </optgroup>
      }
      @if (isUnlisted()) {
        <option [value]="value">{{ value }} (not in the list)</option>
      }
    </select>
  `,
})
export class ToolSelectComponent implements OnInit {
  /** The chosen equipment name; '' when none yet. */
  @Input() value = '';
  @Input() ariaLabel = 'Equipment';
  @Input() testid: string | null = null;
  @Output() valueChange = new EventEmitter<string>();

  private equipment = inject(EquipmentService);

  /** Active equipment by category, one entry per name (several rows may share a name). */
  readonly groups = computed<ToolNameGroup[]>(() =>
    this.equipment.pickerGroups().map((group) => ({
      label: group.label,
      names: [...new Set(group.tools.map((tool) => tool.name))].sort((a, b) =>
        a.localeCompare(b),
      ),
    })),
  );

  ngOnInit(): void {
    if (!this.equipment.loaded()) void this.equipment.load();
  }

  isUnlisted(): boolean {
    if (!this.value) return false;
    return !this.groups().some((group) => group.names.includes(this.value));
  }
}
