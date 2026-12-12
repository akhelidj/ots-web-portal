/**
 * Architecture guard (portal). Keeps the module structure honest as the code grows:
 *
 *   core      — singletons, offline sync, schemas, pure domain logic. Imports nothing above it.
 *   shared    — reusable UI (shell, dialogs, toasts). May use core, never a feature.
 *   features  — one folder per area. May use core and shared; another feature only through the
 *               few edges listed in ALLOWED_FEATURE_EDGES below (add one deliberately, with a reason).
 *
 * Plus: no import cycles between files, and none between modules. This is a plain static scan of
 * the source (no build), so it runs with the unit tests and fails CI the moment a dependency
 * points the wrong way. See docs/architecture/module-boundaries.md.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve, sep } from 'path';

const APP_DIR = __dirname;

/** feature → feature edges that exist on purpose. Anything else is a layering violation. */
const ALLOWED_FEATURE_EDGES: Record<string, string[]> = {
  // the report screens embed equipment picking, the metrics cards and the template form schema
  'features/inspections': [
    'features/equipment',
    'features/metrics',
    'features/templates',
  ],
  // the workspace landing opens inspection reports
  'features/workspaces': ['features/inspections'],
  // the Define wizard picks the inventory equipment a "List of tools" token stands for
  'features/templates': ['features/equipment'],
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
  let base: string;
  if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else if (spec.startsWith('@portal/')) {
    base = join(APP_DIR, spec.slice('@portal/'.length));
  } else return null;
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

/** `core`, `shared`, `features/<name>`, or `app` for the root files (routes, config). */
function moduleOf(file: string): string {
  const parts = relative(APP_DIR, file).split(sep);
  if (parts.length === 1) return 'app';
  if (parts[0] === 'features') return `features/${parts[1]}`;
  return parts[0] ?? 'app';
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

describe('portal architecture', () => {
  const graph = buildGraph();
  const rel = (f: string) => relative(APP_DIR, f).split(sep).join('/');

  it('scans a plausible number of source files', () => {
    expect(graph.size).toBeGreaterThan(100);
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

  it('keeps the layers pointing one way: core ← shared ← features', () => {
    const violations: string[] = [];
    for (const [file, deps] of graph) {
      const from = moduleOf(file);
      for (const dep of deps) {
        const to = moduleOf(dep);
        if (to === from) continue;
        const bad =
          (from === 'core' && to !== 'core') ||
          (from === 'shared' && !['core', 'shared'].includes(to)) ||
          (from.startsWith('features/') &&
            to.startsWith('features/') &&
            !(ALLOWED_FEATURE_EDGES[from] ?? []).includes(to)) ||
          ((from === 'core' ||
            from === 'shared' ||
            from.startsWith('features/')) &&
            to === 'app');
        if (bad)
          violations.push(`${from} -> ${to}: ${rel(file)} imports ${rel(dep)}`);
      }
    }
    expect(violations).toEqual([]);
  });
});
