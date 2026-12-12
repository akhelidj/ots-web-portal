/**
 * The templates list shows ONE row per template key (its highest version, whatever its
 * status) and keeps the older versions behind an expander on that row.
 */
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminTemplatesComponent } from './admin-templates.component';
import {
  AdminTemplateItem,
  AdminTemplatesService,
} from '@portal/features/templates/services/admin-templates.service';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';
import { UserPreferencesService } from '@portal/core/services/user-preferences.service';
import { SessionService } from '@portal/core/auth/services/session.service';

function item(
  id: string,
  templateKey: string,
  templateVersion: number,
  approvalStatus: AdminTemplateItem['approvalStatus'] = 'APPROVED',
  reportCount?: number,
): AdminTemplateItem {
  return {
    id,
    templateKey,
    templateVersion,
    status: 'ACTIVE',
    changeNote: 'n',
    createdAt: new Date().toISOString(),
    createdById: 'u1',
    approvalStatus,
    approvedById: null,
    approvedAt: null,
    rejectionReason: null,
    definitionJson: null,
    reportCount,
  };
}

describe('AdminTemplatesComponent: latest version per key', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function render(items: AdminTemplateItem[]) {
    TestBed.configureTestingModule({
      imports: [AdminTemplatesComponent],
      providers: [
        provideRouter([]),
        {
          provide: AdminTemplatesService,
          useValue: { templates: signal(items), fetchAll: jest.fn() },
        },
        { provide: ConnectivityService, useValue: { isOnline: signal(true) } },
        {
          provide: SessionService,
          useValue: { profile: signal({ role: 'ADMIN' }) },
        },
        {
          provide: UserPreferencesService,
          useValue: { preferences: signal({ compactMode: false }) },
        },
      ],
    });
    const fixture: ComponentFixture<AdminTemplatesComponent> =
      TestBed.createComponent(AdminTemplatesComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return fixture;
  }

  const el = (f: ComponentFixture<AdminTemplatesComponent>) =>
    f.nativeElement as HTMLElement;
  const has = (f: ComponentFixture<AdminTemplatesComponent>, testid: string) =>
    el(f).querySelector(`[data-testid="${testid}"]`) !== null;

  it('shows only the highest version, even when it is pending, and hides the rest', async () => {
    const f = await render([
      item('a1', 'A', 1),
      item('a2', 'A', 2),
      item('a3', 'A', 3, 'PENDING_APPROVAL'),
      item('b1', 'B', 1),
    ]);
    expect(has(f, 'latest-a3')).toBe(true);
    expect(has(f, 'latest-b1')).toBe(true);
    expect(has(f, 'latest-a1')).toBe(false);
    expect(has(f, 'older-a1')).toBe(false);
    expect(has(f, 'older-a2')).toBe(false);
    // only the key with older versions gets an expander
    expect(has(f, 'toggle-A')).toBe(true);
    expect(has(f, 'toggle-B')).toBe(false);
  });

  it('expands and collapses the older versions, newest first', async () => {
    const f = await render([
      item('a1', 'A', 1),
      item('a2', 'A', 2),
      item('a3', 'A', 3),
    ]);
    const toggle = () =>
      el(f).querySelector<HTMLButtonElement>('[data-testid="toggle-A"]')!;

    toggle().click();
    await f.whenStable();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    const older = Array.from(
      el(f).querySelectorAll('[data-testid^="older-"]'),
    ).map((r) => r.getAttribute('data-testid'));
    expect(older).toEqual(['older-a2', 'older-a1']);

    toggle().click();
    await f.whenStable();
    expect(has(f, 'older-a2')).toBe(false);
  });

  it('words the earlier-versions toggle in plain language', async () => {
    const f = await render([item('a1', 'A', 1), item('a2', 'A', 2)]);
    const toggle = () =>
      el(f).querySelector<HTMLButtonElement>('[data-testid="toggle-A"]')!;
    expect(toggle().textContent?.trim()).toBe('1 earlier version');
    toggle().click();
    await f.whenStable();
    expect(toggle().textContent?.trim()).toBe('Hide earlier versions');
  });

  it('says at a glance whether a version is used by reports', async () => {
    const f = await render([
      item('used', 'A', 2, 'APPROVED', 12),
      item('one', 'B', 1, 'APPROVED', 1),
      item('none', 'C', 1, 'APPROVED', 0),
    ]);
    const pill = (id: string) =>
      el(f).querySelector(`[data-testid="usage-${id}"]`)?.textContent?.trim();
    expect(pill('used')).toBe('12 reports');
    expect(pill('one')).toBe('1 report');
    expect(pill('none')).toBe('Not used');
  });

  it('shows no usage pill when the API did not send a count', async () => {
    const f = await render([item('x', 'A', 1)]);
    expect(has(f, 'usage-x')).toBe(false);
  });

  it('groups the row actions into one menu', async () => {
    const f = await render([item('p', 'A', 1, 'PENDING_APPROVAL', 3)]);
    const row = el(f).querySelector('[data-testid="latest-p"]')!;
    // Closed: no loose action buttons, only the menu trigger.
    expect(row.querySelectorAll('[role="menuitem"]').length).toBe(0);
    const trigger = row.querySelector<HTMLButtonElement>(
      'app-actions-menu button[aria-haspopup="menu"]',
    )!;
    expect(trigger.textContent).toContain('Actions');
    trigger.click();
    await f.whenStable();
    const labels = Array.from(row.querySelectorAll('[role="menuitem"]')).map(
      (b) => b.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(labels).toEqual([
      'Approve',
      'Reject',
      'Deprecate',
      'Delete Also deletes 3 reports',
    ]);
  });
});
