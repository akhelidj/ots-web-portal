import {
  SerialDisposition,
  InspectionReportStatus,
  ChildReportStatus,
} from '@prisma/client';

/**
 * Shared shape of the `inspectionData` JSON column on `SerialNumber` and
 * `ChildReportSerialNumber`. This is the on-the-wire contract the Angular client
 * produces (see portal `form-schema.types.ts`) — the backend duplicates it
 * here rather than sharing a DTO package (repo convention: no shared DTOs).
 *
 * Every section is independently optional: the column is `Json?`, and every
 * consumer guards each section with `|| {}` / optional chaining. Scalars are
 * `string` (the client emits text inputs); test fixtures that write numeric
 * literals keep their existing casts.
 */
export interface InspectionData {
  /** Body measurements + the authoritative disposition source (`emiResult`). */
  body?: {
    wallRemaining?: string;
    odDecrease?: string;
    slipArea?: string;
    /**
     * The REAL disposition source. Both serial write paths lift this out and
     * persist it to the `SerialDisposition` column; the mapping renders it as
     * `{{emi}}`.
     */
    emiResult?: SerialDisposition;
    corrosionIn?: boolean;
    corrosionOut?: boolean;
    ipc?: boolean;
    bentJoints?: boolean;
  };

  /** Final joint-class flags. */
  final?: {
    isNew?: boolean;
    isPremium?: boolean;
    isC2?: boolean;
    isScrap?: boolean;
    // No client writes this.
    disposition?: string;
    // No client writes this.
    condition_notes?: string;
    // No client writes this.
    remarks?: string;
  };

  /** Box-connection measurements — all free-text. */
  box?: {
    minTongSpace?: string;
    minOD?: string;
    minBoxThreads?: string;
    minEccShoulder?: string;
    maxCounterBoreDiameter?: string;
    maxCounterBoreLength?: string;
    bevelDiameterMin?: string;
    bevelDiameterMax?: string;
    condition?: string;
    hardBanding?: string;
  };

  /** Pin-connection measurements — all free-text. */
  pin?: {
    minTongSpace?: string;
    minOD?: string;
    maxID?: string;
    minEccShoulder?: string;
    lengthPinConnMin?: string;
    lengthPinConnMax?: string;
    maxLengthPinBase?: string;
    bevelDiameterMin?: string;
    bevelDiameterMax?: string;
    condition?: string;
  };

  /** Free-text remarks — the authoritative location (client schema key `remarks`). */
  remarks?: string;

  // Legacy field: no client writes it.
  disposition?: string;
}

/** Transition-log row embedded verbatim in the parent snapshot. */
export interface SnapshotTransitionLog {
  id?: string;
  fromStatus?: InspectionReportStatus;
  toStatus?: InspectionReportStatus;
  previousActiveStatus?: InspectionReportStatus | null;
  timestamp?: Date | string;
  inspectionReportId?: string;
  userId?: string | null;
}

/**
 * Immutable revision snapshot of an `InspectionReport` (`snapshotJson`). The export builds the
 * same shape from live data. `inspectionData` is embedded as stored; user and customer names are
 * added at export time and not persisted.
 */
export interface Snapshot {
  header: {
    /**
     * the header is GENERIC. Header-scope field values live in a
     * definition-keyed `headerData` map assembled into the header (see
     * `assembleSnapshotHeader`), so the header carries whatever field keys a template
     * declares — drill-pipe's `grade`/`connection`/`equipmentUsed`/… or a
     * non-drill-pipe `certNumber` alike — all read generically via
     * `walkPath(snapshot.header, entry.field)`. The legacy per-named-column fields were
     * removed with their columns; only metadata is fixed, everything else is the index.
     */
    [key: string]: unknown;
    id: string;
    poNumber: string;
    reportNumber: string | null;
    status: InspectionReportStatus;
    customerId: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
    // Injected at read time by export.service (not persisted in snapshotJson)
    inspectedByName?: string;
    approvedByName?: string;
    customerName?: string;
    /** When the inspector's signature was frozen (for a report approved through batches, which never log PENDING_APPROVAL). */
    inspectorSignedAt?: string;
    /** Who signed each template signature field and when, keyed by slot. */
    fieldSignatures?: Record<string, { name: string; signedAt: string }>;
  };
  template: {
    key: string;
    version: number;
    hash: string;
    versionId: string | null;
  };
  serialNumbers: {
    id: string;
    serial: string;
    inspectionData?: InspectionData;
    disposition: string | null;
    updatedAt: Date | string;
  }[];
  childReports: {
    id: string;
    reportNumber: string | null;
    status: ChildReportStatus;
  }[];
  transitionLogs: SnapshotTransitionLog[];
  /**
   * Signature pointers frozen at submission, keyed by slot (e.g. `inspectorSignature`).
   * Persisted in `snapshotJson`, but only when at least one was frozen — absent on
   * legacy snapshots. A pointer is the immutable object's storage key + hash, never
   * the image. `signedAt` is a Date when built, an ISO string once read back from JSON.
   */
  signatures?: Record<
    string,
    {
      storageKey: string;
      hash: string;
      signedById: string;
      signedAt: Date | string;
    }
  >;
  // Injected at read time by export.service (not persisted in snapshotJson)
  users?: { id: string; name: string | null; email: string }[];
}

/** Immutable revision snapshot of a `ChildReport`: serial links and dispositions, no `inspectionData`. */
export interface ChildSnapshot {
  header: {
    id: string;
    reportNumber: string | null;
    status: ChildReportStatus;
    createdAt: Date | string;
    updatedAt: Date | string;
    parentReportId: string;
    parentReportNumber?: string | null;
  };
  serialNumbers: {
    linkId: string;
    serialId: string;
    serial: string;
    disposition: string | null;
  }[];
}
