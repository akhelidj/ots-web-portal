import { engineGate } from './approval-gate';

describe('approval gate and the serial number token', () => {
  it('never asks for the serial role field in the inspection data', () => {
    const definition = {
      fields: [
        {
          key: 'sn',
          scope: 'item' as const,
          required: true,
          role: 'serialNumber',
        },
        { key: 'od', scope: 'item' as const, required: true },
      ],
    };
    const out = engineGate(definition, [
      { serial: 'A1', inspectionData: { od: 5 } },
    ] as never);
    expect(out.status).toBe('ok');
  });
});
