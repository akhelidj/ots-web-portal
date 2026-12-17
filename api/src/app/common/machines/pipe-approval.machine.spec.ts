import { SerialApprovalStatus } from '@prisma/client';
import {
  isPipeEditable,
  nextPipeStatus,
  PIPE_APPROVAL,
  PipeEvent,
  pipeStatesAllowing,
  pipeStatusAfter,
} from './pipe-approval.machine';

const STATES = Object.keys(PIPE_APPROVAL) as SerialApprovalStatus[];
const EVENTS: PipeEvent[] = ['SAVE', 'SUBMIT', 'APPROVE', 'RETURN', 'REOPEN'];

describe('pipe approval machine', () => {
  describe.each(STATES)('from %s', (from) => {
    it.each(EVENTS)('%s', (event) => {
      const expected = PIPE_APPROVAL[from][event] ?? null;
      expect(nextPipeStatus(from, event)).toBe(expected);
    });
  });

  it('goes from not inspected to approved in order, and back on reopen', () => {
    let state: SerialApprovalStatus = 'NOT_INSPECTED';
    for (const event of ['SAVE', 'SUBMIT', 'APPROVE', 'REOPEN'] as const) {
      state = nextPipeStatus(state, event) as SerialApprovalStatus;
    }
    expect(state).toBe('INSPECTED_DRAFT');
  });

  it('refuses to skip a step', () => {
    expect(nextPipeStatus('NOT_INSPECTED', 'SUBMIT')).toBeNull();
    expect(nextPipeStatus('INSPECTED_DRAFT', 'APPROVE')).toBeNull();
    expect(nextPipeStatus('SUBMITTED_FOR_APPROVAL', 'SAVE')).toBeNull();
    expect(nextPipeStatus('APPROVED', 'RETURN')).toBeNull();
  });

  it('locks a pipe once submitted or approved', () => {
    expect(STATES.filter((s) => !isPipeEditable(s))).toEqual([
      'SUBMITTED_FOR_APPROVAL',
      'APPROVED',
    ]);
  });

  it('gives each bulk event one target and its source states', () => {
    expect(pipeStatusAfter('SUBMIT')).toBe('SUBMITTED_FOR_APPROVAL');
    expect(pipeStatesAllowing('SUBMIT')).toEqual(['INSPECTED_DRAFT']);
    expect(pipeStatusAfter('APPROVE')).toBe('APPROVED');
    expect(pipeStatesAllowing('APPROVE')).toEqual(['SUBMITTED_FOR_APPROVAL']);
    expect(pipeStatusAfter('RETURN')).toBe('INSPECTED_DRAFT');
    expect(pipeStatusAfter('REOPEN')).toBe('INSPECTED_DRAFT');
  });
});
