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

describe('DefinitionFieldInputComponent: list of tools bound to one equipment', () => {
  const BOUND: FieldSchema = { ...FIELD, tool: 'OD gauge' };
  const groups = signal<ToolGroup[]>([
    {
      label: 'Gauges',
      tools: [
        {
          id: 'g1::A1',
          name: 'OD gauge',
          number: 'A1',
          categoryId: 'c',
          isActive: true,
          version: 1,
        },
        {
          id: 'g1::B2',
          name: 'OD gauge',
          number: 'B2',
          categoryId: 'c',
          isActive: true,
          version: 1,
        },
        {
          id: 'g2',
          name: 'ID gauge',
          number: 'Z9',
          categoryId: 'c',
          isActive: true,
          version: 1,
        },
      ],
    },
  ]);
  let rows: FormArray;
  let el: HTMLElement;

  function render(initial: { name: string; number: string }[] = []) {
    const fb = TestBed.inject(FormBuilder);
    rows = fb.array(initial.map((r) => fb.group(r)));
    const fixture = TestBed.createComponent(DefinitionFieldInputComponent);
    fixture.componentRef.setInput('field', BOUND);
    fixture.componentRef.setInput('control', rows);
    fixture.componentRef.setInput('testidPrefix', 'hdr');
    fixture.autoDetectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const select = () =>
    el.querySelector<HTMLSelectElement>(
      '[data-testid="hdr-input-equipmentUsed"]',
    )!;
  const optionValues = () =>
    Array.from(select().querySelectorAll('option')).map((o) => o.value);
  function choose(value: string) {
    select().value = value;
    select().dispatchEvent(new Event('change'));
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EquipmentService,
          useValue: {
            pickerGroups: groups,
            loaded: signal(true),
            load: jest.fn(),
          },
        },
      ],
    });
  });

  it('shows one dropdown with only that equipment numbers, N/A always last, and no free list', () => {
    render();
    expect(optionValues()).toEqual(['', 'A1', 'B2', 'N/A']);
    expect(
      el.querySelector('[data-testid="hdr-equipmentUsed-add"]'),
    ).toBeNull();
    expect(
      el.querySelector('[data-testid="hdr-equipmentUsed-inventory"]'),
    ).toBeNull();
  });

  it('stores the pick as the one { name, number } row', () => {
    render();
    choose('B2');
    expect(rows.value).toEqual([{ name: 'OD gauge', number: 'B2' }]);
    expect(rows.dirty).toBe(true);
  });

  it('replaces the row when another number is picked, never adding a second', () => {
    render([{ name: 'OD gauge', number: 'A1' }]);
    expect(select().value).toBe('A1');
    choose('B2');
    expect(rows.value).toEqual([{ name: 'OD gauge', number: 'B2' }]);
  });

  it('stores N/A as the number', () => {
    render();
    choose('N/A');
    expect(rows.value).toEqual([{ name: 'OD gauge', number: 'N/A' }]);
  });

  it('clears the list when the blank option is chosen', () => {
    render([{ name: 'OD gauge', number: 'A1' }]);
    choose('');
    expect(rows.length).toBe(0);
  });

  it('keeps a number already on the report even if the inventory no longer lists it', () => {
    render([{ name: 'OD gauge', number: 'OLD-7' }]);
    expect(optionValues()).toContain('OLD-7');
    expect(optionValues().at(-1)).toBe('N/A');
    expect(select().value).toBe('OLD-7');
  });

  it('offers just N/A for equipment that has no numbers', () => {
    groups.set([{ label: 'Gauges', tools: [] }]);
    render();
    expect(optionValues()).toEqual(['', 'N/A']);
    groups.set([
      {
        label: 'Gauges',
        tools: [
          {
            id: 'g1::A1',
            name: 'OD gauge',
            number: 'A1',
            categoryId: 'c',
            isActive: true,
            version: 1,
          },
        ],
      },
    ]);
  });
});
