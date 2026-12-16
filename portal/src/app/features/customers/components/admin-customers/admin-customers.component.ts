import {
  Component,
  OnInit,
  OnDestroy,
  ViewChild,
  inject,
  signal,
  computed,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { Subscription } from 'rxjs';
import { CustomerLocalRepo } from '@portal/core/offline/repos/customer-local.repo';
import { LocalCustomer } from '@portal/core/offline/models/types';
import { AdminCustomersService } from '@portal/features/customers/services/admin-customers.service';
import { UserPreferencesService } from '@portal/core/services/user-preferences.service';
import { ToastService } from '@portal/shared/toast/toast.service';
import { ConfirmService } from '@portal/shared/confirm/confirm.service';
import { CustomerBrandingPanelComponent } from '@portal/features/customers/components/customer-branding-panel/customer-branding-panel.component';

import { ActionsMenuComponent } from '@portal/shared/components/actions-menu/actions-menu.component';

@Component({
  selector: 'app-admin-customers',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    CustomerBrandingPanelComponent,
    ActionsMenuComponent,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './admin-customers.component.html',
})
export class AdminCustomersComponent implements OnInit, OnDestroy {
  private customerRepo = inject(CustomerLocalRepo);
  private toast = inject(ToastService);
  private confirmService = inject(ConfirmService);
  private adminCustomers = inject(AdminCustomersService);

  public customers = signal<LocalCustomer[]>([]);
  public prefs = inject(UserPreferencesService);
  public isCompactMode = computed(() => this.prefs.preferences().compactMode);
  private changesSub?: Subscription;

  public deletingIds = new Set<string>();

  @ViewChild('customerForm') customerForm?: NgForm;

  // Create Form
  public formName = '';
  public formCode = '';
  public formEmail = '';
  public formPhone = '';
  public formError = '';

  // Edit Form
  public editingCustomer: LocalCustomer | null = null;
  public editName = '';
  public editCode = '';
  public editEmail = '';
  public editPhone = '';
  public editError = '';

  // Branding panel (online-only)
  public brandingCustomer = signal<LocalCustomer | null>(null);

  public openBranding(customer: LocalCustomer) {
    this.editingCustomer = null;
    this.brandingCustomer.set(null);
    // Re-create the panel so it starts from this customer's latest version.
    queueMicrotask(() => this.brandingCustomer.set(customer));
  }

  // Deactivate Form
  public selectedCustomer: LocalCustomer | null = null;
  public deactivationReason = '';
  public deactivationError = '';

  ngOnInit() {
    void this.reloadStream();
    this.changesSub = this.customerRepo.changes$.subscribe(() => {
      void this.reloadStream();
    });
  }

  ngOnDestroy() {
    this.changesSub?.unsubscribe();
  }

  private async reloadStream() {
    const data = await this.customerRepo.list();
    this.customers.set(data);
  }

  public async onSubmitCreate() {
    this.formError = '';

    if (!this.formName.trim()) {
      this.formError = 'Name is required';
      return;
    }

    try {
      await this.adminCustomers.createCustomer({
        name: this.formName,
        code: this.formCode || null,
        email: this.formEmail || null,
        phone: this.formPhone || null,
      });

      // Clears touched state too, so the empty form shows no "required" error.
      this.customerForm?.resetForm();
      this.formName = '';
      this.formCode = '';
      this.formEmail = '';
      this.formPhone = '';
    } catch (error) {
      const e = error as Error;
      this.formError = 'Failed to create customer locally: ' + e.message;
    }
  }

  public promptEdit(customer: LocalCustomer) {
    if (customer.syncState === 'CONFLICT') {
      this.toast.showWarning(
        'Cannot edit customer in CONFLICT state. Refresh from server to resolve.',
        'Customer in conflict',
      );
      return;
    }
    this.editingCustomer = customer;
    this.editName = customer.name;
    this.editCode = customer.code || '';
    this.editEmail = customer.email || '';
    this.editPhone = customer.phone || '';
    this.editError = '';
  }

  public cancelEdit() {
    this.editingCustomer = null;
  }

  public async confirmEdit() {
    if (!this.editingCustomer) return;

    if (!this.editName.trim()) {
      this.editError = 'Name is required';
      return;
    }

    const updated: LocalCustomer = {
      ...this.editingCustomer,
      name: this.editName,
      code: this.editCode || null,
      email: this.editEmail || null,
      phone: this.editPhone || null,
      syncState: 'PENDING',
    };

    try {
      await this.adminCustomers.updateCustomer(this.editingCustomer, {
        name: updated.name,
        code: updated.code || null,
        email: updated.email || null,
        phone: updated.phone || null,
      });

      this.editingCustomer = null;
    } catch (error) {
      const e = error as Error;
      this.editError = 'Failed to update customer: ' + e.message;
    }
  }

  public promptDeactivate(customer: LocalCustomer) {
    if (customer.syncState === 'CONFLICT') {
      this.toast.showWarning(
        'Cannot deactivate customer in CONFLICT state. Refresh from server to resolve.',
        'Customer in conflict',
      );
      return;
    }
    this.selectedCustomer = customer;
    this.deactivationReason = '';
    this.deactivationError = '';
  }

  public cancelDeactivate() {
    this.selectedCustomer = null;
  }

  public async confirmDeactivate() {
    if (!this.selectedCustomer) return;

    if (!this.deactivationReason.trim()) {
      this.deactivationError = 'Reason is mandatory for deactivation';
      return;
    }

    await this.performToggle(
      this.selectedCustomer,
      false,
      this.deactivationReason,
    );
    this.selectedCustomer = null;
  }

  public async onToggleActive(customer: LocalCustomer) {
    if (customer.syncState === 'CONFLICT') {
      this.toast.showWarning(
        'Cannot modify customer in CONFLICT state. Refresh from server to resolve.',
        'Customer in conflict',
      );
      return;
    }

    if (customer.isActive) {
      this.promptDeactivate(customer);
    } else {
      await this.performToggle(customer, true);
    }
  }

  private async performToggle(
    customer: LocalCustomer,
    isActive: boolean,
    reason?: string,
  ) {
    try {
      await this.adminCustomers.setCustomerActive(customer, isActive, reason);
    } catch (error) {
      console.error(error);
    }
  }

  public async onDelete(customer: LocalCustomer) {
    if (this.deletingIds.has(customer.id)) return;

    const ok = await this.confirmService.confirm({
      title: `Delete ${customer.name}?`,
      message:
        'Its reports and users stay but lose the link. This cannot be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    this.deletingIds.add(customer.id);

    try {
      await this.adminCustomers.deleteCustomer(customer);
      await this.reloadStream();
    } catch (error) {
      console.error(error);
      this.formError = 'Failed to delete customer.';
    } finally {
      this.deletingIds.delete(customer.id);
    }
  }
}
