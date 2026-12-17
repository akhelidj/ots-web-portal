/**
 * The decisions an export makes before any data is loaded: who gets which sheets, whether
 * the result is a draft, and what the files are called. Pure, so each rule has a test.
 */
import { ForbiddenException } from '@nestjs/common';
import {
  ChildReportStatus,
  ChildReportType,
  InspectionReportStatus,
} from '@prisma/client';
import {
  isChildFinished,
  isReportFinished,
} from '../common/machines/report.machine';

export interface ExportPlan {
  isCustomer: boolean;
  isParentApproved: boolean;
  isChildApproved: boolean;
  includeParent: boolean;
  includeChild: boolean;
  /** The current revision of a report that is not approved: marked DRAFT, no sign-off. */
  isDraft: boolean;
  /** A rework still in progress is a draft even when its parent is approved. */
  childIsDraft: boolean;
}

/**
 * A customer gets approved work only. Staff can download at any stage: what is not
 * approved yet is marked DRAFT and carries no sign-off it has not received.
 */
export function planExport(input: {
  isCustomer: boolean;
  parentStatus: InspectionReportStatus;
  child?: { status: ChildReportStatus };
  revisionNumber: number;
  currentRevision: number;
}): ExportPlan {
  const { isCustomer, child } = input;
  const isParentApproved = isReportFinished(input.parentStatus);
  const isChildApproved = !!child && isChildFinished(child.status);

  if (isCustomer && !isParentApproved && !isChildApproved) {
    throw new ForbiddenException(
      `Export is only allowed when either the Parent or Child report is ${InspectionReportStatus.APPROVED} or ${InspectionReportStatus.CLOSED}`,
    );
  }

  return {
    isCustomer,
    isParentApproved,
    isChildApproved,
    includeParent: !isCustomer || isParentApproved,
    includeChild: isCustomer ? isChildApproved : !!child,
    // An older revision is history, not a draft of the current report.
    isDraft:
      !isParentApproved && input.revisionNumber === input.currentRevision,
    childIsDraft: !!child && !isChildApproved,
  };
}

export interface ExportNames {
  poStr: string;
  reportNum: string;
  /** Revision 0 (never snapshotted) carries no suffix; reopened revisions keep `_<n>`. */
  revSuffix: string;
  childNum: string;
  parentBase: string;
  childBase: string;
}

export function exportNames(input: {
  poNumber: string | null;
  reportNumber: string | null;
  revisionNumber: number;
  isDraft: boolean;
  childIsDraft: boolean;
  child?: { reportNumber: string | null; type: ChildReportType | null };
}): ExportNames {
  const poStr =
    input.poNumber && input.poNumber.trim().length > 0
      ? input.poNumber.trim().replace(/\s+/g, '_').toUpperCase()
      : 'NOPO';
  const reportNum = input.reportNumber || 'UNKNOWN';
  const revSuffix = input.revisionNumber > 0 ? `_${input.revisionNumber}` : '';
  // The child's own number (parent + the rule's suffix). A rule with no suffix would give
  // the child the parent's bare number: fall back to `_<type>` so the files stay distinct.
  const childNum =
    input.child?.reportNumber && input.child.reportNumber !== reportNum
      ? input.child.reportNumber
      : `${reportNum}_${(input.child?.type ?? 'REWORK').toLowerCase()}`;

  return {
    poStr,
    reportNum,
    revSuffix,
    childNum,
    parentBase: `OTS_${poStr}_${reportNum}${revSuffix}${input.isDraft ? '_DRAFT' : ''}`,
    childBase: `OTS_${poStr}_${childNum}${revSuffix}${input.childIsDraft ? '_DRAFT' : ''}`,
  };
}
