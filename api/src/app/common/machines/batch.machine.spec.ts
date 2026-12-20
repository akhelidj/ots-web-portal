import { InspectionApprovalBatchStatus } from '@prisma/client';
import {
  APPROVAL_BATCH,
  BatchEvent,
  isBatchOpen,
  nextBatchStatus,
} from './batch.machine';

const STATES = Object.keys(APPROVAL_BATCH) as InspectionApprovalBatchStatus[];
const EVENTS: BatchEvent[] = ['FINISH_APPROVING', 'FINISH_RETURNING'];

describe('approval batch machine', () => {
  describe.each(STATES)('from %s', (from) => {
    it.each(EVENTS)('%s', (event) => {
      expect(nextBatchStatus(from, event)).toBe(
        APPROVAL_BATCH[from][event] ?? null,
      );
    });
  });

  it('is finished by the last decision', () => {
    expect(nextBatchStatus('SUBMITTED', 'FINISH_APPROVING')).toBe('APPROVED');
    expect(nextBatchStatus('SUBMITTED', 'FINISH_RETURNING')).toBe('RETURNED');
  });

  it('cannot be decided again once finished', () => {
    for (const from of ['APPROVED', 'RETURNED'] as const) {
      for (const event of EVENTS) {
        expect(nextBatchStatus(from, event)).toBeNull();
      }
    }
  });

  it('is open only while submitted', () => {
    expect(STATES.filter(isBatchOpen)).toEqual(['SUBMITTED']);
  });
});
