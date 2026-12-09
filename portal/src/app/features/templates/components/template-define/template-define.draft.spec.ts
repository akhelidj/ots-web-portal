/**
 * The wizard's saved draft: Save draft stores everything entered without validating it, the
 * wizard resumes from it on open, a draft never submits anything, and Discard starts over.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TemplateDefineComponent } from './template-define.component';
import {
  AdminTemplatesService,
  ExtractedToken,
} from '@portal/features/templates/services/admin-templates.service';
import { ConfirmService } from '@portal/shared/confirm/confirm.service';
import { ToastService } from '@portal/shared/toast/toast.service';

const TOKENS: ExtractedToken[] = [
  { token: '{{sn}}', cell: 'A2', row: 2 },
  { token: '{{poNumber}}', cell: 'B1', row: 1 },
];

describe('TemplateDefineComponent: save draft', () => {
  afterEach(() => TestBed.resetTestingModule());

  let service: {
    getTokens: jest.Mock;
    getDefinition: jest.Mock;
    defineTemplate: jest.Mock;
    saveDraft: jest.Mock;
    discardDraft: jest.Mock;
  };
  let confirm: jest.Mock;

  async function render(
    draft: unknown = null,
  ): Promise<ComponentFixture<TemplateDefineComponent>> {
    service = {
      getTokens: jest.fn().mockResolvedValue(TOKENS),
      getDefinition: jest.fn().mockResolvedValue({
        definitionJson: null,
        draft: draft ? { data: draft, savedAt: '2026-12-09T10:00:00Z' } : null,
      }),
      defineTemplate: jest.fn(),
      saveDraft: jest.fn().mockResolvedValue('2026-12-09T11:00:00Z'),
      discardDraft: jest.fn().mockResolvedValue(undefined),
    };
    confirm = jest.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [TemplateDefineComponent],
      providers: [
        { provide: AdminTemplatesService, useValue: service },
        { provide: ConfirmService, useValue: { confirm } },
        {
          provide: ToastService,
          useValue: { showSuccess: jest.fn(), showError: jest.fn() },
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

  const q = (f: ComponentFixture<TemplateDefineComponent>, sel: string) =>
    (f.nativeElement as HTMLElement).querySelector(sel) as HTMLElement | null;

  it('offers Save draft on every step, even with nothing valid yet', async () => {
    const f = await render();
    const btn = q(f, '[data-testid="save-draft"]') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.disabled).toBe(false);
    q(f, '[data-testid="wizard-next"]')?.click();
    await f.whenStable();
    expect(q(f, '[data-testid="save-draft"]')).not.toBeNull();
  });

  it('saves everything entered, unvalidated, and stays on the page', async () => {
    const f = await render();
    const c = f.componentInstance;
    c.rows.update((rows) =>
      rows.map((r) =>
        r.token === '{{poNumber}}'
          ? { ...r, header: true, serial: false, label: 'PO' }
          : r,
      ),
    );
    c.displayName = 'My form';
    c.currentStep.set(1);

    (q(f, '[data-testid="save-draft"]') as HTMLButtonElement).click();
    await f.whenStable();

    expect(service.saveDraft).toHaveBeenCalledTimes(1);
    const [id, draft] = service.saveDraft.mock.calls[0]!;
    expect(id).toBe('t1');
    expect(draft).toMatchObject({
      v: 1,
      step: 1,
      displayName: 'My form',
    });
    expect(
      draft.rows.find((r: { token: string }) => r.token === '{{poNumber}}'),
    ).toMatchObject({ header: true, label: 'PO' });
    // A draft is not a submission.
    expect(service.defineTemplate).not.toHaveBeenCalled();
    expect(c.draftSavedAt()).toBe('2026-12-09T11:00:00Z');
  });

  it('a failed save shows the error and keeps the work on screen', async () => {
    const f = await render();
    service.saveDraft.mockRejectedValue({ error: { message: 'Offline' } });
    f.componentInstance.displayName = 'Keep me';
    (q(f, '[data-testid="save-draft"]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(f.componentInstance.submitError()).toBe('Offline');
    expect(f.componentInstance.displayName).toBe('Keep me');
    expect(f.componentInstance.draftSavedAt()).toBeNull();
  });

  it('resumes from a saved draft: fields, name and the step it was left on', async () => {
    const first = await render();
    first.componentInstance.rows.update((rows) =>
      rows.map((r) =>
        r.token === '{{poNumber}}'
          ? { ...r, header: true, serial: false, label: 'PO number' }
          : r,
      ),
    );
    first.componentInstance.displayName = 'Half done';
    first.componentInstance.currentStep.set(1);
    const saved = first.componentInstance.snapshotDraft();
    TestBed.resetTestingModule();

    const f = await render(saved);
    const c = f.componentInstance;
    expect(c.rows().find((r) => r.token === '{{poNumber}}')).toMatchObject({
      header: true,
      label: 'PO number',
    });
    expect(c.displayName).toBe('Half done');
    expect(c.currentStep()).toBe(1);
    expect(q(f, '[data-testid="draft-banner"]')).not.toBeNull();
    expect(q(f, '[data-testid="draft-saved-at"]')).not.toBeNull();
  });

  it('never invents a field the workbook does not have', async () => {
    const f = await render({
      v: 1,
      step: 0,
      rows: [
        {
          token: '{{ghost}}',
          label: 'Ghost',
          header: true,
          serial: false,
          type: 'text',
        },
      ],
    });
    expect(f.componentInstance.rows().map((r) => r.token)).toEqual([
      '{{sn}}',
      '{{poNumber}}',
    ]);
  });

  it('ignores a draft it does not understand and opens a fresh wizard', async () => {
    for (const bad of [{ v: 99, rows: [] }, { v: 1 }, 'junk']) {
      TestBed.resetTestingModule();
      const f = await render(bad);
      expect(f.componentInstance.draftSavedAt()).toBeNull();
      expect(q(f, '[data-testid="draft-banner"]')).toBeNull();
      expect(f.componentInstance.currentStep()).toBe(0);
    }
  });

  it('clamps a saved step that no longer exists', async () => {
    const f = await render({ v: 1, step: 42, rows: [] });
    expect(f.componentInstance.currentStep()).toBe(
      f.componentInstance.steps().length - 1,
    );
  });

  it('Discard asks first, deletes the draft and starts over', async () => {
    const f = await render({
      v: 1,
      step: 2,
      displayName: 'Old',
      rows: [],
    });
    service.getDefinition.mockResolvedValue({
      definitionJson: null,
      draft: null,
    });
    (q(f, '[data-testid="discard-draft"]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(confirm).toHaveBeenCalled();
    expect(service.discardDraft).toHaveBeenCalledWith('t1');
    expect(f.componentInstance.draftSavedAt()).toBeNull();
    expect(f.componentInstance.displayName).toBe('');
    expect(f.componentInstance.currentStep()).toBe(0);
  });

  it('declining the confirmation keeps the draft', async () => {
    const f = await render({ v: 1, step: 1, rows: [] });
    confirm.mockResolvedValue(false);
    (q(f, '[data-testid="discard-draft"]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(service.discardDraft).not.toHaveBeenCalled();
    expect(f.componentInstance.draftSavedAt()).not.toBeNull();
  });

  it('a defined template opens read-only with no draft controls', async () => {
    TestBed.resetTestingModule();
    service = {
      getTokens: jest.fn(),
      getDefinition: jest.fn().mockResolvedValue({
        definitionJson: {
          fields: [
            {
              key: 'sn',
              label: 'Serial',
              type: 'text',
              required: false,
              scope: 'item',
              role: 'serialNumber',
            },
          ],
        },
        draft: null,
      }),
      defineTemplate: jest.fn(),
      saveDraft: jest.fn(),
      discardDraft: jest.fn(),
    };
    TestBed.configureTestingModule({
      imports: [TemplateDefineComponent],
      providers: [
        { provide: AdminTemplatesService, useValue: service },
        { provide: ConfirmService, useValue: { confirm: jest.fn() } },
        {
          provide: ToastService,
          useValue: { showSuccess: jest.fn(), showError: jest.fn() },
        },
        { provide: Router, useValue: { navigate: jest.fn(), url: '/admin' } },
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
    expect(q(f, '[data-testid="save-draft"]')).toBeNull();
    await f.componentInstance.saveDraft();
    expect(service.saveDraft).not.toHaveBeenCalled();
  });
});
