import {
  DEPENDENCY_MARKER,
  afterDispatch,
  afterFailure,
  heldBehindConflict,
} from './outbox.machine';

describe('outbox machine', () => {
  it('syncs when the server took the change', () => {
    expect(afterDispatch(true)).toEqual({
      status: 'SYNCED',
      lastError: null,
      holdsRecord: false,
    });
  });

  it('stays pending when the dispatcher did nothing', () => {
    expect(afterDispatch(false)).toMatchObject({
      status: 'PENDING',
      holdsRecord: false,
    });
  });

  it('is a conflict on 409 and holds the record', () => {
    expect(afterFailure({ status: 409, message: 'stale' })).toEqual({
      status: 'CONFLICT',
      lastError: 'stale',
      holdsRecord: true,
    });
    expect(afterFailure({ name: 'ConflictError' }).status).toBe('CONFLICT');
  });

  it.each([400, 403, 404, 422, 499])('fails on %s', (status) => {
    expect(afterFailure({ status, message: 'no' })).toEqual({
      status: 'FAILED',
      lastError: 'no',
      holdsRecord: true,
    });
  });

  it.each([500, 503, undefined])('retries on %s', (status) => {
    expect(afterFailure({ status }).status).toBe('PENDING');
  });

  it('says why when the error has no message', () => {
    expect(afterFailure({ status: 500 }).lastError).toBe(
      'Unknown error during dispatch.',
    );
  });

  it('holds a change behind a conflict with the dependency reason', () => {
    expect(heldBehindConflict()).toEqual({
      status: 'CONFLICT',
      lastError: DEPENDENCY_MARKER,
      holdsRecord: false,
    });
  });
});
