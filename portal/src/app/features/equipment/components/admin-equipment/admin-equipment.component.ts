import {
  Component,
  OnInit,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  EquipmentService,
  Tool,
  ToolCategory,
} from '@portal/features/equipment/services/equipment.service';
import { splitToolNumbers } from '@portal/features/equipment/services/tool-numbers';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';
import { ToastService } from '@portal/shared/toast/toast.service';

type Pending =
  { kind: 'category'; category: ToolCategory } | { kind: 'tool'; tool: Tool };

/**
 * Equipment inventory management (ADR-0014) — shared by the ADMIN and SUPERVISOR
 * workspaces. Online-only: it talks straight to `/equipment`; the report header's
 * picker reads the same list (cached per device for offline use).
 */
@Component({
  selector: 'app-admin-equipment',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './admin-equipment.component.html',
})
export class AdminEquipmentComponent implements OnInit {
  readonly equipment = inject(EquipmentService);
  private toast = inject(ToastService);
  readonly connectivity = inject(ConnectivityService);

  readonly categories = this.equipment.categories;
  readonly tools = this.equipment.tools;
  readonly busy = signal(false);

  /** A delete awaiting its inline confirmation. */
  readonly pending = signal<Pending | null>(null);

  // Create forms
  categoryName = '';
  toolName = '';
  toolNumber = '';
  toolCategoryId = '';

  /** Inline rename of a category (id) / edit of a tool (id). */
  readonly editingCategoryId = signal<string | null>(null);
  readonly editingToolId = signal<string | null>(null);
  editName = '';
  editNumber = '';
  editCategoryId = '';

  private readonly categoryNames = computed(
    () => new Map(this.categories().map((c) => [c.id, c.name])),
  );

  categoryLabel(categoryId: string | null): string {
    return (categoryId && this.categoryNames().get(categoryId)) || '-';
  }

  /** A tool's numbers for the table: one per entry, shown with the `;` they are typed with. */
  numbersLabel(number: string): string {
    return splitToolNumbers(number).join('; ') || '-';
  }

  toolCount(categoryId: string): number {
    return this.tools().filter((t) => t.categoryId === categoryId).length;
  }

  async ngOnInit(): Promise<void> {
    await this.equipment.load();
  }

  // ---- categories ----

  async addCategory(): Promise<void> {
    const name = this.categoryName.trim();
    if (!name) return;
    if (await this.run(() => this.equipment.createCategory(name))) {
      this.categoryName = '';
      this.toast.showSuccess(`Category "${name}" added.`);
    }
  }

  startRenameCategory(category: ToolCategory): void {
    this.editingToolId.set(null);
    this.editName = category.name;
    this.editingCategoryId.set(category.id);
  }

  async saveCategory(category: ToolCategory): Promise<void> {
    const name = this.editName.trim();
    if (!name) return;
    if (
      await this.run(() => this.equipment.updateCategory(category, { name }))
    ) {
      this.editingCategoryId.set(null);
    }
  }

  toggleCategory(category: ToolCategory): Promise<boolean> {
    return this.run(() =>
      this.equipment.updateCategory(category, { isActive: !category.isActive }),
    );
  }

  // ---- tools ----

  async addTool(): Promise<void> {
    const name = this.toolName.trim();
    if (!name) return;
    const ok = await this.run(() =>
      this.equipment.createTool({
        name,
        number: this.toolNumber.trim(),
        categoryId: this.toolCategoryId || null,
      }),
    );
    if (ok) {
      this.toolName = '';
      this.toolNumber = '';
      this.toast.showSuccess(`Tool "${name}" added.`);
    }
  }

  startEditTool(tool: Tool): void {
    this.editingCategoryId.set(null);
    this.editName = tool.name;
    this.editNumber = tool.number;
    this.editCategoryId = tool.categoryId ?? '';
    this.editingToolId.set(tool.id);
  }

  async saveTool(tool: Tool): Promise<void> {
    const name = this.editName.trim();
    if (!name) return;
    const ok = await this.run(() =>
      this.equipment.updateTool(tool, {
        name,
        number: this.editNumber.trim(),
        categoryId: this.editCategoryId || null,
      }),
    );
    if (ok) this.editingToolId.set(null);
  }

  toggleTool(tool: Tool): Promise<boolean> {
    return this.run(() =>
      this.equipment.updateTool(tool, { isActive: !tool.isActive }),
    );
  }

  // ---- delete (inline confirm) ----

  askDeleteCategory(category: ToolCategory): void {
    this.pending.set({ kind: 'category', category });
  }

  askDeleteTool(tool: Tool): void {
    this.pending.set({ kind: 'tool', tool });
  }

  cancelDelete(): void {
    this.pending.set(null);
  }

  async confirmDelete(): Promise<void> {
    const pending = this.pending();
    if (!pending) return;
    const ok = await this.run(() =>
      pending.kind === 'category'
        ? this.equipment.deleteCategory(pending.category)
        : this.equipment.deleteTool(pending.tool),
    );
    if (ok) this.pending.set(null);
  }

  /** Runs one management call; a failure (409 stale version, offline…) becomes a toast. */
  private async run(action: () => Promise<void>): Promise<boolean> {
    this.busy.set(true);
    try {
      await action();
      return true;
    } catch (error) {
      this.toast.showError(
        error instanceof Error && error.message
          ? error.message
          : 'The change could not be saved.',
      );
      // A stale version means someone else changed it: show the current list.
      await this.equipment.load();
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
