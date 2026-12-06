import { CommonModule } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  EventEmitter,
  inject,
  Injector,
  Input,
  Output,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  APP_ROLES,
  SERIAL_STATUSES,
  SYNC_STATES,
} from '@portal/core/constants/app.constants';
import {
  LocalChildReport,
  LocalSerialNumber,
} from '@portal/core/offline/models/types';
import { SectionSchema } from '@portal/core/schemas/drill-pipe-v1.schema';
import { TemplateFormDefinition } from '@portal/core/schemas/definition-to-form-schema';
import {
  SerialTableColumn,
  SerialTableColumnGroup,
  buildSerialColumnGroups,
  getSerialCellText,
  serialReworkFlag,
} from '../serial-matrix';
import {
  coerceCellText,
  fillDirectionPlan,
  fillPlan,
  formatCellValue,
  formatClipboard,
  getJsonValue,
  GridCellRef,
  GridColumnInfo,
  GridRect,
  isGridEditableColumn,
  normalizeRect,
  parseClipboard,
  pasteTargets,
  rectContains,
  setJsonValue,
} from '../serial-grid';

/** One serial's full `inspectionJson` to persist (the API replaces it wholesale). */
export interface GridRowSave {
  id: string;
  data: Record<string, unknown>;
}

interface GridUndoEntry {
  rows: GridRowSave[];
}

/** The few column facts the pure grid helpers need. */
function colInfo(col: SerialTableColumn): GridColumnInfo {
  return {
    fieldKey: col.fieldKey,
    ...(col.inputType ? { inputType: col.inputType } : {}),
    ...(col.options ? { options: col.options } : {}),
  };
}

@Component({
  selector: 'app-inspection-report-serials-table',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './inspection-report-serials-table.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    class: 'block w-full min-w-0',
    '(document:mouseup)': 'onDocumentMouseUp()',
    '(document:keydown.escape)': 'onEscape($event)',
    '(keydown)': 'onGridKeydown($event)',
    '(copy)': 'onGridCopy($event)',
    '(cut)': 'onGridCut($event)',
    '(paste)': 'onGridPaste($event)',
  },
})
export class InspectionReportSerialsTableComponent {
  @Input() serials: LocalSerialNumber[] = [];
  @Input() childReports: LocalChildReport[] = [];
  @Input() userRole = '';
  @Input() searchQuery = '';
  @Input() selectedForApproval: ReadonlySet<string> = new Set<string>();
  @Input() isSubmittingBatch = false;
  @Input() canSubmitBatch = false;
  @Input() isLocked = false;
  @Input() isAllEligibleSelected = false;
  @Input() editingSnId: string | null = null;
  @Input() editingSnValue = '';
  @Input() canInspectInspectionData = false;
  @Input() canEditSerial = false;
  @Input() canRemoveSerial = false;
  @Input() historySerialIds: ReadonlySet<string> = new Set<string>();
  @Input() isCompactMode = false;
  /**
   * The report's item-scope form sections, as produced by `definitionToFormSchema`
   * (the SAME adapter the serial drawer form consumes). Drives every group band,
   * column header, and cell — the table is fully definition-driven, no template is
   * special-cased. Empty → no matrix columns render (identity columns only).
   */
  @Input() sections: SectionSchema[] = [];
  /**
   * The report's template definition — drives outcome classification via its `outcomes`
   * mapping. Null/absent → every serial classifies as `'other'` (the presentable
   * catch-all). The SAME definition the customer table consumes, so the result chips
   * on both surfaces can never drift.
   */
  @Input() definition: TemplateFormDefinition | null = null;

  /**
   * Spreadsheet-style entry (ADR-0016): when true, every matrix cell of an editable serial
   * is edited in place — type, Tab/Enter, paste from Excel, fill down / right, undo.
   * False for customers and whenever the report's inspection data is not editable.
   */
  @Input() gridEditable = false;
  /**
   * Persists the changed rows (online PATCH or offline outbox, one write per serial) and
   * refreshes the list. Rejects with the reason when a write fails.
   */
  @Input() saveRows: ((rows: GridRowSave[]) => Promise<void>) | null = null;

