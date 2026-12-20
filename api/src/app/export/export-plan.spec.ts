import { ForbiddenException } from '@nestjs/common';
import { exportNames, planExport } from './export-plan';

const base = {
  isCustomer: false,
  parentStatus: 'IN_INSPECTION' as const,
  revisionNumber: 0,
  currentRevision: 0,
};

describe('planExport', () => {
  it('lets staff export at any stage, as a draft until approved', () => {
    const plan = planExport(base);
    expect(plan).toMatchObject({
      includeParent: true,
      includeChild: false,
      isDraft: true,
    });
  });

  it('refuses a customer until the report or its rework is approved', () => {
    expect(() => planExport({ ...base, isCustomer: true })).toThrow(
      ForbiddenException,
    );
  });

  it('gives a customer an approved report without an unfinished rework', () => {
    const plan = planExport({
      ...base,
      isCustomer: true,
      parentStatus: 'APPROVED',
      child: { status: 'IN_INSPECTION' },
    });
    expect(plan).toMatchObject({
      includeParent: true,
      includeChild: false,
      isDraft: false,
      childIsDraft: true,
    });
  });

  it('gives a customer an approved rework alone when its parent is not approved', () => {
    const plan = planExport({
      ...base,
      isCustomer: true,
      child: { status: 'APPROVED' },
    });
    expect(plan).toMatchObject({ includeParent: false, includeChild: true });
  });

  it('gives staff the rework as soon as it exists', () => {
    const plan = planExport({ ...base, child: { status: 'DRAFT' } });
    expect(plan).toMatchObject({ includeChild: true, childIsDraft: true });
  });

  it('treats an older revision as history, not a draft', () => {
    const plan = planExport({
      ...base,
      revisionNumber: 1,
      currentRevision: 2,
    });
    expect(plan.isDraft).toBe(false);
  });
});

describe('exportNames', () => {
  const names = (over: Partial<Parameters<typeof exportNames>[0]> = {}) =>
    exportNames({
      poNumber: ' po 12 ',
      reportNumber: 'R-7',
      revisionNumber: 0,
      isDraft: false,
      childIsDraft: false,
      ...over,
    });

  it('builds the parent name from the PO and report number', () => {
    expect(names().parentBase).toBe('OTS_PO_12_R-7');
  });

  it('falls back when there is no PO or report number', () => {
    const n = names({ poNumber: '  ', reportNumber: null });
    expect(n.parentBase).toBe('OTS_NOPO_UNKNOWN');
  });

  it('marks a draft and a reopened revision', () => {
    expect(names({ isDraft: true }).parentBase).toBe('OTS_PO_12_R-7_DRAFT');
    expect(names({ revisionNumber: 2 }).parentBase).toBe('OTS_PO_12_R-7_2');
  });

  it('uses the rework number, or the type when it equals the parent', () => {
    expect(
      names({ child: { reportNumber: 'R-7-RW', type: 'REWORK' } }).childBase,
    ).toBe('OTS_PO_12_R-7-RW');
    expect(
      names({ child: { reportNumber: 'R-7', type: 'REWORK' } }).childNum,
    ).toBe('R-7_rework');
  });

  it('marks an unfinished rework as a draft', () => {
    const n = names({
      childIsDraft: true,
      child: { reportNumber: 'R-7-RW', type: 'REWORK' },
    });
    expect(n.childBase).toBe('OTS_PO_12_R-7-RW_DRAFT');
  });
});
