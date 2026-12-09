import { Snapshot } from '../../common/inspection-data.types';

/**
 * Bespoke "computed" export values — derivations that are inherently engine code
 * (date formatting, transition-log traversal), not part of a template
 * definition's generalizable token vocabulary (Phase A established `computed` as
 * an engine-side allow-list).
 *
 * These are SHARED by both the legacy drill-pipe token computation
 * (`legacyGlobalTokens`) and the definition-driven engine
 * (`export-engine.ts` COMPUTED registry), so the two paths cannot diverge on the
 * derivation itself — only on the WIRING (which token maps to which computed
 * name), which the equivalence + mutation-guard specs pin. Moved VERBATIM from
 * the pre-B2 `mapDrillPipeReportV1`.
 */

/** `{{reportDate}}` — updatedAt (else createdAt) via toLocaleDateString, else 'N/A'. */
export function deriveReportDate(h: Snapshot['header']): string {
  return h.updatedAt
    ? new Date(h.updatedAt).toLocaleDateString()
    : h.createdAt
      ? new Date(h.createdAt).toLocaleDateString()
      : 'N/A';
}

/**
 * The transition that names who signed the report off, for the CURRENT round: the latest
 * APPROVED after the most recent reopen (APPROVED/CLOSED back into IN_INSPECTION), else the
 * latest CLOSED of that round (a report closed without approval is signed off by whoever
 * closed it). Preferring APPROVED keeps the printed name equal to the person whose
 * signature was frozen: a report approved by one supervisor and then closed by another
 * still names the approver, not the closer.
 */
export function pickApprovalLog<
  L extends {
    fromStatus?: string | null;
    toStatus?: string | null;
    timestamp?: Date | string | null;
  },
>(logs: readonly L[]): L | undefined {
  const asc = [...logs].sort(
    (a, b) =>
      new Date(a.timestamp ?? 0).getTime() -
      new Date(b.timestamp ?? 0).getTime(),
  );
  let roundStart = -1;
  asc.forEach((l, i) => {
    if (
      l.toStatus === 'IN_INSPECTION' &&
      (l.fromStatus === 'APPROVED' || l.fromStatus === 'CLOSED')
    ) {
      roundStart = i;
    }
  });
  const round = asc.slice(roundStart + 1).reverse();
  return (
    round.find((l) => l.toStatus === 'APPROVED') ??
    round.find((l) => l.toStatus === 'CLOSED')
  );
}

/**
 * `{{inspectedBy}}` / `{{approvedBy}}` — seeded from the injected header names,
 * then (approved-by) overridden from the transition log: latest APPROVED/CLOSED
 * actor, resolved against snapshot.users. Inspected-by is taken from the injected
 * header name when the export service resolved one (last actor during IN_INSPECTION);
 * only when none was resolved does it fall back to the earliest
 * IN_INSPECTION/PENDING_APPROVAL actor from the transition log.
 */
export function deriveActors(snapshot: Snapshot): {
  inspectedBy: string;
  approvedBy: string;
} {
  const h = snapshot.header;
  let inspectedByName = h.inspectedByName || 'N/A';
  let approvedByName = h.approvedByName || 'N/A';
  const transitionLogs = snapshot.transitionLogs || [];
  if (Array.isArray(transitionLogs) && transitionLogs.length > 0) {
    const asc = [...transitionLogs].sort(
      (a, b) =>
        new Date(a.timestamp ?? 0).getTime() -
        new Date(b.timestamp ?? 0).getTime(),
    );
    const inspectLog = asc.find(
      (l) =>
        l.toStatus === 'IN_INSPECTION' || l.toStatus === 'PENDING_APPROVAL',
    );
    const inspectorResolved =
      !!h.inspectedByName && h.inspectedByName !== 'N/A';
    if (!inspectorResolved && inspectLog?.userId) {
      const u = (snapshot.users || []).find((u) => u.id === inspectLog.userId);
      if (u) inspectedByName = u.name || u.email;
    }
    const approveLog = pickApprovalLog(asc);
    if (approveLog?.userId) {
      const u = (snapshot.users || []).find((u) => u.id === approveLog.userId);
      if (u) approvedByName = u.name || u.email;
    }
  }
  return { inspectedBy: inspectedByName, approvedBy: approvedByName };
}

/**
 * `{{inspectorSignatureDate}}` / `{{supervisorSignatureDate}}` � the system-calculated dates
 * that sit beside the two signatures. Never user-entered: the inspector's date is the latest
 * transition INTO `PENDING_APPROVAL` (the moment their signature is frozen), the supervisor's
 * the latest transition into `APPROVED`/`CLOSED` (the moment the approver's signature is
 * frozen). `'N/A'` while that step has not happened. Formatted like `deriveReportDate`.
 */
export function deriveSignatureDates(snapshot: Snapshot): {
  inspector: string;
  supervisor: string;
} {
  const logs = Array.isArray(snapshot.transitionLogs)
    ? snapshot.transitionLogs
    : [];
  const latest = (statuses: string[]): string => {
    let best = -Infinity;
    for (const l of logs) {
      if (!statuses.includes(String(l.toStatus)) || !l.timestamp) continue;
      const t = new Date(l.timestamp).getTime();
      if (!Number.isNaN(t) && t > best) best = t;
    }
    return Number.isFinite(best) ? new Date(best).toLocaleDateString() : 'N/A';
  };
  let inspector = latest(['PENDING_APPROVAL']);
  // Approved through batches: no PENDING_APPROVAL transition, so use the moment the
  // inspector's signature was frozen.
  const signedAt = snapshot.header?.inspectorSignedAt;
  if (inspector === 'N/A' && signedAt) {
    const t = new Date(signedAt);
    if (!Number.isNaN(t.getTime())) inspector = t.toLocaleDateString();
  }
  const approval = pickApprovalLog(logs);
  const approvedAt = approval?.timestamp ? new Date(approval.timestamp) : null;
  return {
    inspector,
    supervisor:
      approvedAt && !Number.isNaN(approvedAt.getTime())
        ? approvedAt.toLocaleDateString()
        : 'N/A',
  };
}
