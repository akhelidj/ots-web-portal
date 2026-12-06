# ADR-0019: Picture fields in templates

**Status:** Accepted.

## Context

A template may need a photo in the exported report, for example a thread close-up beside each joint or a cover photo. Attachments are joined files and never placed in the workbook.

## Decision

- New field type `image`, allowed in the header and on serials. In the Excel template the token sits in a cell (or merged range) sized for a picture. At export the picture fills that cell, in the xlsx and so in the PDF, which is converted from the xlsx.
- One replaceable picture per token. The field value is the picture id.
- Pictures are `FieldImage` rows (id, tenant, filename, content type, report) with bytes in `AttachmentStorage`. PNG and JPEG only, checked by magic bytes, max 5 MB. Locked once the report is `APPROVED` or `CLOSED`. Create and delete are audited. Upload is online only; the id then saves like any text value, so offline sync is untouched.
- The builder marks the export entry `image: true`. The engine writes the same marker mechanism as signatures (`imageSlot(id)`), and `embedSignatures` places the picture after row expansion, so the final cell address is known.
- The export loads pictures from live data (header and serial values), limited to the report and tenant. Revision snapshots store the ids only; they do not freeze the bytes.
- Download is `GET /api/files/images/:id`, with the same tenant and customer access rule as other files.

## Consequences

- A picture removed from a field after approval is not possible; before approval it is unlinked, and one uploaded in the same edit is also deleted.
- A previously saved picture that is replaced stays in storage until the report is deleted.
- Deleting a report or template removes its pictures.
