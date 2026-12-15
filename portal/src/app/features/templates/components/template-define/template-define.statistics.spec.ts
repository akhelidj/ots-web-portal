/**
 * The Define-Template wizard's Statistics step (ADR-0015), DOM-level.
 *
 * A metadata field of type `statistic` adds a step before Follow-up. There the author
 * builds one rule per statistic — conditions over serial fields (against a value or against
 * another serial field), combined with AND/OR, plus how the matches are summarised. Driven
 * through real DOM events (autoDetectChanges + whenStable only: the zoneless scheduler is
 * what the app runs on).
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TemplateDefineComponent } from './template-define.component';
import {
  AdminTemplatesService,
  ExtractedToken,
} from '@portal/features/templates/services/admin-templates.service';
import {
  describeDraft,
  draftComplete,
  draftFromRule,
  emptyDraft,
  ruleFromDraft,
  StatFieldInfo,
} from './statistic-drafts';

const TOKENS: ExtractedToken[] = [
  { token: '{{sn}}', cell: 'A2', row: 2 },
  { token: '{{boxState}}', cell: 'B2', row: 2 },
  { token: '{{odMin}}', cell: 'C2', row: 2 },
  { token: '{{odMax}}', cell: 'D2', row: 2 },
  { token: '{{boxRepair}}', cell: 'B1', row: 1 },
];

describe('TemplateDefineComponent — Statistics step (ADR-0015)', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function render(
    definitionJson: unknown = null,
    previousDefinition: unknown = null,
  ) {
    TestBed.configureTestingModule({
      imports: [TemplateDefineComponent],
      providers: [
        {
          provide: AdminTemplatesService,
          useValue: {
            getTokens: jest.fn().mockResolvedValue(TOKENS),
            getDefinition: jest
              .fn()
              .mockResolvedValue({ definitionJson, previousDefinition }),
            defineTemplate: jest.fn(),
          },
        },
        {
          provide: Router,
          useValue: { navigate: jest.fn(), url: '/admin/templates/t1/define' },
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 't1' } } },
        },
      ],
    });
    const f = TestBed.createComponent(TemplateDefineComponent);
    f.componentInstance.templateId = 't1';
    f.autoDetectChanges();
    await f.componentInstance.load();
    await f.whenStable();
    return f;
  }

  const el = (f: ComponentFixture<TemplateDefineComponent>) =>
    f.nativeElement as HTMLElement;
  const q = (f: ComponentFixture<TemplateDefineComponent>, sel: string) =>
    el(f).querySelector(sel);
  const click = async (
    f: ComponentFixture<TemplateDefineComponent>,
    sel: string,
  ) => {
    (q(f, sel) as HTMLElement).click();
    await f.whenStable();
  };
  const select = async (
    f: ComponentFixture<TemplateDefineComponent>,
    sel: string,
    value: string,
  ) => {
    const s = q(f, sel) as HTMLSelectElement;
    s.value = value;
    s.dispatchEvent(new Event('change'));
    await f.whenStable();
  };
  const type = async (
    f: ComponentFixture<TemplateDefineComponent>,
    sel: string,
    value: string,
  ) => {
    const i = q(f, sel) as HTMLInputElement;
    i.value = value;
    i.dispatchEvent(new Event('input'));
    await f.whenStable();
  };

  /** Metadata step: claim {{boxRepair}} as a header field of type statistic. */
  async function makeStatisticField(
    f: ComponentFixture<TemplateDefineComponent>,
  ) {
    await click(f, '[data-testid="wizard-next"]'); // → Metadata
    await click(f, '[data-testid="header-include-{{boxRepair}}"]');
    await type(
      f,
      '[data-testid="header-label-{{boxRepair}}"]',
      'Box need repair',
    );
    await select(f, '[data-testid="header-type-{{boxRepair}}"]', 'statistic');
  }

  /** Describe the serial fields (label + type), then land on the Statistics step. */
  async function toStatisticsStep(
    f: ComponentFixture<TemplateDefineComponent>,
  ) {
    await click(f, '[data-testid="wizard-next"]'); // → Serial
    const describe = async (
      token: string,
      label: string,
      kind: string,
      options = '',
    ) => {
      await type(f, `[data-testid="serial-label-${token}"]`, label);
      await select(f, `[data-testid="serial-type-${token}"]`, kind);
      if (options) {
        await type(f, `[data-testid="serial-options-${token}"]`, options);
      }
    };
    await type(f, '[data-testid="serial-label-{{sn}}"]', 'Serial');
    await describe('{{boxState}}', 'Box state', 'select', 'OK, REPAIR');
    await describe('{{odMin}}', 'OD min', 'number');
    await describe('{{odMax}}', 'OD max', 'number');
    await click(f, '[data-testid="wizard-next"]'); // → Statistics
  }

  /** A new version's definition page, pre-filled from a previous version with one rule. */
  const previousWithRule = (conditionField: string) => ({
    templateVersion: 1,
    definitionJson: {
      fields: [
        { key: 'sn', scope: 'item', type: 'text', role: 'serialNumber' },
        {
          key: 'boxState',
          scope: 'item',
          type: 'select',
          label: 'Box state',
          options: ['OK', 'REPAIR'],
        },
        {
          key: 'boxRepair',
          scope: 'header',
          type: 'statistic',
          label: 'Box need repair',
        },
      ],
      statistics: [
        {
          field: 'boxRepair',
          aggregate: 'countFields',
          combinator: 'or',
          conditions: [{ field: conditionField, op: 'eq', value: 'REPAIR' }],
        },
      ],
    },
  });

  it('pre-fills the statistic rules from the previous version', async () => {
    const f = await render(null, previousWithRule('boxState'));
    const c = f.componentInstance;
    const draft = c.draftFor(c.statisticRows()[0]!);
    expect(draft.combinator).toBe('or');
    expect(draft.conditions).toEqual([
      expect.objectContaining({
        field: 'boxState',
        op: 'eq',
        value: 'REPAIR',
      }),
    ]);
  });

  it('drops a previous rule that tests a field the new workbook lost', async () => {
    const f = await render(null, previousWithRule('goneField'));
    const c = f.componentInstance;
    expect(c.draftFor(c.statisticRows()[0]!).conditions).toEqual([]);
  });

  it('adds a Statistics step before Review only when a metadata field is a statistic', async () => {
    const f = await render();
    const c = f.componentInstance;
    expect(c.steps().map((s) => s.key)).toEqual([
      'detect',
      'header',
      'serial',
      'followup',
      'review',
    ]);
    await makeStatisticField(f);
    expect(c.steps().map((s) => s.key)).toEqual([
      'detect',
      'header',
      'serial',
      'statistics',
      'followup',
      'review',
    ]);
    expect(
      q(f, '[data-testid="header-statistic-hint-{{boxRepair}}"]'),
    ).not.toBeNull();
    // A statistic is computed: it offers no Required toggle.
    expect(q(f, '[aria-label="Required {{boxRepair}}"]')).toBeNull();
  });

  it('builds a rule from a value condition and emits it in the DTO', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    expect(c.activeStep().key).toBe('statistics');
    expect(q(f, '[data-testid="statistics-step"]')).not.toBeNull();

    await click(f, '[data-testid="stat-add-cond-{{boxRepair}}"]');
    await select(f, '[data-testid="stat-cond-field"]', 'boxState');
    // A select field is tested against a dropdown of its own options.
    await select(f, '[data-testid="stat-cond-value"]', 'REPAIR');

    expect(c.statisticsStepValid()).toBe(true);
    expect(c.buildDto().statistics).toEqual([
      {
        field: 'boxRepair',
        aggregate: 'countFields', // the default: count fields, not joints
        combinator: 'and',
        conditions: [{ field: 'boxState', op: 'eq', value: 'REPAIR' }],
      },
    ]);
  });

  it('counts matching serials when the author picks that instead', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    await select(f, '[data-testid="stat-aggregate-{{boxRepair}}"]', 'count');
    expect(q(f, '[data-testid="stat-fields-hint-{{boxRepair}}"]')).toBeNull();
    expect(c.statisticsStepValid()).toBe(true); // no conditions: every serial
    expect(c.buildDto().statistics?.[0]?.aggregate).toBe('count');
  });

  it('lets the author enter a statistic manually: no conditions, valid at once', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    await select(f, '[data-testid="stat-aggregate-{{boxRepair}}"]', 'manual');
    expect(
      q(f, '[data-testid="stat-manual-hint-{{boxRepair}}"]'),
    ).not.toBeNull();
    expect(q(f, '[data-testid="stat-add-cond-{{boxRepair}}"]')).toBeNull();
    expect(c.statisticsStepValid()).toBe(true);
    expect(c.buildDto().statistics).toEqual([
      {
        field: 'boxRepair',
        aggregate: 'manual',
        combinator: 'and',
        conditions: [],
      },
    ]);
  });

  it('counting fields explains itself and needs a condition', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    expect(
      q(f, '[data-testid="stat-fields-hint-{{boxRepair}}"]'),
    ).not.toBeNull();
    expect(c.statisticsStepValid()).toBe(false);
  });

  it('blocks Next while a condition is unfinished', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    await click(f, '[data-testid="stat-add-cond-{{boxRepair}}"]');
    await select(f, '[data-testid="stat-cond-field"]', 'boxState');
    expect(c.statisticsStepValid()).toBe(false);
    expect(c.canGoNext()).toBe(false);
    await select(f, '[data-testid="stat-cond-value"]', 'OK');
    expect(c.canGoNext()).toBe(true);
  });

  it('compares a field against another field', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    await click(f, '[data-testid="stat-add-cond-{{boxRepair}}"]');
    await select(f, '[data-testid="stat-cond-field"]', 'odMin');
    await select(f, '[data-testid="stat-cond-op"]', 'lt');
    await select(f, '[data-testid="stat-cond-rhs"]', 'field');
    await select(f, '[data-testid="stat-cond-valuefield"]', 'odMax');
    expect(c.buildDto().statistics?.[0]?.conditions).toEqual([
      { field: 'odMin', op: 'lt', valueField: 'odMax' },
    ]);
    expect(c.statisticsStepValid()).toBe(true);
  });

  it('offers only the number fields to a sum, and needs one chosen', async () => {
    const f = await render();
    const c = f.componentInstance;
    await makeStatisticField(f);
    await toStatisticsStep(f);
    await select(f, '[data-testid="stat-aggregate-{{boxRepair}}"]', 'sum');
    expect(c.statisticsStepValid()).toBe(false);
    const options = Array.from(
      el(f).querySelectorAll('[data-testid="stat-of-{{boxRepair}}"] option'),
    ).map((o) => o.textContent?.trim());
    expect(options).toEqual(['Select a number field…', 'OD min', 'OD max']);
    await select(f, '[data-testid="stat-of-{{boxRepair}}"]', 'odMax');
    expect(c.buildDto().statistics?.[0]).toMatchObject({
      aggregate: 'sum',
      of: 'odMax',
    });
  });

  it('omits `statistics` from the DTO when no field is a statistic', async () => {
    const f = await render();
    expect(f.componentInstance.buildDto().statistics).toBeUndefined();
  });

  it('shows a stored rule in the read-only recap', async () => {
    const f = await render({
      displayName: 'Stats',
      regions: [{ id: 'serials' }],
      fields: [
        {
          key: 'boxRepair',
          label: 'Box need repair',
          type: 'statistic',
          required: false,
          scope: 'header',
        },
        {
          key: 'boxState',
          label: 'Box state',
          type: 'select',
          required: false,
          scope: 'item',
          options: ['OK', 'REPAIR'],
        },
        {
          key: 'sn',
          label: 'Serial',
          type: 'text',
          required: false,
          scope: 'item',
          role: 'serialNumber',
        },
      ],
      export: {
        regions: { serials: [{ token: '{{sn}}', source: 'rowSerial' }] },
      },
      statistics: [
        {
          field: 'boxRepair',
          aggregate: 'count',
          combinator: 'and',
          conditions: [{ field: 'boxState', op: 'eq', value: 'REPAIR' }],
        },
      ],
    });
    const recap = q(f, '[data-testid="recap-statistics"]');
    expect(recap?.textContent).toContain('Box need repair');
    expect(recap?.textContent).toContain('Box state is “REPAIR”');
  });
});

