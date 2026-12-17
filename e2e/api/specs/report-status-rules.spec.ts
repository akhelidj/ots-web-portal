/** A report changes status only through the workflow, and only when its pipes allow it. */
import { send } from '../support/api';
import { createWorld, type World } from '../support/world';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});

describe('a plain edit never changes the status', () => {
  it('refuses a status on a report', async () => {
    const id = await world.newReport();
    const { version } = await world.report(id);
    const reply = await send(
      world.as.receiver,
      'PATCH',
      `/inspection-reports/${id}`,
      { version, status: 'APPROVED' },
    );
    expect(reply.status).toBe(400);
    expect((await world.report(id)).status).toBe('DRAFT');
  });

  it('still saves the other fields', async () => {
    const id = await world.newReport();
    const { version } = await world.report(id);
    const reply = await send(
      world.as.receiver,
      'PATCH',
      `/inspection-reports/${id}`,
      { version, poNumber: 'PO-EDITED' },
    );
    expect(reply.status).toBe(200);
  });
});

describe('approval needs every pipe approved', () => {
  it('refuses while a pipe is not approved', async () => {
    const id = await world.reportAt('PENDING_APPROVAL');
    const reply = await world.tryMove(id, 'APPROVED');
    expect(reply.status).toBe(400);
    expect((await world.report(id)).status).toBe('PENDING_APPROVAL');
  });

  it('refuses a draft closed and then approved', async () => {
    const id = await world.newReport([]);
    await world.move(id, 'CLOSED');
    expect((await world.tryMove(id, 'APPROVED')).status).toBe(400);
    expect((await world.report(id)).status).toBe('CLOSED');
  });

  it('refuses a report closed before its pipes were approved', async () => {
    const id = await world.reportAt('IN_INSPECTION');
    await world.move(id, 'CLOSED');
    expect((await world.tryMove(id, 'APPROVED')).status).toBe(400);
  });

  it('allows a closed report whose pipes were approved to be approved again', async () => {
    const id = await world.reportAt('CLOSED');
    expect((await world.tryMove(id, 'APPROVED')).status).toBe(201);
    expect((await world.report(id)).status).toBe('APPROVED');
  });
});

describe('batches follow the report status', () => {
  async function submittedBatch() {
    const id = await world.reportAt('IN_INSPECTION', ['A', 'B']);
    await world.inspect(id);
    const ids: string[] = (await world.pipes(id)).map(
      (p: { id: string }) => p.id,
    );
    const submitted = await world.submit(id, ids);
    return { id, submitted };
  }
  const decide = async (
    id: string,
    batchId: string,
    decision: 'approve' | 'return',
  ) => {
    const base = `/inspection-reports/${id}/approval-batches/${batchId}`;
    const batch = (await send(world.as.admin, 'GET', base)).body;
    return send(world.as.admin, 'POST', `${base}/${decision}`, {
      batchVersion: batch.version,
      reportVersion: (await world.report(id)).version,
      ...(decision === 'return' ? { reason: 'check again' } : {}),
    });
  };

  it.each(['approve', 'return'] as const)(
    'refuses to %s a batch while the report is on hold',
    async (decision) => {
      const { id, submitted } = await submittedBatch();
      await world.move(id, 'ON_HOLD');
      expect((await decide(id, submitted.batch.id, decision)).status).toBe(400);
      expect((await world.report(id)).status).toBe('ON_HOLD');
    },
  );

  it('approves a batch while the report is in inspection', async () => {
    const { id, submitted } = await submittedBatch();
    expect((await decide(id, submitted.batch.id, 'approve')).status).toBe(201);
    expect((await world.report(id)).status).toBe('APPROVED');
  });
});