  @Output() searchQueryChange = new EventEmitter<string>();
  @Output() toggleAllEligible = new EventEmitter<void>();
  @Output() submitSelected = new EventEmitter<void>();
  @Output() toggleSelection = new EventEmitter<LocalSerialNumber>();
  @Output() openInspection = new EventEmitter<LocalSerialNumber>();
  @Output() startEdit = new EventEmitter<LocalSerialNumber>();
  @Output() editingSnValueChange = new EventEmitter<string>();
  @Output() saveEdit = new EventEmitter<LocalSerialNumber>();
  @Output() cancelEdit = new EventEmitter<void>();
  @Output() deleteSn = new EventEmitter<LocalSerialNumber>();
  @Output() openHistory = new EventEmitter<LocalSerialNumber>();

  protected readonly APP_ROLES = APP_ROLES;
  protected readonly SERIAL_STATUSES = SERIAL_STATUSES;
  protected readonly SYNC_STATES = SYNC_STATES;

  // Column groups are derived once per distinct `sections` reference and cached, so
  // the template can read `columnGroups` freely (header twice + once per row) without
  // rebuilding the model on every change-detection pass.
  private cachedSectionsRef: SectionSchema[] | null = null;
  private cachedColumnGroups: SerialTableColumnGroup[] = [];

  private cachedSplit = false;
  private cachedGridColumns: SerialTableColumn[] = [];
  private cachedColumnIndex = new Map<string, number>();

  protected get columnGroups(): SerialTableColumnGroup[] {
    // The editable grid gives every field its own column (a Min/Max pair is two cells to
    // type into); the read-only table keeps the composed range column.
    if (
      this.cachedSectionsRef !== this.sections ||
      this.cachedSplit !== this.gridEditable
    ) {
      this.cachedSectionsRef = this.sections;
      this.cachedSplit = this.gridEditable;
      this.cachedColumnGroups = buildSerialColumnGroups(this.sections, {
        splitRanges: this.gridEditable,
      });
      this.cachedGridColumns = this.cachedColumnGroups.flatMap(
        (g) => g.columns,
      );
      this.cachedColumnIndex = new Map(
        this.cachedGridColumns.map((c, i) => [c.id, i]),
      );
    }
    return this.cachedColumnGroups;
  }

  protected get gridColumns(): SerialTableColumn[] {
    void this.columnGroups;
    return this.cachedGridColumns;
  }

  /** The column's position across all groups — the grid's column number. */
  protected colIndex(col: SerialTableColumn): number {
    void this.columnGroups;
    return this.cachedColumnIndex.get(col.id) ?? -1;
  }

  /** Total rendered columns — identity columns + every definition column (compact mode only
   *  tightens padding; it never hides the definition's columns). Drives the empty-state
   *  colspan so it always spans the real table width. */
  protected get totalColumnCount(): number {
    const identity = 2; // serial + result/actions
    const sync = this.userRole !== APP_ROLES.CUSTOMER ? 1 : 0;
    const matrix = this.columnGroups.reduce(
      (sum, g) => sum + g.columns.length,
      0,
    );
    return identity + sync + matrix;
  }

  /** Render one matrix cell — delegates to the shared definition-driven
   *  derivation so the ops and customer tables can never drift. */
  protected getCellText(sn: LocalSerialNumber, col: SerialTableColumn): string {
    return getSerialCellText(sn, col);
  }

  /** `'Rework'` (the rule's child type) only for a serial flagged by the rework trigger
   *  rule; null otherwise, in which case no chip is shown. */
  protected reworkFlag(sn: LocalSerialNumber): string | null {
    return serialReworkFlag(sn, this.definition);
  }

  protected hasHistory(sn: LocalSerialNumber): boolean {
    return this.historySerialIds.has(sn.id);
  }

