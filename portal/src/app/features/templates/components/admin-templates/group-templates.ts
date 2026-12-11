/** One template key: its newest version, and the older versions behind it. */
export interface TemplateGroup<T> {
  templateKey: string;
  latest: T;
  older: T[];
}

/**
 * Group template versions by key. The latest is the highest version number, whatever its
 * status (a pending or rejected upload still counts as the newest). Older versions are
 * listed newest first; groups keep the order in which their key first appears.
 */
export function groupTemplates<
  T extends { templateKey: string; templateVersion: number },
>(items: readonly T[]): TemplateGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const item of items) {
    const list = byKey.get(item.templateKey) ?? [];
    list.push(item);
    byKey.set(item.templateKey, list);
  }
  return [...byKey.entries()].map(([templateKey, versions]) => {
    const sorted = [...versions].sort(
      (a, b) => b.templateVersion - a.templateVersion,
    );
    // a key only exists in the map with at least one version
    return { templateKey, latest: sorted[0] as T, older: sorted.slice(1) };
  });
}
