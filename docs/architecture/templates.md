# Templates and export

## A template version

An `.xlsx` workbook with `{{tokens}}` (stored by `fileKey`) plus `definitionJson`. Nothing about
a particular template is hardcoded in the API. `TemplateVersion` and `mappingJson` are legacy:
do not build on them.

Usable for a new report: `status == ACTIVE` **and** `definitionJson != null` **and**
`approvalStatus == APPROVED` ([ADR-0011](../adr/0011-template-upload-supervisor-admin-validation.md)).

## Definition

```
{ formatVersion, templateKey, templateVersion, displayName,
  sections, transforms, regions, disposition?, fields, statistics?, export, rules }
```

- `fields`: `scope` is `header` (report) or `item` (serial). Types: `text`, `number`, `boolean`,
  `select`, `date`, `image`, `object-list`, `statistic`, `signature` (the last three are
  header only).
- `role`: values the system fills (customer, report number, PO, inspector, supervisor,
  inspection date, both signatures and their dates), and `serialNumber` for the serial.
- `regions`: none (one fixed page) or one repeating row, split by `chunkSize` or, with
  `singleSerial`, one file per serial.

It is authored in the portal wizard. The API builds the definition from the wizard's
description, checks it (`definition-validator.ts`, including a dry run through the export and
approval code) and keeps the previous one in `TemplateDefinitionRevision`. The portal derives
the inspection form from it (`core/schemas/definition-to-form-schema.ts`); a report without a
definition shows an empty form.

## Export

`api/src/app/export/`. Allowed when the report or its rework child is `APPROVED` or `CLOSED`.

- **Data:** the default export uses the current data. A snapshot is used only with `?revision=`.
- **Steps:** build token values, repeat the serial row, split into files, place signatures and
  pictures, zip when there are several files or attachments.
- **Order:** other serials first, `REWORK` last, then by serial number.
- **Names:** `OTS_<PO>_<reportNumber>_<revision>`, with `_rework`, `_partKofN` or `_<SERIAL>`.
- **Signatures:** a missing required customer signature refuses the current revision
  (`409 SIGNATURE_PENDING`).
- **Determinism:** tests compare structure and content, not bytes. Files embed timestamps, so
  two exports of the same report are not identical.
- **Workbook rule:** all serial tokens must be on one row, otherwise the export is a `400`.

## Pictures

An `image` field stores a PNG or JPEG (5 MB maximum) as a `FieldImage`; export fits it into the
token's cell. Snapshots keep the picture id, not the bytes.
