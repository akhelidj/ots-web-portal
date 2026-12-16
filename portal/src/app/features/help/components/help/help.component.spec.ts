import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '@portal/core/auth/services/session.service';
import { APP_ROLES, AppRole } from '@portal/core/constants/app.constants';
import { HelpContentService } from '@portal/features/help/services/help-content.service';
import { HelpComponent } from './help.component';

describe('HelpComponent', () => {
  const render = (role: AppRole): HTMLElement => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HelpComponent],
      providers: [
        provideRouter([]),
        { provide: SessionService, useValue: { profile: () => ({ role }) } },
      ],
    });
    const fixture = TestBed.createComponent(HelpComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it.each(Object.values(APP_ROLES))('renders every section for %s', (role) => {
    const page = render(role);
    const sections =
      TestBed.inject(HelpContentService).getSectionsForRole(role);

    expect(sections.length).toBeGreaterThan(0);
    expect(page.querySelectorAll('app-help-card')).toHaveLength(
      sections.length,
    );
  });

  it('keeps request terms away from customers', () => {
    expect(render(APP_ROLES.CUSTOMER).textContent).not.toContain(
      'Making a request',
    );
    expect(render(APP_ROLES.ADMIN).textContent).toContain('Making a request');
  });
});
