export type FieldInputType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'date'
  // generic array type: a repeated `{ name, number? }` group
  // rendered with a structured array editor and consumed by the export transforms
  // as an array. Any array field uses it (no field-name special-casing).
  | 'object-list'
  // A picture the user adds; the value is the picture's id and the export places it.
  | 'image';

/**
 * A field's SYSTEM role (mirrors the API's FieldRole). The eight HEADER roles are
 * system-owned: their value is DERIVED (inspector/supervisor from the transition log,
 * inspectionDate automatically; customer/reportNumber/poNumber set at report creation;
 * inspectorSignature from the inspector's account signature at export),
 * never user-entered — the header-edit surface renders no input, and both header surfaces
 * show a read-only "System" row instead. The item role `serialNumber` marks the serial's
 * own token (the region marker); it is not a form field and is filtered out of the serial
 * form entirely.
 */
export type FieldRole =
  | 'inspector'
  | 'supervisor'
  | 'inspectionDate'
  | 'customer'
  | 'reportNumber'
  | 'poNumber'
  | 'inspectorSignature'
  | 'supervisorSignature'
  | 'inspectorSignatureDate'
  | 'supervisorSignatureDate'
  | 'serialNumber';

export interface FieldSchema {
  key: string; // e.g. "box.minTongSpace" or "final.disposition"
  label: string;
  inputType: FieldInputType;
  required: boolean;
  options?: string[]; // strictly for select
  /** System role (header only) — present → render read-only, never as an input. */
  role?: FieldRole;
  /**
   * Only for `object-list`: the inventory equipment (by name) this field stands for. Present →
   * the report offers a dropdown of that equipment's numbers plus N/A instead of a free list.
   */
  tool?: string;
}

export interface SectionSchema {
  key: string; // e.g. "box"
  title: string;
  fields: FieldSchema[];
}

export interface FormSchema {
  templateKey: string;
  templateVersion: number;
  sections: SectionSchema[];
}
