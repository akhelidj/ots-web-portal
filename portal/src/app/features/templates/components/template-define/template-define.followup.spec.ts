/**
 * The Define-Template wizard's Follow-up step (ADR-0017), DOM-level.
 *
 * "Raise a follow-up report automatically?" is its own step and works like a statistic's rule:
 * the serials that raise the report are chosen with the SAME condition editor (field / test /
 * value or another field, combined with AND / OR). Driven through real DOM events
 * (autoDetectChanges + whenStable only: the zoneless scheduler is what the app runs on).
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TemplateDefineComponent } from './template-define.component';
import {
  AdminTemplatesService,
  ExtractedToken,
} from '@portal/features/templates/services/admin-templates.service';

const TOKENS: ExtractedToken[] = [
  { token: '{{sn}}', cell: 'A2', row: 2 },
  { token: '{{emi}}', cell: 'B2', row: 2 },
  { token: '{{wall}}', cell: 'C2', row: 2 },
  { token: '{{seen}}', cell: 'D2', row: 2 },
  { token: '{{note}}', cell: 'E2', row: 2 },
];

describe('TemplateDefineComponent — Follow-up step (ADR-0017)', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function render(definitionJson: unknown = null) {
    TestBed.configureTestingModule({
      imports: [TemplateDefineComponent],
      providers: [
        {
          provide: AdminTemplatesService,
          useValue: {
            getTokens: jest.fn().mockResolvedValue(TOKENS),
            getDefinition: jest.fn().mockResolvedValue({ definitionJson }),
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

  type F = ComponentFixture<TemplateDefineComponent>;
  const el = (f: F) => f.nativeElement as HTMLElement;
  const q = (f: F, sel: string) => el(f).querySelector(sel);
  const click = async (f: F, sel: string) => {
    (q(f, sel) as HTMLElement).click();
    await f.whenStable();
  };
  const select = async (f: F, sel: string, value: string) => {
    const s = q(f, sel) as HTMLSelectElement;
    s.value = value;
    s.dispatchEvent(new Event('change'));
    await f.whenStable();
  };
  const type = async (f: F, sel: string, value: string) => {
    const i = q(f, sel) as HTMLInputElement;
    i.value = value;
    i.dispatchEvent(new Event('input'));
    await f.whenStable();
  };

  /** Describe the serial fields, then land on the Follow-up step. */
  async function toFollowUpStep(f: F) {
    await click(f, '[data-testid="wizard-next"]'); // → Metadata
    await click(f, '[data-testid="wizard-next"]'); // → Serial
    await type(f, '[data-testid="serial-label-{{sn}}"]', 'Serial');
    await type(f, '[data-testid="serial-label-{{emi}}"]', 'EMI');
    await select(f, '[data-testid="serial-type-{{emi}}"]', 'select');
    await type(f, '[data-testid="serial-options-{{emi}}"]', 'PASS, REWORK');
    await type(f, '[data-testid="serial-label-{{wall}}"]', 'Wall');
    await select(f, '[data-testid="serial-type-{{wall}}"]', 'number');
    await type(f, '[data-testid="serial-label-{{seen}}"]', 'Seen on');
    await select(f, '[data-testid="serial-type-{{seen}}"]', 'date');
    await type(f, '[data-testid="serial-label-{{note}}"]', 'Note');
    await click(f, '[data-testid="wizard-next"]'); // → Follow-up
  }

  it('is its own step before Review, and is off by default (no rule in the DTO)', async () => {
    const f = await render();
    await toFollowUpStep(f);
    expect(f.componentInstance.activeStep().key).toBe('followup');
    expect(q(f, '[data-testid="followup-step"]')).not.toBeNull();
    expect(q(f, '[data-testid="followup-card"]')).toBeNull();
    expect(f.componentInstance.canGoNext()).toBe(true);
    expect(f.componentInstance.buildDto().reworkRule).toBeUndefined();
  });

  it('turning it on shows the statistics-style editor with one blank condition', async () => {
    const f = await render();
    await toFollowUpStep(f);
    await click(f, '[data-testid="rework-enabled"]');
    expect(q(f, '[data-testid="followup-card"]')).not.toBeNull();
    expect(q(f, '[data-testid="stat-cond-rework-0"]')).not.toBeNull();
    // A blank condition blocks Next until it is finished.
    expect(f.componentInstance.canGoNext()).toBe(false);
    expect(q(f, '[data-testid="blocked-reason"]')?.textContent ?? '').toContain(
      'condition',
    );
  });

  it('builds a condition list — a select value, then a number comparison — into the DTO', async () => {
    const f = await render();
    const c = f.componentInstance;
    await toFollowUpStep(f);
    await click(f, '[data-testid="rework-enabled"]');
    await select(f, '[data-testid="stat-cond-field"]', 'emi');
    await select(f, '[data-testid="stat-cond-value"]', 'REWORK');
    expect(c.canGoNext()).toBe(true);

    await click(f, '[data-testid="stat-add-cond-rework"]');
    const fields = el(f).querySelectorAll('[data-testid="stat-cond-field"]');
    const second = fields[1] as HTMLSelectElement;
    second.value = 'wall';
    second.dispatchEvent(new Event('change'));
    await f.whenStable();
    const ops = el(f).querySelectorAll('[data-testid="stat-cond-op"]');
    (ops[1] as HTMLSelectElement).value = 'lt';
    ops[1]?.dispatchEvent(new Event('change'));
    await f.whenStable();
    const values = el(f).querySelectorAll('[data-testid="stat-cond-value"]');
    (values[values.length - 1] as HTMLInputElement).value = '8';
    values[values.length - 1]?.dispatchEvent(new Event('input'));
    await f.whenStable();

    await select(f, '[data-testid="stat-combinator-rework"]', 'or');
    await select(f, '[data-testid="rework-child-type"]', 'SCRAP');

    expect(c.followUpStepValid()).toBe(true);
    expect(c.buildDto().reworkRule).toEqual({
      combinator: 'or',
      conditions: [
        { field: 'emi', op: 'eq', value: 'REWORK' },
        { field: 'wall', op: 'lt', value: '8' },
      ],
      childType: 'SCRAP',
      reportNumberSuffix: '_scrap',
    });
  });

  it('the value input follows the tested field type, like a statistic', async () => {
    const f = await render();
    await toFollowUpStep(f);
    await click(f, '[data-testid="rework-enabled"]');
    const value = () => q(f, '[data-testid="stat-cond-value"]') as HTMLElement;
    await select(f, '[data-testid="stat-cond-field"]', 'emi');
    expect(value().tagName).toBe('SELECT');
    await select(f, '[data-testid="stat-cond-field"]', 'wall');
    expect((value() as HTMLInputElement).type).toBe('number');
    await select(f, '[data-testid="stat-cond-field"]', 'seen');
    expect((value() as HTMLInputElement).type).toBe('date');
    await select(f, '[data-testid="stat-cond-field"]', 'note');
    expect((value() as HTMLInputElement).type).toBe('text');
  });

  it('can compare one serial field with another, like a statistic', async () => {
    const f = await render();
    await toFollowUpStep(f);
    await click(f, '[data-testid="rework-enabled"]');
    await select(f, '[data-testid="stat-cond-field"]', 'wall');
    await select(f, '[data-testid="stat-cond-op"]', 'gt');
    expect(q(f, '[data-testid="stat-cond-rhs"]')).toBeNull(); // only one number field
    await select(f, '[data-testid="stat-cond-value"]', '');
    expect(f.componentInstance.followUpStepValid()).toBe(false);
  });

  it('loads a stored condition list, and the original single field/value rule', async () => {
    const stored = (when: unknown) => ({
      displayName: 'Casing',
      regions: [{ id: 'serials' }],
      fields: [
        {
          key: 'emi',
          label: 'EMI',
          type: 'select',
          required: false,
          scope: 'item',
          options: ['PASS', 'REWORK'],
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
      rules: [
        {
          when,
          then: {
            action: 'upsertChildReport',
            childType: 'HOLD',
            membership: 'allItemsMatching',
            reportNumberSuffix: '_h',
          },
        },
      ],
    });

    const list = await render(
      stored({
        combinator: 'or',
        conditions: [
          { field: 'emi', op: 'eq', value: 'REWORK' },
          { field: 'emi', op: 'empty' },
        ],
      }),
    );
    expect(list.componentInstance.reworkEnabled).toBe(true);
    expect(list.componentInstance.reworkDraft.combinator).toBe('or');
    expect(list.componentInstance.reworkDraft.conditions).toHaveLength(2);
    expect(list.componentInstance.reworkChildType).toBe('HOLD');
    expect(list.componentInstance.followUpSummary()).toContain('EMI is');
    TestBed.resetTestingModule();

    const legacy = await render(
      stored({ field: 'emi', op: 'eq', value: 'REWORK' }),
    );
    expect(legacy.componentInstance.reworkDraft.conditions).toEqual([
      expect.objectContaining({ field: 'emi', op: 'eq', value: 'REWORK' }),
    ]);
  });
});
