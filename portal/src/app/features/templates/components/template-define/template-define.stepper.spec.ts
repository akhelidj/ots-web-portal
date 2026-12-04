/**
 * The wizard's progress rail and guidance, DOM-level: a plain-language question per step,
 * ticks on finished steps, click-to-go-back, forward jumps gated by the same rules as Next,
 * a "Next: <step>" button, the reason Next is blocked, and the system-roles checklist.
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
  { token: '{{poNumber}}', cell: 'B1', row: 1 },
];

describe('TemplateDefineComponent — progress rail and guidance', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function render(): Promise<ComponentFixture<TemplateDefineComponent>> {
    TestBed.configureTestingModule({
      imports: [TemplateDefineComponent],
      providers: [
        {
          provide: AdminTemplatesService,
          useValue: {
            getTokens: jest.fn().mockResolvedValue(TOKENS),
            getDefinition: jest
              .fn()
              .mockResolvedValue({ definitionJson: null }),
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
    el(f).querySelector(sel) as HTMLElement | null;
  const railBtn = (f: ComponentFixture<TemplateDefineComponent>, key: string) =>
    q(f, `[data-testid="step-${key}"] button`) as HTMLButtonElement;

  async function next(f: ComponentFixture<TemplateDefineComponent>) {
    q(f, '[data-testid="wizard-next"]')?.click();
    await f.whenStable();
  }

  it("asks the current step's question and names the next step on the button", async () => {
    const f = await render();
    expect(q(f, '[data-testid="step-guide"]')?.textContent).toContain(
      'Did we find the right fields?',
    );
    expect(q(f, '[data-testid="wizard-next"]')?.textContent).toContain(
      'Next: Metadata',
    );
    await next(f);
    expect(q(f, '[data-testid="step-guide"]')?.textContent).toContain(
      'Which fields describe the whole report?',
    );
  });

  it('ticks finished steps and lets the author click back to them', async () => {
    const f = await render();
    await next(f); // → Metadata
    expect(railBtn(f, 'detect').textContent).toContain('✓');
    expect(railBtn(f, 'detect').disabled).toBe(false);
    railBtn(f, 'detect').click();
    await f.whenStable();
    expect(el(f).textContent).toContain('Step 1 of 4 — Detect Tokens');
  });

  it('only unlocks later steps when every step before them is valid', async () => {
    const f = await render();
    await next(f); // → Metadata (valid: nothing ticked)
    await next(f); // → Serial (unlabelled fields → invalid)
    expect(f.componentInstance.canJumpTo(3)).toBe(false);
    expect(railBtn(f, 'review').disabled).toBe(true);
    expect(f.componentInstance.blockedReason()).toContain('label');
  });

  it('shows which system roles are mapped on the Metadata step', async () => {
    const f = await render();
    await next(f);
    const items = el(f).querySelectorAll('[data-testid="role-checklist"] li');
    expect(items).toHaveLength(10);
    expect(Array.from(items).every((li) => li.textContent?.includes('○'))).toBe(
      true,
    );
  });
});
