import {
  TemplateApprovalStatus,
  TemplateStatus,
  UserRole,
} from '@prisma/client';
import {
  nextGateStatus,
  nextUseStatus,
  TEMPLATE_GATE,
  TEMPLATE_USE,
  templateBirthGate,
  TemplateGateEvent,
  TemplateUseEvent,
} from './template-version.machine';

const GATES = Object.keys(TEMPLATE_GATE) as TemplateApprovalStatus[];
const GATE_EVENTS: TemplateGateEvent[] = ['APPROVE', 'REJECT', 'REDEFINE'];
const USES = Object.keys(TEMPLATE_USE) as TemplateStatus[];
const USE_EVENTS: TemplateUseEvent[] = ['DEPRECATE', 'REACTIVATE'];

describe('template version machine', () => {
  describe.each(GATES)('gate, from %s', (from) => {
    it.each(GATE_EVENTS)('%s', (event) => {
      expect(nextGateStatus(from, event)).toBe(
        TEMPLATE_GATE[from][event] ?? null,
      );
    });
  });

  describe.each(USES)('use, from %s', (from) => {
    it.each(USE_EVENTS)('%s', (event) => {
      expect(nextUseStatus(from, event)).toBe(
        TEMPLATE_USE[from][event] ?? null,
      );
    });
  });

  it('lets only a pending version be approved or rejected', () => {
    expect(nextGateStatus('PENDING_APPROVAL', 'APPROVE')).toBe('APPROVED');
    expect(nextGateStatus('PENDING_APPROVAL', 'REJECT')).toBe('REJECTED');
    expect(nextGateStatus('APPROVED', 'REJECT')).toBeNull();
    expect(nextGateStatus('REJECTED', 'APPROVE')).toBeNull();
  });

  it('resubmits a rejected version when it is defined again', () => {
    expect(nextGateStatus('REJECTED', 'REDEFINE')).toBe('PENDING_APPROVAL');
    expect(nextGateStatus('APPROVED', 'REDEFINE')).toBeNull();
  });

  it('retires an active version and brings it back', () => {
    expect(nextUseStatus('ACTIVE', 'DEPRECATE')).toBe('DEPRECATED');
    expect(nextUseStatus('DEPRECATED', 'REACTIVATE')).toBe('ACTIVE');
    expect(nextUseStatus('DEPRECATED', 'DEPRECATE')).toBeNull();
  });

  it('approves an admin upload at birth and holds everyone else', () => {
    expect(templateBirthGate(UserRole.ADMIN)).toBe('APPROVED');
    for (const role of [UserRole.SUPERVISOR, UserRole.INSPECTOR]) {
      expect(templateBirthGate(role)).toBe('PENDING_APPROVAL');
    }
  });
});
