import { DefineTemplateDto } from '../src/app/template/definition-authoring.types';

/**
 * A valid ops description over tokens that really exist in the fixture. Fully roled: all six
 * header roles (customer/reportNumber/poNumber/inspector/supervisor/inspectionDate) and the
 * item `serialNumber` are mapped, so the definition clears the mandatory-role gate (check 4c).
 * A spare `computed` entry (on `{{weight}}`) is kept only so the "unknown computed" rejection
 * has something to corrupt.
 */
export function baseDto(): DefineTemplateDto {
  return {
    displayName: 'Fixture Report',
    region: { id: 'serials', marker: '{{sn}}' },
    disposition: { field: 'emi', requiredForApproval: true },
    fields: [
      {
        token: '{{customer}}',
        label: 'Customer',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'customer',
      },
      {
        token: '{{reportNumber}}',
        label: 'Report Number',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'reportNumber',
      },
      {
        token: '{{poNumber}}',
        label: 'PO Number',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'poNumber',
      },
      {
        token: '{{inspectedBy}}',
        label: 'Inspector',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'inspector',
      },
      {
        token: '{{approvedBy}}',
        label: 'Supervisor',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'supervisor',
      },
      {
        token: '{{reportDate}}',
        label: 'Report Date',
        type: 'date',
        required: false,
        scope: 'header',
        role: 'inspectionDate',
      },
      {
        token: '{{inspectorSignature}}',
        label: 'Inspector Signature',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'inspectorSignature',
      },
      {
        token: '{{supervisorSignature}}',
        label: 'Supervisor Signature',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'supervisorSignature',
      },
      {
        token: '{{inspSigDate}}',
        label: 'Inspector Signature Date',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'inspectorSignatureDate',
      },
      {
        token: '{{supSigDate}}',
        label: 'Supervisor Signature Date',
        type: 'text',
        required: false,
        scope: 'header',
        role: 'supervisorSignatureDate',
      },
      {
        token: '{{sn}}',
        label: 'Serial Number',
        type: 'text',
        required: false,
        scope: 'item',
        role: 'serialNumber',
      },
      {
        token: '{{b_od}}',
        label: 'Box Min OD',
        type: 'text',
        required: true,
        scope: 'item',
        section: 'Box',
      },
      {
        token: '{{emi}}',
        label: 'EMI Result',
        type: 'select',
        required: true,
        scope: 'item',
        section: 'Body',
        options: ['PASS', 'REWORK', 'SCRAP', 'HOLD'],
      },
    ],
    computed: [{ token: '{{weight}}', computed: 'customerName' }],
  };
}
