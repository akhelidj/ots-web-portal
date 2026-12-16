import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-help-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <section
      class="rounded-2xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm"
    >
      <p class="text-xs uppercase tracking-[0.1em] text-neutral-500">
        {{ eyebrow }}
      </p>
      <h2 class="mt-2 text-xl tracking-tight text-neutral-900">{{ title }}</h2>
      <div class="mt-4 space-y-3 text-sm text-neutral-700">
        <ng-content />
      </div>
    </section>
  `,
})
export class HelpCardComponent {
  @Input({ required: true }) eyebrow!: string;
  @Input({ required: true }) title!: string;
}
