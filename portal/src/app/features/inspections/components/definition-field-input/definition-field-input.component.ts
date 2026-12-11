import {
  Component,
  Input,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
} from '@angular/forms';
import { FieldImageComponent } from '../field-image/field-image.component';
import { FieldSchema } from '@portal/core/schemas/drill-pipe-v1.schema';
import {
  toObjectListRow,
  isObjectListRowEmpty,
} from '@portal/core/schemas/object-list-field';
import {
  EquipmentService,
  Tool,
} from '@portal/features/equipment/services/equipment.service';
import { NOT_APPLICABLE } from '@portal/features/equipment/services/tool-numbers';

/**
 * The ONE definition-field renderer — the single type-dispatch primitive shared by the
 * item form (`SerialInspectionReactiveFormComponent`) and the header edit
 * (`InspectionReportHeaderEditComponent`). Given a `FieldSchema` and its bound
 * `AbstractControl`, it renders the correct editor purely by declared TYPE, with no
 * field-name awareness:
 *
 *   - `object-list` (the generic array type) → a structured `{ name, number }` row
 *     editor with add/remove, backed by a `FormArray` — used by ANY array field;
 *   - `boolean` → a tri-state Yes/No/blank `<select>` (the reconciled boolean control:
 *     one control everywhere, tri-state so an unanswered boolean stays distinct from No);
 *   - `select` → an option `<select>` (options passed in, so each host applies its own
 *     filtering, e.g. the item form's excludedDispositions);
 *   - `date` / `number` / text → the matching native `<input>`.
 *
 * The control is bound by INSTANCE (`[formControl]` / `[formGroup]`), so the primitive
 * needs no parent form-group directive and both hosts keep their own form structure.
 * Every single-control editor is associated with a real `<label for>` + `id`; only the
 * object-list (which labels a GROUP, not one control) uses a caption `<span>` — the sole
 * legitimate exception.
 *
 * An object-list the template binds to ONE equipment (`field.tool`) is instead a single
 * dropdown of that equipment's numbers plus N/A, stored as the same one `{ name, number }` row.
 *
 * An unbound object-list also offers "Add from inventory" (ADR-0014): the picked tool's
 * `{ name, number }` (the number is its batch number) is COPIED into a row and shown as
 * read-only text; only a name-only row (e.g. an inspection method) can be typed.
 */
@Component({
  selector: 'app-definition-field-input',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FieldImageComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './definition-field-input.component.html',
})
export class DefinitionFieldInputComponent implements OnInit {
  /** The field to render (type drives the editor). */
  @Input({ required: true }) field!: FieldSchema;
  /** The bound control: a `FormControl` for scalars, a `FormArray` for object-list. */
  @Input({ required: true }) control!: AbstractControl;
  /** Resolved option list for a `select` field (host applies any filtering). */
  @Input() options: string[] = [];
  /**
   * Optional data-testid prefix. When set (e.g. `header-edit`), the primitive emits the
   * testids the header-edit render spec drives (`<prefix>-input-<key>`,
   * `<prefix>-<key>-name-<i>`, …). When empty (the item form), no testids are emitted —
   * the item form's specs address inputs by `id`.
   */
  @Input() testidPrefix = '';
  /** The report the field belongs to; an `image` field uploads its picture there. */
  @Input() reportId = '';

  private fb = inject(FormBuilder);
  private equipment = inject(EquipmentService);

  /** Active inventory tools grouped by category, for the object-list picker. */
  readonly toolGroups = this.equipment.pickerGroups;

  ngOnInit(): void {
    if (this.field.inputType === 'object-list' && !this.equipment.loaded()) {
      void this.equipment.load();
    }
  }

  /** DOM id / label `for`, matching the item form's dot→underscore internal key. */
  get inputId(): string {
    return this.field.key.replace(/\./g, '_');
  }

  /** The scalar control (non-object-list fields). */
  get scalarControl(): FormControl {
    return this.control as FormControl;
  }

  /** The backing FormArray (object-list fields). */
  get rows(): FormArray {
    return this.control as FormArray;
  }

  /** Store the picked (or cleared) picture's id as the field's value. */
  setImage(id: string): void {
    this.scalarControl.setValue(id);
    this.scalarControl.markAsDirty();
  }

  /** What a bound list holds when no number applies. */
  readonly notApplicable = NOT_APPLICABLE;

  /** The number a tool-bound list currently holds ('' when nothing is chosen). */
  selectedNumber(): string {
    return toObjectListRow(this.rows.at(0)?.value).number.trim();
  }

  /**
   * The numbers a tool-bound list offers: those of the bound equipment in the inventory.
   * A number already on the report that the inventory no longer lists stays selectable, so
   * opening an older report never blanks what it holds. (N/A is always offered separately.)
   */
  numberOptions(): string[] {
    const numbers = new Set<string>();
    for (const group of this.toolGroups()) {
      for (const tool of group.tools) {
        if (tool.name === this.field.tool && tool.number.trim() !== '') {
          numbers.add(tool.number.trim());
        }
      }
    }
    const current = this.selectedNumber();
    if (current !== '' && current !== NOT_APPLICABLE) numbers.add(current);
    return [...numbers];
  }

  /** Store the picked number as the list's single `{ name, number }` row; blank clears it. */
  setBoundNumber(number: string): void {
    if (number === '') {
      this.rows.clear();
    } else {
      const row = { name: this.field.tool ?? '', number };
      const first = this.rows.at(0);
      if (first) first.patchValue(row);
      else this.rows.push(this.fb.group(row));
      while (this.rows.length > 1) this.rows.removeAt(1);
    }
    this.rows.markAsDirty();
  }

  /** One array row as a FormGroup (for `[formGroup]` binding in the template). */
  asGroup(row: AbstractControl): FormGroup {
    return row as FormGroup;
  }

  /** A row picked from the inventory carries a batch number, which nobody types or edits. */
  hasBatchNumber(row: AbstractControl): boolean {
    return toObjectListRow(row.value).number.trim() !== '';
  }

  addRow(): void {
    this.rows.push(this.fb.group(toObjectListRow(undefined)));
  }

  /**
   * Copies an inventory tool into the list: into the first blank row if there is one
   * (so an empty seed row isn't left behind), else a new row. A tool already listed
   * is not added twice.
   */
  addFromInventory(toolId: string): void {
    const tool = this.findTool(toolId);
    if (!tool) return;
    const already = this.rows.controls.some((row) => {
      const value = toObjectListRow(row.value);
      return value.name === tool.name && value.number === tool.number;
    });
    if (already) return;
    const blank = this.rows.controls.find((row) =>
      isObjectListRowEmpty(toObjectListRow(row.value)),
    );
    if (blank) {
      blank.patchValue({ name: tool.name, number: tool.number });
      blank.markAsDirty();
    } else {
      this.rows.push(this.fb.group({ name: tool.name, number: tool.number }));
      this.rows.markAsDirty();
    }
  }

  private findTool(toolId: string): Tool | undefined {
    for (const group of this.toolGroups()) {
      const tool = group.tools.find((t) => t.id === toolId);
      if (tool) return tool;
    }
    return undefined;
  }

  removeRow(index: number): void {
    this.rows.removeAt(index);
  }

  // --- testid helpers: null (attribute omitted) when no prefix is configured ---
  testid(suffix: string): string | null {
    return this.testidPrefix ? `${this.testidPrefix}-${suffix}` : null;
  }
}
