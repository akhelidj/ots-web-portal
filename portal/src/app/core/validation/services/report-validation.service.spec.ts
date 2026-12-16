import {
  ReportValidationService,
  ValidationResult,
} from './report-validation.service';
import {
  LocalInspectionReport,
  LocalSerialNumber,
} from '@portal/core/offline/models/types';

/**
 * The required-field set comes from the report's definitionJson. A null or malformed definition
 * enforces no required fields and never throws.
 */

const BASE_REPORT: LocalInspectionReport = {
  id: 'r1',
  customerId: 'c1',
  poNumber: 'PO-1',
  status: 'DRAFT' as LocalInspectionReport['status'],
  templateKey: 'DRILL_PIPE_REPORT',
  templateVersion: 1,
  templateHash: 'hash',
  version: 1,
};

/** Its only required item field is `Sentinel Check`. */
const SENTINEL_DEFINITION = {
  templateKey: 'DRILL_PIPE_REPORT',
  templateVersion: 1,
  sections: [{ key: 'box', title: 'Box Connection' }],
  fields: [
    {
      key: 'box.sentinelCheck',
      label: 'Sentinel Check',
      type: 'text',
      required: true,
      scope: 'item',
      section: 'box',
    },
  ],
};

function makeSerial(
  inspectionJson: Record<string, unknown>,
): LocalSerialNumber {
  return {
    id: 's1',
    inspectionReportId: 'r1',
    value: 'SN-001',
    version: 1,
    inspectionJson,
  };
}

describe('ReportValidationService — definitionJson cutover (Consumer B)', () => {
  let service: ReportValidationService;

  beforeEach(() => {
    service = new ReportValidationService();
  });

  it('(a) derives the required-field set from definitionJson when present', () => {
    const report = { ...BASE_REPORT, definitionJson: SENTINEL_DEFINITION };
    // emiResult present ⇒ no MISSING_DISPOSITION; the only candidate blocker is the
    // definition's required `box.sentinelCheck`, which the serial does not carry.
    const result = service.validate(report, [
      makeSerial({ body: { emiResult: 'PASS' } }),
    ]);

    const missing = result.issues.find((i) => i.code === 'MISSING_FIELDS');
    expect(missing).toBeDefined();
    // "Sentinel Check" exists only in the definition ⇒ the definition arm drove this.
    expect(missing!.message).toContain('Sentinel Check');
    expect(result.isReady).toBe(false);
  });

  it('(b) enforces NO required-field set when definitionJson is null (soft-null)', () => {
    const report = { ...BASE_REPORT, definitionJson: null };

    const result = service.validate(report, [
      makeSerial({ body: { emiResult: 'PASS' } }),
    ]);

    const missing = result.issues.find((i) => i.code === 'MISSING_FIELDS');
    expect(missing).toBeUndefined();
  });

  it('(d) resolves disposition from the declared source; a missing source blocks only when required', () => {
    // A definition that declares a disposition source AND requires it for approval.
    const dispDef = {
      templateKey: 'DRILL_PIPE_REPORT',
      templateVersion: 1,
      sections: [{ key: 'body', title: 'Body' }],
      fields: [],
      disposition: {
        source: ['body.emiResult'],
        requiredForApproval: true,
      },
    };
    const report = { ...BASE_REPORT, definitionJson: dispDef };

    // Serial WITHOUT the declared source → MISSING_DISPOSITION (required).
    const missingResult = service.validate(report, [makeSerial({ body: {} })]);
    expect(
      missingResult.issues.find((i) => i.code === 'MISSING_DISPOSITION'),
    ).toBeDefined();
    expect(missingResult.isReady).toBe(false);

    // Serial WITH the declared source → resolved, counted, no blocker.
    const okResult = service.validate(report, [
      makeSerial({ body: { emiResult: 'PASS' } }),
    ]);
    expect(
      okResult.issues.find((i) => i.code === 'MISSING_DISPOSITION'),
    ).toBeUndefined();
    expect(okResult.dispositionCounts['PASS']).toBe(1);
    expect(okResult.isReady).toBe(true);
  });

  it('(e) a definition with no disposition block neither blocks nor counts a disposition', () => {
    // SENTINEL_DEFINITION declares no disposition source; even a serial carrying a legacy
    // body.emiResult is not counted, and its absence is never a blocker.
    const report = { ...BASE_REPORT, definitionJson: SENTINEL_DEFINITION };
    const result = service.validate(report, [
      makeSerial({ box: { sentinelCheck: 'x' }, body: { emiResult: 'PASS' } }),
    ]);
    expect(
      result.issues.find((i) => i.code === 'MISSING_DISPOSITION'),
    ).toBeUndefined();
    expect(result.dispositionCounts['PASS']).toBe(0);
  });

  it('(c) does not throw on malformed definitionJson and enforces no required-field set', () => {
    const garbageValues: unknown[] = [
      { nonsense: true }, // object without a fields[] array
      'not-a-definition', // primitive
      { fields: 'nope' }, // fields present but wrong type
      42,
    ];

    for (const garbage of garbageValues) {
      const report = { ...BASE_REPORT, definitionJson: garbage };
      let result!: ValidationResult;
      expect(() => {
        result = service.validate(report, [
          makeSerial({ body: { emiResult: 'PASS' } }),
        ]);
      }).not.toThrow();

      const missing = result.issues.find((i) => i.code === 'MISSING_FIELDS');
      expect(missing).toBeUndefined();
    }
  });
});

describe('ReportValidationService.scopeToReceiver', () => {
  const service = new ReportValidationService();
  const result = (issues: ValidationResult['issues']): ValidationResult => ({
    isReady: false,
    issues,
    serialCount: 0,
    dispositionCounts: {},
  });

  it('keeps only the missing-serials issue for a receiver', () => {
    const scoped = service.scopeToReceiver(
      result([
        {
          code: 'NO_SERIALS',
          level: 'BLOCKER',
          message: 'none',
          scope: 'REPORT',
        },
        {
          code: 'MISSING_FIELDS',
          level: 'BLOCKER',
          message: 'x',
          scope: 'SERIAL',
        },
        {
          code: 'MISSING_DISPOSITION',
          level: 'BLOCKER',
          message: 'y',
          scope: 'SERIAL',
        },
      ]),
    );
    expect(scoped.issues.map((i) => i.code)).toEqual(['NO_SERIALS']);
    expect(scoped.isReady).toBe(false);
  });

  it('is ready when only inspection-side issues remain', () => {
    const scoped = service.scopeToReceiver(
      result([
        {
          code: 'MISSING_FIELDS',
          level: 'BLOCKER',
          message: 'x',
          scope: 'SERIAL',
        },
      ]),
    );
    expect(scoped.issues).toEqual([]);
    expect(scoped.isReady).toBe(true);
  });
});
