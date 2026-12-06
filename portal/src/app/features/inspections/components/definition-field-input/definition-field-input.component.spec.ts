/**
 * The shared field primitive's object-list editor gained "Add from inventory" (ADR-0014).
 * The picked tool's { name, number } is COPIED into a row; free-text rows still work.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormArray, FormBuilder } from '@angular/forms';
import { signal } from '@angular/core';
import { DefinitionFieldInputComponent } from './definition-field-input.component';
import {
  EquipmentService,
  ToolGroup,
} from '@portal/features/equipment/services/equipment.service';
import { FieldSchema } from '@portal/core/schemas/drill-pipe-v1.schema';

const FIELD: FieldSchema = {
  key: 'equipmentUsed',
  label: 'Equipment Used',
  inputType: 'object-list',
  required: false,
};

const GROUPS: ToolGroup[] = [
  {
    label: 'Gauges',
    tools: [
      {
        id: 'g1',
        name: 'OD gauge',
        number: 'SN-1',
        categoryId: 'c',
        isActive: true,
        version: 1,
      },
      {
        id: 'g2',
        name: 'ID gauge',
        number: '',
        categoryId: 'c',
        isActive: true,
        version: 1,
      },
    ],
  },
];

describe('DefinitionFieldInputComponent — object-list inventory picker', () => {
  let fixture: ComponentFixture<DefinitionFieldInputComponent>;
  let rows: FormArray;
  const groups = signal<ToolGroup[]>(GROUPS);
  const load = jest.fn().mockResolvedValue(undefined);
  const loaded = signal(false);

  function render(initial: { name: string; number: string }[] = []) {
    const fb = TestBed.inject(FormBuilder);
    rows = fb.array(initial.map((r) => fb.group(r)));
    fixture = TestBed.createComponent(DefinitionFieldInputComponent);
    fixture.componentRef.setInput('field', FIELD);
    fixture.componentRef.setInput('control', rows);
    fixture.componentRef.setInput('testidPrefix', 'hdr');
    fixture.autoDetectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const picker = (el: HTMLElement) =>
    el.querySelector<HTMLSelectElement>(
      '[data-testid="hdr-equipmentUsed-inventory"]',
    );

  function pick(el: HTMLElement, toolId: string) {
    const select = picker(el)!;
    select.value = toolId;
    select.dispatchEvent(new Event('change'));
  }

  beforeEach(() => {
    groups.set(GROUPS);
    loaded.set(false);
    load.mockClear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EquipmentService,
          useValue: { pickerGroups: groups, loaded, load },
        },
      ],
    });
  });

  it('loads the inventory once for an object-list field', () => {
    render();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows no picker when the tenant has no usable tools', () => {
    groups.set([]);
    expect(picker(render())).toBeNull();
  });

  it('lists tools under their category, with the number when there is one', () => {
    const el = render();
    const labels = Array.from(el.querySelectorAll('optgroup')).map(
      (g) => g.label,
    );
    expect(labels).toEqual(['Gauges']);
    const options = Array.from(el.querySelectorAll('option')).map((o) =>
      o.textContent?.trim(),
    );
    expect(options).toContain('OD gauge · SN-1');
    expect(options).toContain('ID gauge');
  });

  it('copies the picked tool into a new row and resets the picker', () => {
    const el = render([{ name: 'Free text caliper', number: '' }]);
    pick(el, 'g1');
    expect(rows.value).toEqual([
      { name: 'Free text caliper', number: '' },
      { name: 'OD gauge', number: 'SN-1' },
    ]);
    expect(picker(el)!.value).toBe('');
  });

  it('fills a blank row instead of leaving it behind', () => {
    const el = render([{ name: '', number: '' }]);
    pick(el, 'g1');
    expect(rows.value).toEqual([{ name: 'OD gauge', number: 'SN-1' }]);
  });

  it('does not add the same tool twice', () => {
    const el = render([{ name: 'OD gauge', number: 'SN-1' }]);
    pick(el, 'g1');
    expect(rows.length).toBe(1);
  });

  it('shows a picked tool as label + batch number text, with no number input to edit', () => {
    const el = render([{ name: 'OD gauge', number: 'SN-1' }]);
    const item = el.querySelector('[data-testid="hdr-equipmentUsed-item-0"]');
    expect(item?.textContent).toContain('OD gauge');
    expect(item?.textContent).toContain('SN-1');
    expect(el.querySelector('input[formControlName="number"]')).toBeNull();
    expect(
      el.querySelector('[data-testid="hdr-equipmentUsed-number-0"]'),
    ).toBeNull();
    // a name-only row (e.g. an inspection method) is still typed
    expect(
      el.querySelector('[data-testid="hdr-equipmentUsed-name-0"]'),
    ).toBeNull();
  });

  it('a name-only row stays a typed name, with no number input', () => {
    const el = render([{ name: 'MPI', number: '' }]);
    expect(
      el.querySelector('[data-testid="hdr-equipmentUsed-name-0"]'),
    ).not.toBeNull();
    expect(el.querySelector('input[formControlName="number"]')).toBeNull();
  });

  it('keeps manual add working alongside the picker', () => {
    const el = render();
    el.querySelector<HTMLButtonElement>(
      '[data-testid="hdr-equipmentUsed-add"]',
    )!.click();
    expect(rows.length).toBe(1);
  });
});
