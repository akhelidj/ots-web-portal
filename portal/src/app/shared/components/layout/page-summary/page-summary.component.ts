import { Component, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-page-summary',
  standalone: true,
  templateUrl: './page-summary.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './page-summary.component.scss',
})
export class PageSummaryComponent {}
