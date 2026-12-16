import { TestBed } from '@angular/core/testing';
import { EMPTY } from 'rxjs';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { LocalCustomer } from '@portal/core/offline/models/types';
import { AdminCustomersService } from '@portal/features/customers/services/admin-customers.service';
import { ConfirmService } from '@portal/shared/confirm/confirm.service';
import { ToastService } from '@portal/shared/toast/toast.service';
import { AdminCustomersComponent } from './admin-customers.component';

describe('AdminCustomersComponent delete', () => {
  const customer = { id: 'c1', name: 'Acme' } as LocalCustomer;

  const setup = (confirmed: boolean) => {
    const deleteCustomer = jest.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CustomerLocalRepo,
          useValue: { changes$: EMPTY, list: async () => [] },
        },
        {
          provide: AdminCustomersService,
          useValue: { deleteCustomer, loadStream: async () => undefined },
        },
        { provide: ToastService, useValue: {} },
        {
          provide: ConfirmService,
          useValue: { confirm: async () => confirmed },
        },
      ],
    });
    const component = TestBed.runInInjectionContext(
      () => new AdminCustomersComponent(),
    );
    return { component, deleteCustomer };
  };

  it('does nothing when the confirmation is cancelled', async () => {
    const { component, deleteCustomer } = setup(false);

    await component.onDelete(customer);

    expect(deleteCustomer).not.toHaveBeenCalled();
  });

  it('deletes once confirmed', async () => {
    const { component, deleteCustomer } = setup(true);

    await component.onDelete(customer);

    expect(deleteCustomer).toHaveBeenCalledWith(customer);
  });
});

describe('AdminCustomersComponent create', () => {
  it('shows no required error on the emptied form', async () => {
    TestBed.configureTestingModule({
      imports: [AdminCustomersComponent],
      providers: [
        {
          provide: CustomerLocalRepo,
          useValue: { changes$: EMPTY, list: async () => [] },
        },
        {
          provide: AdminCustomersService,
          useValue: {
            createCustomer: async () => undefined,
            loadStream: async () => undefined,
          },
        },
        { provide: ToastService, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(AdminCustomersComponent);
    const page = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const name = page.querySelector<HTMLInputElement>('#c-name')!;
    name.value = 'Acme';
    name.dispatchEvent(new Event('input'));
    name.dispatchEvent(new Event('blur'));
    await settle();

    await fixture.componentInstance.onSubmitCreate();
    await settle();

    expect(name.value).toBe('');
    expect(page.textContent).not.toContain('Company Name is required');
  });
});