  // ───────────────────────── Spreadsheet-style grid (ADR-0016) ─────────────────────────

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly activeCell = signal<GridCellRef | null>(null);
  private readonly anchorCell = signal<GridCellRef | null>(null);
  protected readonly editingCell = signal<GridCellRef | null>(null);
  protected readonly editText = signal('');
  protected readonly fillTarget = signal<GridRect | null>(null);
  protected readonly gridStatus = signal<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  );
  protected readonly gridMessage = signal('');
  /** The list fills the whole screen (an overlay, so it also works on phones). */
  protected readonly fullscreen = signal(false);
  /** Rows with a write in flight: the latest typed values, shown until the save lands. */
  private readonly overlay = signal<Map<string, Record<string, unknown>>>(
    new Map(),
  );
  private pendingSaves = 0;
  private undoStack: GridUndoEntry[] = [];
  private dragMode: 'select' | 'fill' | null = null;
  private fillSource: GridRect | null = null;

  protected readonly selection = computed<GridRect | null>(() => {
    const a = this.anchorCell();
    const b = this.activeCell();
    return a && b ? normalizeRect(a, b) : null;
  });

  /** A serial's inspection data can be typed into unless it is already submitted / approved. */
  protected canEditRow(sn: LocalSerialNumber | undefined): boolean {
    return (
      !!sn &&
      this.gridEditable &&
      sn.approvalStatus !== SERIAL_STATUSES.SUBMITTED_FOR_APPROVAL &&
      sn.approvalStatus !== SERIAL_STATUSES.APPROVED
    );
  }

  private rowJson(sn: LocalSerialNumber): Record<string, unknown> | undefined {
    return this.overlay().get(sn.id) ?? sn.inspectionJson;
  }

  /** The cell's text in the grid. */
  protected gridCellText(
    sn: LocalSerialNumber,
    col: SerialTableColumn,
  ): string {
    return formatCellValue(
      getJsonValue(this.rowJson(sn), col.fieldKey),
      colInfo(col),
    );
  }

  protected isSelected(r: number, c: number): boolean {
    const sel = this.selection();
    return !!sel && rectContains(sel, r, c);
  }

  protected isActive(r: number, c: number): boolean {
    const a = this.activeCell();
    return !!a && a.r === r && a.c === c;
  }

  protected isEditing(r: number, c: number): boolean {
    const e = this.editingCell();
    return !!e && e.r === r && e.c === c;
  }

  protected inFillTarget(r: number, c: number): boolean {
    const t = this.fillTarget();
    return !!t && rectContains(t, r, c);
  }

  /** The fill handle sits on the selection's bottom-right cell. */
  protected showFillHandle(r: number, c: number): boolean {
    const sel = this.selection();
    return (
      !!sel &&
      !this.editingCell() &&
      sel.r2 === r &&
      sel.c2 === c &&
      this.canEditRow(this.serials[r])
    );
  }

  /** Roving tabindex: the active cell (or the first one) is the table's one tab stop. */
  protected cellTabIndex(r: number, c: number): number {
    const a = this.activeCell();
    return a ? (a.r === r && a.c === c ? 0 : -1) : r === 0 && c === 0 ? 0 : -1;
  }

  private colAt(c: number): SerialTableColumn | undefined {
    return this.gridColumns[c];
  }

  private focusSoon(selector: string, caretToEnd = false): void {
    afterNextRender(
      () => {
        const el = this.host.nativeElement.querySelector<HTMLElement>(selector);
        el?.focus();
        if (caretToEnd && el instanceof HTMLInputElement) {
          const n = el.value.length;
          try {
            el.setSelectionRange(n, n);
          } catch {
            /* type=date has no selection range */
          }
        }
      },
      { injector: this.injector },
    );
  }

  private focusCell(r: number, c: number): void {
    this.focusSoon(`td[data-grid-r="${r}"][data-grid-c="${c}"]`);
  }

  private clamp(ref: GridCellRef): GridCellRef {
    const maxR = this.serials.length - 1;
    const maxC = this.gridColumns.length - 1;
    return {
      r: Math.max(0, Math.min(ref.r, maxR)),
      c: Math.max(0, Math.min(ref.c, maxC)),
    };
  }

  private moveTo(ref: GridCellRef, extend: boolean): void {
    const next = this.clamp(ref);
    this.activeCell.set(next);
    if (!extend) this.anchorCell.set(next);
    this.focusCell(next.r, next.c);
  }

  // ---- pointer ----

  protected onCellMouseDown(ev: MouseEvent, r: number, c: number): void {
    if (ev.button !== 0 || this.isEditing(r, c)) return;
    this.gridMessage.set('');
    if (this.editingCell()) this.commitEdit();
    const here = { r, c };
    if (ev.shiftKey && this.activeCell()) {
      this.activeCell.set(here);
    } else {
      this.anchorCell.set(here);
      this.activeCell.set(here);
    }
    this.dragMode = 'select';
  }

  protected onCellMouseEnter(r: number, c: number): void {
    if (this.dragMode === 'select') {
      this.activeCell.set({ r, c });
    } else if (this.dragMode === 'fill' && this.fillSource) {
      this.fillTarget.set(this.extendForFill(this.fillSource, r, c));
    }
  }

  /** The selection grown along the dominant axis to reach the hovered cell. */
  private extendForFill(src: GridRect, r: number, c: number): GridRect {
    const dr = r > src.r2 ? r - src.r2 : r < src.r1 ? r - src.r1 : 0;
    const dc = c > src.c2 ? c - src.c2 : c < src.c1 ? c - src.c1 : 0;
    if (dr === 0 && dc === 0) return src;
    if (Math.abs(dr) >= Math.abs(dc)) {
      return dr > 0 ? { ...src, r2: r } : { ...src, r1: r };
    }
    return dc > 0 ? { ...src, c2: c } : { ...src, c1: c };
  }

  protected onFillHandleDown(ev: MouseEvent): void {
    ev.preventDefault();
    ev.stopPropagation();
    const sel = this.selection();
    if (!sel) return;
    this.dragMode = 'fill';
    this.fillSource = sel;
    this.fillTarget.set(sel);
  }

  /** Mouse released anywhere: end a drag-select or apply a fill-handle drag. */
  public onDocumentMouseUp(): void {
    const mode = this.dragMode;
    this.dragMode = null;
    if (mode !== 'fill') return;
    const src = this.fillSource;
    const target = this.fillTarget();
    this.fillSource = null;
    this.fillTarget.set(null);
    if (!src || !target) return;
    this.applyCopies(fillPlan(src, target));
    this.anchorCell.set({ r: target.r1, c: target.c1 });
    this.activeCell.set({ r: target.r2, c: target.c2 });
  }

  protected onHeaderClick(c: number): void {
    if (!this.gridEditable || this.serials.length === 0) return;
    this.anchorCell.set({ r: 0, c });
    this.activeCell.set({ r: this.serials.length - 1, c });
    this.focusCell(0, c);
  }

  protected onCellDblClick(r: number, c: number): void {
    this.openCellEditor({ r, c });
  }

  // ---- keyboard ----

  public onGridKeydown(ev: KeyboardEvent): void {
    if (!this.gridEditable) return;
    const target = ev.target as HTMLElement;
    if (target.closest('[data-grid-editor]')) {
      this.onEditorKeydown(ev);
      return;
    }
    if (!target.closest('td[data-grid-r]')) return;
    const a = this.activeCell() ?? { r: 0, c: 0 };
    const mod = ev.ctrlKey || ev.metaKey;
    const key = ev.key;

    const arrows: Record<string, GridCellRef> = {
      ArrowUp: { r: a.r - 1, c: a.c },
      ArrowDown: { r: a.r + 1, c: a.c },
      ArrowLeft: { r: a.r, c: a.c - 1 },
      ArrowRight: { r: a.r, c: a.c + 1 },
    };
    const arrow = arrows[key];
    if (arrow) {
      ev.preventDefault();
      const edge: Record<string, GridCellRef> = {
        ArrowUp: { r: 0, c: a.c },
        ArrowDown: { r: this.serials.length - 1, c: a.c },
        ArrowLeft: { r: a.r, c: 0 },
        ArrowRight: { r: a.r, c: this.gridColumns.length - 1 },
      };
      this.moveTo(mod ? (edge[key] as GridCellRef) : arrow, ev.shiftKey);
      return;
    }
    if (key === 'Tab') {
      ev.preventDefault();
      this.moveTo(this.nextByTab(a, ev.shiftKey), false);
      return;
    }
    if (key === 'Enter') {
      ev.preventDefault();
      const col = this.colAt(a.c);
      if (col && (col.inputType === 'select' || col.inputType === 'boolean')) {
        this.openCellEditor(a);
      } else {
        this.moveTo({ r: a.r + (ev.shiftKey ? -1 : 1), c: a.c }, false);
      }
      return;
    }
    if (key === 'F2') {
      ev.preventDefault();
      this.openCellEditor(a);
      return;
    }
    if (key === 'Escape') {
      this.anchorCell.set(a);
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      ev.preventDefault();
      this.clearSelection();
      return;
    }
    if (mod && key.toLowerCase() === 'd') {
      ev.preventDefault();
      this.fillSelection('down');
      return;
    }
    if (mod && key.toLowerCase() === 'r') {
      ev.preventDefault();
      this.fillSelection('right');
      return;
    }
    if (mod && key.toLowerCase() === 'z') {
      ev.preventDefault();
      void this.undo();
      return;
    }
    if (mod && key.toLowerCase() === 'a') {
      ev.preventDefault();
      this.anchorCell.set({ r: 0, c: 0 });
      this.activeCell.set({
        r: this.serials.length - 1,
        c: this.gridColumns.length - 1,
      });
      return;
    }
    if (!mod && !ev.altKey && key.length === 1) {
      ev.preventDefault();
      this.typeIntoCell(a, key);
    }
  }

  private nextByTab(a: GridCellRef, back: boolean): GridCellRef {
    const cols = this.gridColumns.length;
    if (!back) {
      return a.c + 1 < cols ? { r: a.r, c: a.c + 1 } : { r: a.r + 1, c: 0 };
    }
    return a.c > 0 ? { r: a.r, c: a.c - 1 } : { r: a.r - 1, c: cols - 1 };
  }

  /** A printable key on a cell: a choice column picks the matching option straight away;
   *  any other column opens the editor holding that character. */
  private typeIntoCell(at: GridCellRef, key: string): void {
    const col = this.colAt(at.c);
    if (!col || !this.canEditCell(at)) return;
    if (col.inputType === 'select' || col.inputType === 'boolean') {
      const res = coerceCellText(key, colInfo(col), true);
      if (res.ok) {
        this.applyCells([{ r: at.r, c: at.c, value: res.value }]);
      } else {
        this.gridMessage.set(`“${key}” is not a choice for ${col.label}.`);
      }
      return;
    }
    this.beginEditing(at, key);
  }

  private canEditCell(at: GridCellRef): boolean {
    const col = this.colAt(at.c);
    return (
      !!col &&
      isGridEditableColumn(colInfo(col)) &&
      this.canEditRow(this.serials[at.r])
    );
  }

  private openCellEditor(at: GridCellRef): void {
    const sn = this.serials[at.r];
    const col = this.colAt(at.c);
    if (!sn || !col || !this.canEditCell(at)) return;
    this.beginEditing(at, this.gridCellText(sn, col));
  }

  private beginEditing(at: GridCellRef, text: string): void {
    this.anchorCell.set(at);
    this.activeCell.set(at);
    this.editText.set(text);
    this.editingCell.set(at);
    this.gridMessage.set('');
    this.focusSoon('[data-grid-editor]', true);
  }

  // ---- serial cell: open on click, sync dot ----

  /** A click anywhere on the serial cell opens the inspection — except on its own controls
   *  (checkbox, rename / remove / history buttons, the rename input), which act on their own. */
  protected onSerialCellClick(ev: MouseEvent, sn: LocalSerialNumber): void {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('input, button, select, textarea, a')) return;
    if (this.editingSnId === sn.id) return;
    this.openInspection.emit(sn);
  }

  /** The sync state as a quiet dot: green once synced, amber while pending, red on trouble. */
  protected syncDotClass(sn: LocalSerialNumber): string {
    switch (sn.syncState) {
      case SYNC_STATES.CONFLICT:
      case SYNC_STATES.ERROR:
        return 'bg-error';
      case SYNC_STATES.PENDING:
        return 'bg-warning';
      default:
        return 'bg-success/50';
    }
  }

  protected syncLabel(sn: LocalSerialNumber): string {
    switch (sn.syncState) {
      case SYNC_STATES.CONFLICT:
        return 'Sync conflict';
      case SYNC_STATES.ERROR:
        return 'Sync error';
      case SYNC_STATES.PENDING:
        return 'Waiting to sync';
      default:
        return 'Synced';
    }
  }

  // ---- full screen ----

  protected toggleFullscreen(): void {
    this.fullscreen.update((on) => !on);
  }

  /** Esc leaves full screen — unless it was already spent closing a cell editor. */
  public onEscape(ev: Event): void {
    if (this.fullscreen() && !ev.defaultPrevented) this.fullscreen.set(false);
  }

  // ---- editor ----

  private onEditorKeydown(ev: KeyboardEvent): void {
    const at = this.editingCell();
    if (!at) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      this.editingCell.set(null);
      this.focusCell(at.r, at.c);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      this.commitEdit({ r: at.r + (ev.shiftKey ? -1 : 1), c: at.c });
    } else if (ev.key === 'Tab') {
      ev.preventDefault();
      this.commitEdit(this.nextByTab(at, ev.shiftKey));
    }
  }

  protected onEditorInput(ev: Event): void {
    this.editText.set((ev.target as HTMLInputElement).value);
  }

  /** A choice made in the dropdown editor commits at once. */
  protected onEditorChange(ev: Event): void {
    this.editText.set((ev.target as HTMLSelectElement).value);
    this.commitEdit();
  }

  protected onEditorBlur(): void {
    if (this.editingCell()) this.commitEdit();
  }

  private commitEdit(moveTo?: GridCellRef): void {
    const at = this.editingCell();
    if (!at) return;
    this.editingCell.set(null);
    const col = this.colAt(at.c);
    if (col) {
      const res = coerceCellText(this.editText(), colInfo(col));
      if (res.ok) {
        this.applyCells([{ r: at.r, c: at.c, value: res.value }]);
      } else {
        this.gridMessage.set(
          `“${this.editText()}” does not fit ${col.label}. Left unchanged.`,
        );
      }
    }
    this.moveTo(moveTo ?? at, false);
  }

  // ---- clipboard ----

  /** Only clipboard events from a grid cell are ours (not the search box above). */
  private inGrid(ev: Event): boolean {
    return !!(ev.target as HTMLElement | null)?.closest?.('td[data-grid-r]');
  }

  public onGridCopy(ev: ClipboardEvent): void {
    if (!this.gridEditable || this.editingCell() || !this.inGrid(ev)) return;
    const sel = this.selection();
    if (!sel || !ev.clipboardData) return;
    const rows: string[][] = [];
    for (let r = sel.r1; r <= sel.r2; r++) {
      const sn = this.serials[r];
      const line: string[] = [];
      for (let c = sel.c1; c <= sel.c2; c++) {
        const col = this.colAt(c);
        line.push(sn && col ? this.gridCellText(sn, col) : '');
      }
      rows.push(line);
    }
    ev.clipboardData.setData('text/plain', formatClipboard(rows));
    ev.preventDefault();
  }

  public onGridCut(ev: ClipboardEvent): void {
    if (!this.gridEditable || this.editingCell() || !this.inGrid(ev)) return;
    this.onGridCopy(ev);
    this.clearSelection();
  }

  public onGridPaste(ev: ClipboardEvent): void {
    if (!this.gridEditable || this.editingCell() || !this.inGrid(ev)) return;
    const text = ev.clipboardData?.getData('text/plain');
    const sel = this.selection();
    if (text === undefined || !sel) return;
    ev.preventDefault();
    const targets = pasteTargets(
      parseClipboard(text),
      sel,
      this.serials.length,
      this.gridColumns.length,
    );
    const cells: { r: number; c: number; value: unknown }[] = [];
    let rejected = 0;
    let lastR = sel.r1;
    let lastC = sel.c1;
    for (const [r, c, raw] of targets) {
      lastR = Math.max(lastR, r);
      lastC = Math.max(lastC, c);
      const col = this.colAt(c);
      if (!col || !isGridEditableColumn(colInfo(col))) continue;
      const res = coerceCellText(raw, colInfo(col));
      if (res.ok) cells.push({ r, c, value: res.value });
      else rejected++;
    }
    const locked = this.applyCells(cells);
    this.gridMessage.set(this.skippedMessage(rejected, locked));
    this.anchorCell.set({ r: sel.r1, c: sel.c1 });
    this.activeCell.set({ r: lastR, c: lastC });
  }

  private skippedMessage(rejected: number, locked: number): string {
    const parts: string[] = [];
    if (rejected > 0) {
      parts.push(`${rejected} value(s) did not fit their column`);
    }
    if (locked > 0) parts.push(`${locked} cell(s) on locked serials`);
    return parts.length ? `Skipped: ${parts.join(', ')}.` : '';
  }

  // ---- bulk edits ----

  private clearSelection(): void {
    const sel = this.selection();
    if (!sel) return;
    const cells: { r: number; c: number; value: unknown }[] = [];
    for (let r = sel.r1; r <= sel.r2; r++) {
      for (let c = sel.c1; c <= sel.c2; c++) {
        const col = this.colAt(c);
        if (!col || !isGridEditableColumn(colInfo(col))) continue;
        cells.push({ r, c, value: col.inputType === 'number' ? null : '' });
      }
    }
    const locked = this.applyCells(cells);
    this.gridMessage.set(this.skippedMessage(0, locked));
  }

  protected fillSelection(direction: 'down' | 'right'): void {
    const sel = this.selection();
    if (!sel) return;
    this.applyCopies(fillDirectionPlan(sel, direction));
  }

  /** Copy raw values from source cells to target cells ([tr, tc, sr, sc]). */
  private applyCopies(plan: [number, number, number, number][]): void {
    const cells = plan.flatMap(([tr, tc, sr, sc]) => {
      const src = this.serials[sr];
      const col = this.colAt(sc);
      if (!src || !col) return [];
      const raw = getJsonValue(this.rowJson(src), col.fieldKey);
      return [{ r: tr, c: tc, value: raw === undefined ? '' : raw }];
    });
    const locked = this.applyCells(cells);
    this.gridMessage.set(this.skippedMessage(0, locked));
  }

  /**
   * Write cell values into their serials (skipping locked serials and no-ops), show them at
   * once and persist each changed serial. Returns how many cells were skipped as locked.
   */
  private applyCells(
    cells: { r: number; c: number; value: unknown }[],
  ): number {
    let locked = 0;
    const next = new Map<number, Record<string, unknown>>();
    const before = new Map<number, Record<string, unknown>>();
    for (const { r, c, value } of cells) {
      const sn = this.serials[r];
      const col = this.colAt(c);
      if (!sn || !col) continue;
      if (!this.canEditRow(sn)) {
        locked++;
        continue;
      }
      const base = next.get(r) ?? this.rowJson(sn) ?? {};
      const info = colInfo(col);
      if (
        formatCellValue(getJsonValue(base, col.fieldKey), info) ===
        formatCellValue(value, info)
      ) {
        continue;
      }
      if (!before.has(r)) before.set(r, this.rowJson(sn) ?? {});
      next.set(r, setJsonValue(base, col.fieldKey, value));
    }
    if (next.size === 0) return locked;
    const rows: GridRowSave[] = [];
    const undoRows: GridRowSave[] = [];
    for (const [r, data] of next) {
      const sn = this.serials[r] as LocalSerialNumber;
      rows.push({ id: sn.id, data });
      undoRows.push({
        id: sn.id,
        data: before.get(r) as Record<string, unknown>,
      });
    }
    this.undoStack.push({ rows: undoRows });
    if (this.undoStack.length > 50) this.undoStack.shift();
    void this.persist(rows);
    return locked;
  }

  protected async undo(): Promise<void> {
    const entry = this.undoStack.pop();
    if (!entry) return;
    await this.persist(entry.rows);
  }

  private async persist(rows: GridRowSave[]): Promise<void> {
    const save = this.saveRows;
    if (!save) return;
    this.overlay.update((m) => {
      const copy = new Map(m);
      for (const row of rows) copy.set(row.id, row.data);
      return copy;
    });
    this.pendingSaves++;
    this.gridStatus.set('saving');
    try {
      await save(rows);
      this.pendingSaves--;
      if (this.pendingSaves === 0) {
        this.overlay.set(new Map());
        this.gridStatus.set('saved');
      }
    } catch (e) {
      this.pendingSaves--;
      this.undoStack = [];
      if (this.pendingSaves === 0) this.overlay.set(new Map());
      this.gridStatus.set('error');
      this.gridMessage.set(
        e instanceof Error && e.message
          ? `Could not save: ${e.message}`
          : 'Could not save some changes.',
      );
    }
  }
}
