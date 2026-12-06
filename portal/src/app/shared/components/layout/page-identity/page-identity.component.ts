import { Component, input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-page-identity',
  standalone: true,
  templateUrl: './page-identity.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './page-identity.component.scss',
})
export class PageIdentityComponent {
  title = input.required<string>();
}
