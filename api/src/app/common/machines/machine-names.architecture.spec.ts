/**
 * Only the machines may name a pipe state or a batch state. Everything else asks the
 * machine, so a status can never be written by a rule that lives somewhere else.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = join(__dirname, '..', '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

const NAMES = [
  /SerialApprovalStatus\.[A-Z_]+/,
  /InspectionApprovalBatchStatus\.[A-Z_]+/,
  /['"](NOT_INSPECTED|INSPECTED_DRAFT|SUBMITTED_FOR_APPROVAL)['"]/,
];

describe('pipe and batch states are named only in their machines', () => {
  const files = sources(SRC).filter((f) => {
    const rel = relative(SRC, f).split(sep).join('/');
    return (
      !rel.endsWith('.spec.ts') &&
      !rel.includes('/machines/') &&
      !rel.includes('/__testing__/')
    );
  });

  it('scans the application code', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it.each(files.map((f) => [relative(SRC, f).split(sep).join('/'), f]))(
    '%s',
    (_name, file) => {
      const text = readFileSync(file, 'utf8');
      const found = NAMES.map((re) => text.match(re)?.[0]).filter(Boolean);
      expect(found).toEqual([]);
    },
  );

  // Reading a template's state is everywhere (is it usable?); writing it is not.
  it.each(files.map((f) => [relative(SRC, f).split(sep).join('/'), f]))(
    'writes no template state outside its machine: %s',
    (_name, file) => {
      const text = readFileSync(file, 'utf8');
      const write =
        /(?:data|create|update)\s*:\s*\{[^{}]*\b(?:status|approvalStatus)\s*:\s*Template(?:Approval)?Status\./;
      expect(write.test(text)).toBe(false);
    },
  );

  it.each(files.map((f) => [relative(SRC, f).split(sep).join('/'), f]))(
    'writes no report or rework report status outside its machine: %s',
    (_name, file) => {
      const text = readFileSync(file, 'utf8');
      const write =
        /(?:data|create|update)\s*:\s*\{[^{}]*\bstatus\s*:\s*(?:InspectionReportStatus|ChildReportStatus)\./;
      expect(write.test(text)).toBe(false);
    },
  );
});
