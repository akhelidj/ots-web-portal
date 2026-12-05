/**
 * Architecture guard (API). Keeps the Nest module structure honest as the code grows:
 *
 *   foundation — `common`, `prisma`, `statistics`, `storage`, `config`: building blocks every
 *                other module may use. They may only depend on each other (and only the
 *                directions listed below), never on a business module.
 *   business   — auth, inspection-reports, workflow, revision, export, template, …: may use
 *                the foundation and each other, but never in a cycle.
 *
 * Plus: no import cycles between files, and none between modules. A plain static scan of the
 * source (no build), so it runs with the unit tests and fails CI the moment a dependency points
 * the wrong way. See docs/architecture/module-boundaries.md.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve, sep } from 'path';

const APP_DIR = __dirname;

/** What each foundation module may import (besides itself). */
const FOUNDATION: Record<string, string[]> = {
  common: ['prisma'],
  prisma: [],
  statistics: [],
  storage: [],
  config: [],
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.ts$/.test(entry.name) && !/\.(spec|d)\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [`${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(c)) return c;
  }
  return null;
}

function buildGraph(): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const file of sourceFiles(APP_DIR)) {
    const deps = new Set<string>();
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(
      /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g,
    )) {
      const target = resolveImport(file, m[1] ?? m[2] ?? '');
      if (target && target !== file) deps.add(target);
    }
    graph.set(file, [...deps]);
  }
  return graph;
}

/** The first folder under `app/`, or the file's own name for the root files. */
function moduleOf(file: string): string {
  const parts = relative(APP_DIR, file).split(sep);
  return parts.length === 1 ? (parts[0] ?? 'app') : (parts[0] ?? 'app');
}

/** Strongly connected components with more than one node (Tarjan). */
function cycles<T>(graph: Map<T, T[]>): T[][] {
  let index = 0;
  const stack: T[] = [];
  const onStack = new Set<T>();
  const idx = new Map<T, number>();
  const low = new Map<T, number>();
  const out: T[][] = [];
  const visit = (v: T): void => {
    idx.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) ?? 0, low.get(w) ?? 0));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) ?? 0, idx.get(w) ?? 0));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const component: T[] = [];
      let w: T | undefined;
      do {
        w = stack.pop();
        if (w === undefined) break;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) out.push(component);
    }
  };
  for (const v of graph.keys()) if (!idx.has(v)) visit(v);
  return out;
}

describe('api architecture', () => {
  const graph = buildGraph();
  const rel = (f: string) => relative(APP_DIR, f).split(sep).join('/');

  it('scans a plausible number of source files', () => {
    expect(graph.size).toBeGreaterThan(80);
  });

  it('has no import cycles between files', () => {
    const found = cycles(graph).map((c) => c.map(rel).join(' <-> '));
    expect(found).toEqual([]);
  });

  it('has no dependency cycles between modules', () => {
    const modules = new Map<string, string[]>();
    for (const [file, deps] of graph) {
      const from = moduleOf(file);
      const set = new Set(modules.get(from) ?? []);
      for (const d of deps) if (moduleOf(d) !== from) set.add(moduleOf(d));
      modules.set(from, [...set]);
    }
    expect(cycles(modules).map((c) => c.join(' <-> '))).toEqual([]);
  });

  it('keeps the foundation modules free of business modules', () => {
    const violations: string[] = [];
    for (const [file, deps] of graph) {
      const from = moduleOf(file);
      const allowed = FOUNDATION[from];
      if (!allowed) continue;
      for (const dep of deps) {
        const to = moduleOf(dep);
        if (to !== from && !allowed.includes(to)) {
          violations.push(`${from} -> ${to}: ${rel(file)} imports ${rel(dep)}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
