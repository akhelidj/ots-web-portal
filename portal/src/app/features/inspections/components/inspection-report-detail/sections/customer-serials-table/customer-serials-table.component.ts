import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { SectionSchema } from '@portal/core/schemas/drill-pipe-v1.schema';
import { TemplateFormDefinition } from '@portal/core/schemas/definition-to-form-schema';
import { StatusBadgeComponent } from '@portal/shared/components/status-badge/status-badge.component';
import {
  SerialTableColumn,
  SerialTableColumnGroup,
  buildSerialColumnGroups,
  getSerialCellText,
  serialReworkFlag,
} from '../serial-matrix';

/**
 * Read-only, document-style serials matrix for the customer report view. Same
 * definition-driven extraction as the ops table (dotted-key lookup, range-pair
 * collapse, boolean labels) but presented as an engineered read surface — sticky
 * header, quiet seams, tabular numerals — with no editing, selection, or approval
 * affordances. A row click opens the shared read-only serial drawer via
 * `openInspection`.
 */
@Component({
  selector: 'app-customer-serials-table',
  standalone: true,
  imports: [CommonModule, StatusBadgeComponent],
  templateUrl: './customer-serials-table.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    class: 'block w-full min-w-0',
  },
})
export class CustomerSerialsTableComponent implements OnChanges {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  @Input() serials: LocalSerialNumber[] = [];
  /** The serial open in the docked inspector — its row reads as selected and is kept in view. */
  @Input() selectedId: string | null = null;
  /**
   * The report's item-scope form sections (`definitionToFormSchema`) — the SAME
   * adapter the drawer form and ops table consume. Drives every group band,
   * column header, and cell. Empty → only the identity + result columns render.
   */
  @Input() sections: SectionSchema[] = [];
  /**
   * The report's template definition — drives outcome classification (its `outcomes`
   * mapping). Null/absent → every serial classifies as `'other'` (the presentable
   * catch-all), never a raw token. The SAME definition the ops table consumes, so the
   * two result columns can never drift.
   */
  @Input() definition: TemplateFormDefinition | null = null;

  @Output() openInspection = new EventEmitter<LocalSerialNumber>();

  ngOnChanges(changes: SimpleChanges): void {
    // Keyboard ↑/↓ in the inspector walks the serials; keep the selected row on screen.
    if (changes['selectedId'] && this.selectedId) {
      const id = this.selectedId;
      setTimeout(() => {
        this.host.nativeElement
          .querySelector(`[data-sn-id="${CSS.escape(id)}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  // Column groups are derived once per distinct `sections` reference and cached,
  // so the template can read `columnGroups` freely across header + every row
  // without rebuilding the model on each change-detection pass.
  private cachedSectionsRef: SectionSchema[] | null = null;
  private cachedColumnGroups: SerialTableColumnGroup[] = [];

  protected get columnGroups(): SerialTableColumnGroup[] {
    if (this.cachedSectionsRef !== this.sections) {
      this.cachedSectionsRef = this.sections;
      this.cachedColumnGroups = buildSerialColumnGroups(this.sections);
    }
    return this.cachedColumnGroups;
  }

  /** Total rendered columns — serial + every matrix column + result. Drives the
   *  empty-state colspan so it always spans the real table width. */
  protected get totalColumnCount(): number {
    const matrix = this.columnGroups.reduce(
      (sum, g) => sum + g.columns.length,
      0,
    );
    return 2 + matrix; // serial + matrix + result
  }

  /** Render one matrix cell — delegates to the shared definition-driven
   *  derivation so the customer and ops tables can never drift. */
  protected getCellText(sn: LocalSerialNumber, col: SerialTableColumn): string {
    return getSerialCellText(sn, col);
  }

  /** The rework rule's child type for a flagged serial; null (no badge) otherwise. */
  protected reworkFlag(sn: LocalSerialNumber): string | null {
    return serialReworkFlag(sn, this.definition);
  }

  protected trackBySerial(_index: number, sn: LocalSerialNumber): string {
    return sn.id;
  }
}
