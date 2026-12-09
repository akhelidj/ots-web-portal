/**
 * `deriveSignatureDates` — the two system-calculated dates beside the signatures. They come
 * from the transition log only (never from user-entered data), so an inspector cannot set
 * the supervisor's approval date.
 */
import { Snapshot } from '../../common/inspection-data.types';
import { deriveSignatureDates } from './computed-token-helpers';

const snap = (
  logs:
    { fromStatus?: string; toStatus: string; timestamp?: string }[] | undefined,
): Snapshot => ({ transitionLogs: logs }) as unknown as Snapshot;

const day = (iso: string) => new Date(iso).toLocaleDateString();

describe('deriveSignatureDates', () => {
  it('is N/A for both before any submission or approval', () => {
    expect(
      deriveSignatureDates(
        snap([
          { toStatus: 'IN_INSPECTION', timestamp: '2026-03-01T10:00:00Z' },
        ]),
      ),
    ).toEqual({ inspector: 'N/A', supervisor: 'N/A' });
    expect(deriveSignatureDates(snap(undefined))).toEqual({
      inspector: 'N/A',
      supervisor: 'N/A',
    });
  });

  it('inspector date = submission to PENDING_APPROVAL; supervisor stays N/A until approval', () => {
    expect(
      deriveSignatureDates(
        snap([
          { toStatus: 'IN_INSPECTION', timestamp: '2026-03-01T10:00:00Z' },
          { toStatus: 'PENDING_APPROVAL', timestamp: '2026-03-02T10:00:00Z' },
        ]),
      ),
    ).toEqual({ inspector: day('2026-03-02T10:00:00Z'), supervisor: 'N/A' });
  });

  it('supervisor date = the approval of the current round (else the close); a re-submission after reopen moves the inspector date', () => {
    const out = deriveSignatureDates(
      snap([
        { toStatus: 'PENDING_APPROVAL', timestamp: '2026-03-02T10:00:00Z' },
        { toStatus: 'APPROVED', timestamp: '2026-03-03T10:00:00Z' },
        {
          fromStatus: 'APPROVED',
          toStatus: 'IN_INSPECTION',
          timestamp: '2026-03-04T10:00:00Z',
        },
        { toStatus: 'PENDING_APPROVAL', timestamp: '2026-03-05T10:00:00Z' },
        { toStatus: 'CLOSED', timestamp: '2026-03-06T10:00:00Z' },
      ]),
    );
    expect(out).toEqual({
      inspector: day('2026-03-05T10:00:00Z'),
      supervisor: day('2026-03-06T10:00:00Z'),
    });
  });

  it('an approval later closed by someone else keeps the approval date', () => {
    const out = deriveSignatureDates(
      snap([
        { toStatus: 'PENDING_APPROVAL', timestamp: '2026-03-02T10:00:00Z' },
        { toStatus: 'APPROVED', timestamp: '2026-03-03T10:00:00Z' },
        { toStatus: 'CLOSED', timestamp: '2026-03-06T10:00:00Z' },
      ]),
    );
    expect(out.supervisor).toBe(day('2026-03-03T10:00:00Z'));
  });

  it('ignores entries without a usable timestamp', () => {
    expect(
      deriveSignatureDates(
        snap([
          { toStatus: 'APPROVED' },
          { toStatus: 'APPROVED', timestamp: 'garbage' },
        ]),
      ),
    ).toEqual({ inspector: 'N/A', supervisor: 'N/A' });
  });
  it('falls back to when the inspector signature was frozen (approved through batches)', () => {
    const batchApproved = {
      transitionLogs: [
        { toStatus: 'IN_INSPECTION', timestamp: '2026-03-01T10:00:00Z' },
        { toStatus: 'APPROVED', timestamp: '2026-03-04T10:00:00Z' },
      ],
      header: { inspectorSignedAt: '2026-03-02T10:00:00Z' },
    } as unknown as Snapshot;
    expect(deriveSignatureDates(batchApproved)).toEqual({
      inspector: day('2026-03-02T10:00:00Z'),
      supervisor: day('2026-03-04T10:00:00Z'),
    });
  });
});
