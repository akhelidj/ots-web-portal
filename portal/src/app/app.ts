import {
  Component,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { environment } from '@app-env/environment';
import { ToastComponent } from '@portal/shared/toast/toast.component';
import { ConfirmDialogComponent } from '@portal/shared/confirm/confirm-dialog.component';
import { SystemNoticeComponent } from '@portal/shared/system-notice/system-notice.component';

@Component({
  imports: [
    RouterModule,
    ToastComponent,
    ConfirmDialogComponent,
    SystemNoticeComponent,
  ],
  selector: 'app-root',
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private http = inject(HttpClient);

  ngOnInit() {
    this.http.get(environment.apiUrl + '/health').subscribe({
      next: () => {
        // no-op health check warm-up
      },
      error: () => {
        // no-op: app handles API failures where needed
      },
    });
  }
}
