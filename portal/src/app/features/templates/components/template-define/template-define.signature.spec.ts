/**
 * The Define-Template wizard — the header-only `signature` field type. A signature field is
 * always the CUSTOMER's per-report signature, which is optional and comes with a tag for the
 * signer's name and one for the sign date; the inspector's and supervisor's are the system
 * roles. It is never a serial field and never a form input.
 */
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TemplateDefineComponent } from './template-define.component';
import {
  AdminTemplatesService,
  ExtractedToken,
  StoredDefinition,
} from '@portal/features/templates/services/admin-templates.service';

const TOKENS: ExtractedToken[] = [
  { token: '{{sn}}', cell: 'A2', row: 2 },
  { token: '{{custSig}}', cell: 'B1', row: 1 },
  { token: '{{b_od}}', cell: 'D2', row: 2 },
  { token: '{{custName}}', cell: 'B3', row: 3 },
  { token: '{{custDate}}', cell: 'B4', row: 4 },
];

describe('TemplateDefineComponent — signature field', () => {
  function make(definitionJson: StoredDefinition | null = null) {
    TestBed.configureTestingModule({
      imports: [TemplateDefineComponent],
      providers: [
        {
          provide: AdminTemplatesService,
          useValue: {
            getTokens: jest.fn().mockResolvedValue(TOKENS),
            getDefinition: jest.fn().mockResolvedValue({ definitionJson }),
            defineTemplate: jest.fn(),
          },
        },
        { provide: Router, useValue: { navigate: jest.fn() } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 't1' } } },
        },
      ],
    });
    return TestBed.createComponent(TemplateDefineComponent).componentInstance;
  }

  afterEach(() => TestBed.resetTestingModule());

  const row = (c: TemplateDefineComponent, token: string) =>
    c.rows().find((r) => r.token === token)!;

  async function withSignatureRow() {
    const c = make();
    c.templateId = 't1';
    await c.load();
    const r = row(c, '{{custSig}}');
    Object.assign(r, {
      header: true,
      serial: false,
      label: 'Customer approval',
    });
    return { c, r };
  }

  it('offers signature only as a header type, not for serial fields', () => {
    const c = make();
    expect(c.headerFieldTypes).toContain('signature');
    expect(c.fieldTypes).not.toContain('signature');
  });

  it('offers object-list (the tool list) only as a header type', () => {
    const c = make();
    expect(c.headerFieldTypes).toContain('object-list');
    expect(c.fieldTypes).not.toContain('object-list');
  });

  async function withTaggedSignature() {
    const { c, r } = await withSignatureRow();
    r.type = 'signature';
    c.onTypeChange(r);
    c.onSignatureTagChange(r, 'signerNameToken', '{{custName}}');
    c.onSignatureTagChange(r, 'signDateToken', '{{custDate}}');
    return { c, r };
  }

  it('choosing signature fixes the customer signer and leaves it optional', async () => {
    const { c, r } = await withSignatureRow();
    r.type = 'signature';
    c.onTypeChange(r);
    expect(c.isSignature(r)).toBe(true);
    expect(r.signer).toBe('CUSTOMER');
    expect(r.required).toBe(false);
  });

  it('blocks the header step until the name and date tags are chosen', async () => {
    const { c, r } = await withSignatureRow();
    r.type = 'signature';
    c.onTypeChange(r);
    expect(c.headerStepValid()).toBe(false);
    c.onSignatureTagChange(r, 'signerNameToken', '{{custName}}');
    expect(c.headerStepValid()).toBe(false);
    c.onSignatureTagChange(r, 'signDateToken', '{{custDate}}');
    expect(c.headerStepValid()).toBe(true);
  });

  it('takes the chosen tags out of the report and serial fields', async () => {
    const { c, r } = await withTaggedSignature();
    const listed = [...c.headerRows(), ...c.serialRows()].map((x) => x.token);
    expect(listed).not.toContain('{{custName}}');
    expect(listed).not.toContain('{{custDate}}');
    expect(c.signatureTagLabel(row(c, '{{custName}}'))).toBe(
      "Customer's name for Customer approval",
    );
    expect(
      c.signatureTagOptions(r, 'signDateToken').map((o) => o.token),
    ).not.toContain('{{custName}}');
  });

  it('gives a replaced tag back to the serial fields', async () => {
    const { c, r } = await withTaggedSignature();
    c.onSignatureTagChange(r, 'signDateToken', '{{b_od}}');
    expect(c.serialRows().map((x) => x.token)).toContain('{{custDate}}');
    expect(c.serialRows().map((x) => x.token)).not.toContain('{{b_od}}');
  });

  it('emits the signer and both tags on the signature field of the DTO', async () => {
    const { c } = await withTaggedSignature();
    const dto = c.buildDto();
    expect(dto.fields.find((f) => f.token === '{{custSig}}')).toEqual({
      token: '{{custSig}}',
      label: 'Customer approval',
      type: 'signature',
      required: false,
      scope: 'header',
      signer: 'CUSTOMER',
      signerNameToken: '{{custName}}',
      signDateToken: '{{custDate}}',
    });
    expect(dto.fields.map((f) => f.token)).not.toContain('{{custName}}');
  });

  it('releases the tags when the type changes away from signature', async () => {
    const { c, r } = await withTaggedSignature();
    r.type = 'text';
    c.onTypeChange(r);
    expect(r.signerNameToken).toBe('');
    expect(c.serialRows().map((x) => x.token)).toContain('{{custName}}');
  });

  it('drops the signer when the type changes away from signature', async () => {
    const { c, r } = await withSignatureRow();
    Object.assign(r, { type: 'signature', signer: 'CUSTOMER' });
    r.type = 'text';
    c.onTypeChange(r);
    expect(r.signer).toBe('');
  });

  it('is header-only: demoting it to the serial step resets it to plain text', async () => {
    const { c, r } = await withSignatureRow();
    Object.assign(r, { type: 'signature', signer: 'CUSTOMER' });
    c.onHeaderToggle(r, false);
    expect(r.type).toBe('text');
    expect(r.signer).toBe('');
    expect(r.serial).toBe(true);
  });

  it('a system role wins over the signature type and clears the signer', async () => {
    const { c, r } = await withSignatureRow();
    Object.assign(r, {
      type: 'signature',
      signer: 'CUSTOMER',
      role: 'inspectorSignature',
    });
    c.onRoleChange(r);
    expect(r.type).toBe('text');
    expect(r.signer).toBe('');
  });

  describe('list of tools: bound equipment', () => {
    async function withToolRow() {
      const c = make();
      c.templateId = 't1';
      await c.load();
      const r = row(c, '{{custSig}}');
      Object.assign(r, { header: true, serial: false, label: 'Gauge' });
      r.type = 'object-list';
      c.onTypeChange(r);
      return { c, r };
    }

    it('blocks the header step until an equipment is chosen', async () => {
      const { c, r } = await withToolRow();
      expect(c.needsTool(r)).toBe(true);
      expect(c.headerStepValid()).toBe(false);
      r.tool = 'OD gauge';
      expect(c.headerStepValid()).toBe(true);
    });

    it('emits the equipment name on the header field of the DTO', async () => {
      const { c, r } = await withToolRow();
      r.tool = ' OD gauge ';
      const field = c.buildDto().fields.find((f) => f.token === '{{custSig}}');
      expect(field).toEqual({
        token: '{{custSig}}',
        label: 'Gauge',
        type: 'object-list',
        required: false,
        scope: 'header',
        tool: 'OD gauge',
      });
    });

    it('drops the equipment when the type changes away from a list of tools', async () => {
      const { c, r } = await withToolRow();
      r.tool = 'OD gauge';
      r.type = 'text';
      c.onTypeChange(r);
      expect(r.tool).toBe('');
      expect(c.headerStepValid()).toBe(true);
    });

    it('hydrates the saved equipment back', async () => {
      const c = make({
        displayName: 'Tools',
        fields: [
          {
            key: 'sn',
            label: 'Serial Number',
            type: 'text',
            scope: 'item',
            role: 'serialNumber',
          },
          {
            key: 'custSig',
            label: 'Gauge',
            type: 'object-list',
            scope: 'header',
            tool: 'OD gauge',
          },
        ],
      } as unknown as StoredDefinition);
      c.templateId = 't1';
      await c.load();
      expect(row(c, '{{custSig}}').tool).toBe('OD gauge');
    });
  });

  it('hydrates the saved signer back into the read-only recap', async () => {
    const c = make({
      displayName: 'Signed Report',
      fields: [
        {
          key: 'sn',
          label: 'Serial Number',
          type: 'text',
          scope: 'item',
          role: 'serialNumber',
        },
        {
          key: 'custSig',
          label: 'Customer approval',
          type: 'signature',
          scope: 'header',
          required: false,
          signer: 'CUSTOMER',
          signerNameToken: '{{custName}}',
          signDateToken: '{{custDate}}',
        },
      ],
    } as unknown as StoredDefinition);
    c.templateId = 't1';
    await c.load();
    const r = c.rows().find((x) => x.token === '{{custSig}}')!;
    expect(r.type).toBe('signature');
    expect(r.signer).toBe('CUSTOMER');
    expect(r.signerNameToken).toBe('{{custName}}');
    expect(r.signDateToken).toBe('{{custDate}}');
  });
});
