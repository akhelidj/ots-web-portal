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
});
