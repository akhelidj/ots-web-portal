import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { AppRoutes } from '@portal/core/navigation/constants/routes.constants';

@Component({
  selector: 'app-access-denied',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './access-denied.component.html',
})
export class AccessDeniedComponent {
  private router = inject(Router);

  goHome() {
    void this.router.navigate(['/', AppRoutes.LOGIN]);
  }
}
