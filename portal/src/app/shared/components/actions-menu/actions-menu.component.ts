import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';

/**
 * A compact "Actions" button that opens a menu of the items projected into it, so a row
 * with several actions stays one control wide.
 *
 *   <app-actions-menu label="Actions for FISHING_JAR">
 *     <button type="button" role="menuitem" class="actions-menu-item">Approve</button>
 *   </app-actions-menu>
 *
 * Items are plain buttons or links with `role="menuitem"`; picking one closes the menu.
 * The menu is a top-layer popover placed against the viewport (it flips above the button
 * when there is no room below), so no table overflow can clip it. It closes on outside
 * click, Escape, scroll and resize rather than drifting away from its button.
 */
@Component({
  selector: 'app-actions-menu',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <button
      #trigger
      type="button"
      class="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="label()"
      (click)="toggle()"
    >
      Actions
      <svg
        class="h-3.5 w-3.5 transition-transform"
        [class.rotate-180]="open()"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>

    @if (open()) {
      <div
        #menu
        popover="manual"
        role="menu"
        [attr.aria-label]="label()"
        class="fixed z-50 m-0 min-w-[10rem] border border-border bg-card py-1 text-left shadow-lg"
        [style.left.px]="left()"
        [style.top.px]="top()"
      >
        <ng-content />
      </div>
    }
  `,
})
export class ActionsMenuComponent {
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Accessible name of the button and the menu, e.g. "Actions for FISHING_JAR v6". */
  public readonly label = input('Actions');

  protected readonly open = signal(false);
  protected readonly left = signal(0);
  protected readonly top = signal(0);

  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  private static readonly MARGIN = 8;
  private static readonly GAP = 4;

  constructor() {
    effect((onCleanup) => {
      const el = this.menu()?.nativeElement;
      if (!el) return;
      if (
        typeof el.showPopover === 'function' &&
        !el.matches(':popover-open')
      ) {
        el.showPopover();
      }
      this.place(el);
      this.items(el)[0]?.focus();

      const close = (event: Event) => {
        if (event.type === 'scroll' && el.contains(event.target as Node))
          return;
        this.open.set(false);
      };
      window.addEventListener('scroll', close, {
        capture: true,
        passive: true,
      });
      window.addEventListener('resize', close);
      onCleanup(() => {
        window.removeEventListener('scroll', close, { capture: true });
        window.removeEventListener('resize', close);
      });
    });
  }

  protected toggle(): void {
    this.open.update((v) => !v);
  }

  /** Right-aligned under the button; above it when there is no room below. Always on screen. */
  private place(el: HTMLElement): void {
    const { MARGIN, GAP } = ActionsMenuComponent;
    const rect = this.host.nativeElement.getBoundingClientRect();
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const left = Math.min(
      Math.max(rect.right - width, MARGIN),
      window.innerWidth - width - MARGIN,
    );
    const below = rect.bottom + GAP;
    const above = rect.top - GAP - height;
    const fitsBelow = below + height <= window.innerHeight - MARGIN;
    const top = !fitsBelow && above >= MARGIN ? above : below;
    this.left.set(left);
    this.top.set(
      Math.max(MARGIN, Math.min(top, window.innerHeight - height - MARGIN)),
    );
  }

  private items(root: HTMLElement): HTMLElement[] {
    return Array.from(
      root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
    );
  }

  /** Arrow keys move between items, like a native menu. */
  @HostListener('keydown', ['$event'])
  protected onMenuKey(event: KeyboardEvent): void {
    const menu = this.menu()?.nativeElement;
    if (!menu || !menu.contains(event.target as Node)) return;
    const items = this.items(menu);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    }
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    const target = event.target as Node;
    // Outside the control, or on a menu item (picking one closes the menu).
    if (
      !this.host.nativeElement.contains(target) ||
      this.menu()?.nativeElement.contains(target)
    ) {
      this.open.set(false);
    }
  }

  @HostListener('keydown.escape')
  protected onEscape(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }
}
