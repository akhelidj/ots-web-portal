/**
 * The serials table as a spreadsheet (ADR-0016), DOM-level. Keys, paste and fill are driven
 * through real events on the cells; the table's `saveRows` is a spy, so the assertions are on
 * exactly what would be written (one full `inspectionJson` per changed serial).
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { SectionSchema } from '@portal/features/templates/schemas/drill-pipe-v1.schema';
import {
  GridRowSave,
  InspectionReportSerialsTableComponent,
} from './inspection-report-serials-table.component';

const SECTIONS: SectionSchema[] = [
  {
    key: 'box',
    title: 'Box',
    fields: [
      { key: 'remarks', label: 'Remarks', inputType: 'text', required: false },
      { key: 'box.od', label: 'OD', inputType: 'number', required: false },
      {
        key: 'final.disposition',
        label: 'Disposition',
        inputType: 'select',
        required: false,
        options: ['PASS', 'SCRAP'],
      },
      { key: 'body.ipc', label: 'IPC', inputType: 'boolean', required: false },
    ],
  },
];

const sn = (
  id: string,
  inspectionJson?: Record<string, unknown>,
  approvalStatus = 'NOT_INSPECTED',
): LocalSerialNumber =>
  ({
    id,
    value: id.toUpperCase(),
    approvalStatus,
    syncState: 'SYNCED',
    inspectionJson,
  }) as unknown as LocalSerialNumber;

describe('InspectionReportSerialsTableComponent — spreadsheet grid (ADR-0016)', () => {
  afterEach(() => TestBed.resetTestingModule());

  let saved: GridRowSave[][];
  let saveRows: jest.Mock;

  async function render(
    serials: LocalSerialNumber[],
    opts: { editable?: boolean } = {},
  ): Promise<ComponentFixture<InspectionReportSerialsTableComponent>> {
    saved = [];
    saveRows = jest.fn(async (rows: GridRowSave[]) => {
      saved.push(rows);
    });
    TestBed.configureTestingModule({
      imports: [InspectionReportSerialsTableComponent],
    });
    const f = TestBed.createComponent(InspectionReportSerialsTableComponent);
    f.componentRef.setInput('serials', serials);
    f.componentRef.setInput('sections', SECTIONS);
    f.componentRef.setInput('userRole', 'INSPECTOR');
    f.componentRef.setInput('gridEditable', opts.editable ?? true);
    f.componentRef.setInput('saveRows', saveRows);
    f.autoDetectChanges();
    await f.whenStable();
    return f;
  }

  const cell = (f: ComponentFixture<unknown>, r: number, c: number) =>
    (f.nativeElement as HTMLElement).querySelector(
      `[data-testid="grid-cell-${r}-${c}"]`,
    ) as HTMLElement;

  async function select(
    f: ComponentFixture<unknown>,
    r: number,
    c: number,
    extendTo?: [number, number],
  ) {
    cell(f, r, c).dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0 }),
    );
    if (extendTo) {
      cell(f, extendTo[0], extendTo[1]).dispatchEvent(
        new MouseEvent('mouseenter', { bubbles: true }),
      );
    }
    document.dispatchEvent(new MouseEvent('mouseup'));
    await f.whenStable();
  }

  async function key(
    f: ComponentFixture<unknown>,
    r: number,
    c: number,
    k: string,
    init: KeyboardEventInit = {},
  ) {
    cell(f, r, c).dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }),
    );
    await f.whenStable();
  }

  async function editorKey(
    f: ComponentFixture<unknown>,
    k: string,
    value?: string,
  ) {
    const input = (f.nativeElement as HTMLElement).querySelector(
      '[data-grid-editor]',
    ) as HTMLInputElement;
    if (value !== undefined) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true }),
    );
    await f.whenStable();
  }

  async function paste(
    f: ComponentFixture<unknown>,
    r: number,
    c: number,
    text: string,
  ) {
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', {
      value: { getData: () => text },
    });
    cell(f, r, c).dispatchEvent(ev);
    await f.whenStable();
  }

  it('is a plain read-only table when not editable', async () => {
    const f = await render([sn('a')], { editable: false });
    expect(cell(f, 0, 0)).toBeNull();
    expect(
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="serial-grid"]',
      ),
    ).toBeNull();
  });

  it('gives every field its own column (a Min/Max pair is two cells)', async () => {
    const f = await render([sn('a')]);
    expect(cell(f, 0, 3)).not.toBeNull(); // 4 fields → columns 0..3
    expect(cell(f, 0, 4)).toBeNull();
  });

  it('typing opens the editor; Enter saves the full json and moves down', async () => {
    const f = await render([sn('a', { keep: 1 }), sn('b')]);
    await select(f, 0, 0);
    await key(f, 0, 0, 'h');
    await editorKey(f, 'Enter', 'hello');
    expect(saveRows).toHaveBeenCalledTimes(1);
    expect(saved[0]).toEqual([
      { id: 'a', data: { keep: 1, remarks: 'hello' } },
    ]);
    expect(document.activeElement).toBe(cell(f, 1, 0));
  });

  it('shows a typed value at once, while its save is still in flight', async () => {
    const f = await render([sn('a')]);
    let release: () => void = () => undefined;
    saveRows.mockImplementationOnce(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    await select(f, 0, 0);
    await key(f, 0, 0, 'h');
    await editorKey(f, 'Enter', 'hello');
    expect(cell(f, 0, 0).textContent).toContain('hello');
    expect(
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="grid-status"]',
      )?.textContent,
    ).toContain('Saving');
    release();
    await f.whenStable();
  });

  it('stores a number as a number, in its nested path', async () => {
    const f = await render([sn('a')]);
    await select(f, 0, 1);
    await key(f, 0, 1, '4');
    await editorKey(f, 'Tab', '4.5');
    expect(saved[0]).toEqual([{ id: 'a', data: { box: { od: 4.5 } } }]);
  });

  it('refuses text that does not fit a number cell and leaves it unchanged', async () => {
    const f = await render([sn('a')]);
    await select(f, 0, 1);
    await key(f, 0, 1, 'x');
    await editorKey(f, 'Enter', 'abc');
    expect(saveRows).not.toHaveBeenCalled();
    expect(
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="grid-message"]',
      )?.textContent,
    ).toContain('does not fit OD');
  });

  it('a letter on a choice column picks the matching option straight away', async () => {
    const f = await render([sn('a')]);
    await select(f, 0, 2);
    await key(f, 0, 2, 's');
    expect(saved[0]).toEqual([
      { id: 'a', data: { final: { disposition: 'SCRAP' } } },
    ]);
  });

  it('Delete clears a selected block', async () => {
    const f = await render([
      sn('a', { remarks: 'x', box: { od: 1 } }),
      sn('b', { remarks: 'y', box: { od: 2 } }),
    ]);
    await select(f, 0, 0, [1, 1]);
    await key(f, 0, 0, 'Delete');
    expect(saved[0]).toEqual([
      { id: 'a', data: { remarks: '', box: { od: null } } },
      { id: 'b', data: { remarks: '', box: { od: null } } },
    ]);
  });

  it('pastes an Excel block across rows and columns, one write per serial', async () => {
    const f = await render([sn('a'), sn('b'), sn('c')]);
    await select(f, 0, 0);
    await paste(f, 0, 0, 'r1\t1.5\nr2\t2.5\n');
    expect(saved[0]).toEqual([
      { id: 'a', data: { remarks: 'r1', box: { od: 1.5 } } },
      { id: 'b', data: { remarks: 'r2', box: { od: 2.5 } } },
    ]);
  });

  it('one pasted value fills the whole selection', async () => {
    const f = await render([sn('a'), sn('b'), sn('c')]);
    await select(f, 0, 0, [2, 0]);
    await paste(f, 0, 0, 'same');
    expect(saved[0]?.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(saved[0]?.every((r) => r.data['remarks'] === 'same')).toBe(true);
  });

  it('Ctrl+D repeats the top value down the selection (a column)', async () => {
    const f = await render([sn('a', { remarks: 'top' }), sn('b'), sn('c')]);
    await select(f, 0, 0, [2, 0]);
    await key(f, 0, 0, 'd', { ctrlKey: true });
    expect(saved[0]).toEqual([
      { id: 'b', data: { remarks: 'top' } },
      { id: 'c', data: { remarks: 'top' } },
    ]);
  });

  it('Ctrl+R repeats the first value across the selection (a row)', async () => {
    const f = await render([sn('a', { remarks: 'v', box: { od: 7 } })]);
    await select(f, 0, 0, [0, 1]);
    await key(f, 0, 0, 'r', { ctrlKey: true });
    // text "v" is not a valid number → raw value copied as stored (string) into od
    expect(saved[0]?.[0]?.data['box']).toEqual({ od: 'v' });
  });

  it('skips submitted / approved serials and says so', async () => {
    const f = await render([sn('a'), sn('b', undefined, 'APPROVED')]);
    await select(f, 0, 0, [1, 0]);
    await paste(f, 0, 0, 'z');
    expect(saved[0]?.map((r) => r.id)).toEqual(['a']);
    expect(
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="grid-message"]',
      )?.textContent,
    ).toContain('locked');
  });

  it('Ctrl+Z puts the previous values back', async () => {
    const f = await render([sn('a', { remarks: 'old' })]);
    await select(f, 0, 0);
    await key(f, 0, 0, 'n');
    await editorKey(f, 'Enter', 'new');
    await select(f, 0, 0);
    await key(f, 0, 0, 'z', { ctrlKey: true });
    expect(saved[1]).toEqual([{ id: 'a', data: { remarks: 'old' } }]);
  });

  describe('serial cell — no Result / Sync columns', () => {
    const root = (f: ComponentFixture<unknown>) =>
      f.nativeElement as HTMLElement;
    const serialCell = (f: ComponentFixture<unknown>) =>
      root(f).querySelector('tbody tr td') as HTMLElement;

    it('has no Result or Sync column; the sync state is a dot on the serial', async () => {
      const f = await render([sn('a')]);
      const heads = Array.from(root(f).querySelectorAll('thead th')).map((t) =>
        t.textContent?.trim(),
      );
      expect(heads).not.toContain('Result');
      expect(heads).not.toContain('Sync');
      const dot = root(f).querySelector(
        '[data-testid="sync-dot"]',
      ) as HTMLElement;
      expect(dot.getAttribute('aria-label')).toBe('Synced');
    });

    it('the dot says when a serial is waiting to sync', async () => {
      const pending = { ...sn('a'), syncState: 'PENDING' } as LocalSerialNumber;
      const f = await render([pending]);
      const dot = root(f).querySelector(
        '[data-testid="sync-dot"]',
      ) as HTMLElement;
      expect(dot.getAttribute('aria-label')).toBe('Waiting to sync');
    });

    it('clicking the serial cell opens its inspection', async () => {
      const f = await render([sn('a')]);
      const opened: LocalSerialNumber[] = [];
      f.componentInstance.openInspection.subscribe((s) => opened.push(s));
      serialCell(f).click();
      await f.whenStable();
      expect(opened.map((s) => s.id)).toEqual(['a']);
    });

    it('clicking its own buttons does not also open the inspection', async () => {
      const f = await render([sn('a')]);
      f.componentRef.setInput('canEditSerial', true);
      await f.whenStable();
      const opened: unknown[] = [];
      const renamed: unknown[] = [];
      f.componentInstance.openInspection.subscribe((s) => opened.push(s));
      f.componentInstance.startEdit.subscribe((s) => renamed.push(s));
      (root(f).querySelector('button[title="Rename"]') as HTMLElement).click();
      await f.whenStable();
      expect(renamed).toHaveLength(1);
      expect(opened).toHaveLength(0);
    });
  });

  describe('full screen', () => {
    const card = (f: ComponentFixture<unknown>) =>
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="serials-card"]',
      ) as HTMLElement;
    const toggle = (f: ComponentFixture<unknown>) =>
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="serials-fullscreen-toggle"]',
      ) as HTMLButtonElement;
    const escape = async (f: ComponentFixture<unknown>) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await f.whenStable();
    };

    it('the button toggles the list in and out of full screen', async () => {
      const f = await render([sn('a')]);
      expect(card(f).classList.contains('serials-fullscreen')).toBe(false);
      toggle(f).click();
      await f.whenStable();
      expect(card(f).classList.contains('serials-fullscreen')).toBe(true);
      expect(toggle(f).getAttribute('aria-pressed')).toBe('true');
      toggle(f).click();
      await f.whenStable();
      expect(card(f).classList.contains('serials-fullscreen')).toBe(false);
    });

    it('is offered to a customer too (a read-only table benefits as well)', async () => {
      const f = await render([sn('a')], { editable: false });
      f.componentRef.setInput('userRole', 'CUSTOMER');
      await f.whenStable();
      expect(toggle(f)).not.toBeNull();
    });

    it('Esc leaves full screen', async () => {
      const f = await render([sn('a')]);
      toggle(f).click();
      await f.whenStable();
      await escape(f);
      expect(card(f).classList.contains('serials-fullscreen')).toBe(false);
    });

    it('Esc that closes a cell editor does not also leave full screen', async () => {
      const f = await render([sn('a')]);
      toggle(f).click();
      await f.whenStable();
      await select(f, 0, 0);
      await key(f, 0, 0, 'h');
      const input = (f.nativeElement as HTMLElement).querySelector(
        '[data-grid-editor]',
      ) as HTMLInputElement;
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
      await f.whenStable();
      expect(card(f).classList.contains('serials-fullscreen')).toBe(true);
    });
  });

  it('keeps the fill handle inside its cell, so a one-row table never overflows', async () => {
    const f = await render([sn('a')]);
    await select(f, 0, 0);
    const handle = (f.nativeElement as HTMLElement).querySelector(
      '[data-testid="grid-fill-handle"]',
    ) as HTMLElement;
    expect(handle.className).toContain('bottom-0');
    expect(handle.className).toContain('right-0');
    expect(handle.className).not.toContain('-bottom-');
  });

  it('shows why a save failed and does not claim success', async () => {
    const f = await render([sn('a')]);
    saveRows.mockRejectedValueOnce(new Error('Inspection data is locked.'));
    await select(f, 0, 0);
    await key(f, 0, 0, 'q');
    await editorKey(f, 'Enter', 'q');
    await f.whenStable();
    expect(
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="grid-status"]',
      )?.textContent,
    ).toContain('Not saved');
    expect(
      (f.nativeElement as HTMLElement).querySelector(
        '[data-testid="grid-message"]',
      )?.textContent,
    ).toContain('Inspection data is locked.');
  });
});
