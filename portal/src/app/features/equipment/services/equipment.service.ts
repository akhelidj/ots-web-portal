import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '@app-env/environment';
import { SessionService } from '@portal/core/auth/services/session.service';
import { splitToolNumbers } from './tool-numbers';

export interface ToolCategory {
  id: string;
  name: string;
  isActive: boolean;
  version: number;
}

export interface Tool {
  id: string;
  name: string;
  number: string;
  categoryId: string | null;
  isActive: boolean;
  version: number;
}

interface Inventory {
  categories: ToolCategory[];
  tools: Tool[];
}

/** One group of the "Add from inventory" picker. */
export interface ToolGroup {
  label: string;
  tools: Tool[];
}

export const UNCATEGORISED_LABEL = 'Uncategorised';

/**
 * The tenant's equipment inventory (ADR-0014): reference data for the report header's
 * `object-list` pickers, managed by ADMIN/SUPERVISOR on the Equipment screen.
 *
 * Deliberately NOT part of the offline-sync core (no outbox, no IndexedDB schema): reads
 * fall back to the last inventory this device fetched (per tenant, in localStorage) so
 * the picker still works offline; management is online-only. A report copies the picked
 * `{ name, number }` — nothing here is ever referenced from report data.
 */
@Injectable({ providedIn: 'root' })
export class EquipmentService {
  private http = inject(HttpClient);
  private session = inject(SessionService);
  private readonly url = `${environment.apiUrl}/equipment`;

  readonly categories = signal<ToolCategory[]>([]);
  readonly tools = signal<Tool[]>([]);
  readonly loaded = signal(false);

  /** Active tools grouped by category for the picker; empty groups are omitted. */
  readonly pickerGroups = computed<ToolGroup[]>(() => {
    const categories = new Map(this.categories().map((c) => [c.id, c]));
    const groups = new Map<string, ToolGroup>();
    for (const tool of this.tools()) {
      if (!tool.isActive) continue;
      const category = tool.categoryId ? categories.get(tool.categoryId) : null;
      if (category && !category.isActive) continue;
      const label = category?.name ?? UNCATEGORISED_LABEL;
      const group = groups.get(label) ?? { label, tools: [] };
      // A tool that lists several numbers (`A1;B2`) is offered once per number, so a pick
      // copies a single `{ name, number }`. One or no number: the tool as it is.
      const numbers = splitToolNumbers(tool.number);
      if (numbers.length > 1) {
        for (const number of numbers) {
          group.tools.push({ ...tool, id: `${tool.id}::${number}`, number });
        }
      } else {
        group.tools.push(tool);
      }
      groups.set(label, group);
    }
    // Named categories alphabetically, "Uncategorised" last.
    return [...groups.values()].sort((a, b) =>
      a.label === UNCATEGORISED_LABEL
        ? 1
        : b.label === UNCATEGORISED_LABEL
          ? -1
          : a.label.localeCompare(b.label),
    );
  });

  /** Fetches the inventory; offline or on failure it keeps the last cached copy. */
  async load(): Promise<void> {
    try {
      const inventory = await firstValueFrom(
        this.http.get<Inventory>(this.url),
      );
      this.apply(inventory);
      this.writeCache(inventory);
    } catch {
      if (!this.loaded()) {
        const cached = this.readCache();
        if (cached) this.apply(cached);
      }
    }
  }

  /** The management calls below throw (normalised message) so the screen can toast. */
  async createCategory(name: string): Promise<void> {
    await firstValueFrom(
      this.http.post<ToolCategory>(`${this.url}/categories`, { name }),
    );
    await this.load();
  }

  async updateCategory(
    category: ToolCategory,
    changes: { name?: string; isActive?: boolean },
  ): Promise<void> {
    await firstValueFrom(
      this.http.patch<ToolCategory>(`${this.url}/categories/${category.id}`, {
        version: category.version,
        ...changes,
      }),
    );
    await this.load();
  }

  async deleteCategory(category: ToolCategory): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${this.url}/categories/${category.id}`),
    );
    await this.load();
  }

  async createTool(tool: {
    name: string;
    number: string;
    categoryId: string | null;
  }): Promise<void> {
    await firstValueFrom(
      this.http.post<Tool>(`${this.url}/tools`, {
        name: tool.name,
        number: tool.number,
        ...(tool.categoryId ? { categoryId: tool.categoryId } : {}),
      }),
    );
    await this.load();
  }

  async updateTool(
    tool: Tool,
    changes: {
      name?: string;
      number?: string;
      categoryId?: string | null;
      isActive?: boolean;
    },
  ): Promise<void> {
    await firstValueFrom(
      this.http.patch<Tool>(`${this.url}/tools/${tool.id}`, {
        version: tool.version,
        ...changes,
      }),
    );
    await this.load();
  }

  async deleteTool(tool: Tool): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.url}/tools/${tool.id}`));
    await this.load();
  }

  private apply(inventory: Inventory): void {
    this.categories.set(inventory.categories);
    this.tools.set(inventory.tools);
    this.loaded.set(true);
  }

  private cacheKey(): string {
    return `ots.equipment.v1:${this.session.profile()?.tenantId ?? 'anonymous'}`;
  }

  private writeCache(inventory: Inventory): void {
    try {
      localStorage.setItem(this.cacheKey(), JSON.stringify(inventory));
    } catch {
      // Storage full or blocked: the picker just won't work offline.
    }
  }

  private readCache(): Inventory | null {
    try {
      const raw = localStorage.getItem(this.cacheKey());
      return raw ? (JSON.parse(raw) as Inventory) : null;
    } catch {
      return null;
    }
  }
}