describe('statistic drafts', () => {
  const FIELDS: StatFieldInfo[] = [
    { key: 'box', label: 'Box', type: 'select', options: ['OK', 'REPAIR'] },
    { key: 'od', label: 'OD', type: 'number', options: [] },
    { key: 'od2', label: 'OD 2', type: 'number', options: [] },
  ];

  it('round-trips a rule through a draft', () => {
    const rule = {
      field: 's',
      aggregate: 'avg' as const,
      of: 'od',
      combinator: 'or' as const,
      conditions: [
        { field: 'box', op: 'in' as const, values: ['OK', 'REPAIR'] },
        { field: 'od', op: 'gt' as const, valueField: 'od2' },
        { field: 'od', op: 'empty' as const },
      ],
    };
    expect(ruleFromDraft('s', draftFromRule(rule))).toEqual(rule);
  });

  it('is complete only when every part is filled against existing fields', () => {
    const d = emptyDraft();
    expect(draftComplete(d, FIELDS)).toBe(false); // counting fields needs a condition
    d.aggregate = 'count';
    expect(draftComplete(d, FIELDS)).toBe(true); // no conditions → every serial
    d.conditions.push({
      field: 'box',
      op: 'eq',
      rhs: 'value',
      value: '',
      valueField: '',
      values: [],
    });
    expect(draftComplete(d, FIELDS)).toBe(false);
    d.conditions[0].value = 'REPAIR';
    expect(draftComplete(d, FIELDS)).toBe(true);
    d.conditions[0].field = 'gone';
    expect(draftComplete(d, FIELDS)).toBe(false);
  });

  it('describes a rule in plain English', () => {
    const d = draftFromRule({
      field: 's',
      aggregate: 'count',
      combinator: 'and',
      conditions: [{ field: 'box', op: 'eq', value: 'REPAIR' }],
    });
    expect(describeDraft(d, FIELDS)).toBe(
      'Count of matching serials (joints): where Box is “REPAIR”',
    );
    d.aggregate = 'countFields';
    expect(describeDraft(d, FIELDS)).toContain('Count each matching field');
  });
});
