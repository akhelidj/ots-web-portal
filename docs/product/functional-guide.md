# Trackline: functional guide

What the application does as of 16 December 2026. Names in quotes are the ones shown on screen.

## 1. What Trackline is for

It tracks a tubular inspection report from reception to the signed document delivered to the customer. It works in a browser, can be installed on a computer, tablet or phone, and keeps working without a connection for daily inspection work.

## 2. Roles

| Action                                           | Admin | Supervisor | Receiver | Inspector |      Customer       |
| ------------------------------------------------ | :---: | :--------: | :------: | :-------: | :-----------------: |
| See reports                                      |   ✓   |     ✓      |    ✓     |     ✓     | Their company only  |
| Create a report                                  |   ✓   |     ✓      |    ✓     |           |                     |
| Add pipes                                        |   ✓   |     ✓      |    ✓     |           |                     |
| Remove pipes (before inspection)                 |   ✓   |     ✓      |    ✓     |           |                     |
| Receive and prepare (up to Ready for Inspection) |   ✓   |     ✓      |    ✓     |           |                     |
| Enter inspection results                         |   ✓   |     ✓      |          |     ✓     |                     |
| Submit pipes for approval                        |   ✓   |     ✓      |          |     ✓     |                     |
| Approve, return, release a hold, close, reopen   |   ✓   |     ✓      |          |           |                     |
| Export                                           |   ✓   |     ✓      |    ✓     |     ✓     |    Approved only    |
| Attach files                                     |   ✓   |     ✓      |    ✓     |     ✓     |      View only      |
| Sign                                             |   ✓   |     ✓      |          |     ✓     | Customer field only |
| Upload and define a template                     |   ✓   |     ✓      |          |           |                     |
| Approve, reject, deprecate a template            |   ✓   |            |          |           |                     |
| Manage equipment                                 |   ✓   |     ✓      |          |           |                     |
| Manage users and customers, see "Metrics"        |   ✓   |            |          |           |                     |
| Delete a report                                  |   ✓   |            |          |           |                     |

On reports, the Supervisor has the same powers as the Admin.

## 3. Sign in and account

- Accounts are created by the Admin with a temporary password. It must be changed at first sign-in (8 characters minimum).
- There is no "forgot password" link. The Admin sets a new temporary password.
- A deactivated account loses access immediately.
- "Settings": connection status, "Compact View", "My Signature", password change.
- "Help" explains each role's screens.

## 4. Report lifecycle

| Status               | Meaning                               | Who moves it forward           |
| -------------------- | ------------------------------------- | ------------------------------ |
| Draft                | Just created.                         | Receiver                       |
| Received             | Material received.                    | Receiver                       |
| Ready for Cleaning   | Waiting for cleaning.                 | Receiver                       |
| Ready for Inspection | Waiting for the inspector.            | Inspector ("Start Inspection") |
| In Inspection        | Results are entered.                  | Inspector (submits pipes)      |
| Pending Approval     | Under review.                         | Supervisor                     |
| Approved             | Locked. Customer can sign and export. |                                |
| Closed               | Finished or stopped. Locked.          |                                |
| On Hold              | Suspended.                            | Supervisor ("Release Hold")    |

The Admin can do every step.

- "Hold" needs a reason. The Inspector can hold a report while it is In Inspection; the Supervisor at any time before it is Closed. "Release Hold" returns to the previous status.
- "Close" is possible from any status, even before approval. A report closed without approval shows no approver and no supervisor signature.
- An Approved report can be reopened (back to In Inspection). A Closed report can be reopened to Approved or In Inspection.
- Reopening needs a reason, creates a new revision and clears the customer signature. Approved pipes become editable again. Past revisions are kept.
- The "Activity" tab keeps the history: who did what, when, and why.
- If two people change the same record, the second save is refused instead of overwriting the first.

## 5. Creating a report

- Choose the customer, the PO number and the template. All three are required, and a connection is needed to load the templates.
- The report number is automatic: customer code, date and time.
- Only the latest approved and defined version of each template is offered. The report keeps that version for good.

## 6. The report screen

| Tab       | Content                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| Summary   | Current stage, "Next step" with what is still missing, counts, statistics, inspector and approver, attachments. |
| Pipes     | The serial numbers and their results.                                                                           |
| Approvals | Submitted batches. Appears once something has been submitted.                                                   |
| Specs     | The report-level fields of the template.                                                                        |
| Activity  | History.                                                                                                        |

- Specs ("Edit Info") can be edited only while the report is In Inspection.
- Customer, report number, PO, inspector, supervisor, dates and signatures are filled by the system and marked "System". They cannot be typed.
- The main button moves the report to the next step; other steps are under "More". "Publish to client" approves a report whose pipes are all approved.

## 7. Pipes (serial numbers)

- Added by typing or pasting, one number per line. The same number cannot appear twice (capitals ignored).
- Added while the report is Draft, Received or Ready for Cleaning. They can be removed only in those three statuses.
- Search by number, full screen view, per-pipe history with return notes.
- A dot shows whether the pipe is saved on the server, waiting, or in conflict.

**Data entry** (while In Inspection), on the main report and on the rework report:

- In the table, like a spreadsheet: type, move with arrows, copy and paste from Excel, repeat a value down or across, undo, full screen. Pictures and tool lists are not entered in the table.
- In the table, invalid pasted values are skipped. Decimals accept a comma, dates use YYYY-MM-DD.
- Or one form per pipe, saved automatically while typing. "Save Inspection" checks the required fields.
- Each pipe gets a decision: Pass, Rework, Scrap or Hold, when the template has a decision field.

## 8. Submission and approval

- The inspector submits pipes in batches, all at once or a few at a time.
- To submit and approve, every required field and the decision must be filled.
- A submitted or approved pipe is locked.
- The supervisor approves or returns all or part of a batch, while the report is In Inspection or Pending Approval. A return needs a reason, and the pipe becomes editable again.
- When every pipe and batch is approved, the report becomes Approved automatically. A report with no pipes, or with a pipe that is not approved, cannot be approved by any other route.
- The status of a report or rework report changes only through its workflow steps, never by editing the record.
- "Inspected by" is the last person who worked on the report while it was In Inspection. "Approved by" is the person who approved it.

## 9. Follow-up (rework) report

- Created automatically for the pipes that match the template rule. One rule per template; the type is Rework, Scrap or Hold.
- Its number is the parent number plus a suffix (for example "_rework").
- Pipes are added or removed automatically when results change. An empty draft follow-up is deleted.
- Its own steps: Draft, In Inspection, Pending Approval, Approved, Closed. It has its own results and notes. A rework pipe cannot be marked Rework again.
- The Inspector starts it and submits; the Supervisor or Admin approves, returns or closes. Pipes are edited only while it is In Inspection.
- It does not block approval of the main report.

## 10. Statistics

- Defined in the template and calculated from the pipes. With several conditions, the rule says whether all must be true (AND) or any one (OR).
- Possible results: number of matching fields (a pipe with two rejected ends counts 2), number of pipes, percentage, sum, average, minimum, maximum.
- A statistic can also be set to "entered manually". Only that kind is typed, on the report.
- Selecting a statistic card shows the matching pipes.
- Older reports may still show statistics typed by hand. They are read-only.

## 11. Signatures

| Signer     | How it works                                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| Inspector  | Saved once in their account. Without it, the Inspector cannot change anything. Applied when they submit.                    |
| Supervisor | Account signature, applied on approval. Approval is refused until the approver has saved one.                               |
| Customer   | Only if the template asks for it, and optional. On each report once Approved or Closed, from the report or "Ready to sign". |

- A saved signature stays on the report even if the account signature changes later.
- When the customer signs, the report file shows the signature, the signer's name and the sign date. Unsigned, those cells stay empty and nothing is blocked.
- Signing needs a connection.

## 12. Export

- PDF or Excel, in the layout of the template's Excel file. The blank template can also be downloaded.
- **Staff** can export at any stage. **Customers** can export once the report is Approved or Closed. Both need a connection.
- A file of an unfinished report has "DRAFT" in its name. It shows only what has been done so far: no approver before approval, and no earlier sign-off after a reopening. A rework that is still open carries no sign-off.
- The main report includes all pipes, rework pipes last.
- With a rework report, the two files come in one zip. A customer gets each file only once it is approved.
- Customer export when only the rework is approved: the rework file alone, without the parent signatures.
- Scrap and Hold follow-ups have no file of their own: their pipes are in the main report.
- Attached files are added to the zip.
- Some templates split into several files (the drill pipe template: 10 pipes per file), or produce one file per pipe.
- The export shows the current data of the report. Pictures and signatures are placed in their cells.

## 13. Templates

**Life of a template**

- A template is an uploaded Excel file (.xlsx) containing tags such as {{grade}}, then "defined" in the application.
- Uploading again under the same name creates a new version.
- A Supervisor's upload waits for Admin approval; the previous version stays in use meanwhile. An Admin's upload is approved at once. There is no notification.
- A rejected version (reason required) cannot be used: upload a new one.
- A report can use a template only if the version is active, defined and approved.
- The only active version of a template cannot be deprecated.
- A defined version is read-only. To change it, upload a new version; the definition is pre-filled from the previous one.

**Defining** (steps: detected tags, report fields, pipe fields, statistics, follow-up, review; a draft can be saved)

- Each tag is a report field or a pipe field, with a label, a type and "required".
- Types: text, number, yes/no, choice list, date, picture. Report fields only: list of tools, customer signature, statistic.
- Ten system fields must be placed before saving: customer, report number, PO, inspector, supervisor, inspection date, inspector and supervisor signature, and their two signature dates.
- A template with a customer signature needs two more tags: the customer's name and the sign date. To add them to an existing template, put the tags in the Excel file and upload a new version. Reports already created keep their version.
- Exactly one pipe field is the serial number.
- Pipe tags must be on one Excel row, which is repeated for each pipe.

## 14. Equipment

- Tools are organised by category. A tool has a name and one or several batch or serial numbers separated by ";".
- A report field can be tied to one tool: the inspector picks one of its numbers, or "N/A".
- In other tool lists, rows can be typed or picked from the inventory. A batch number can only come from the inventory.
- A report keeps its own copy: changing or deleting a tool does not change existing reports.
- Read without a connection, managed only online.

## 15. Files and pictures

- Attachments: upload a document or take a photo. They can be removed until the report is Approved or Closed. Optional.
- Picture fields: PNG or JPEG, 5 MB maximum, one per field, placed in the export.
- Both need a connection.

## 16. Customers and users (Admin)

- Customers: name (unique), code, email, phone. They can be edited, deactivated (reason required) or deleted. Deleting a customer asks for confirmation.
- Each customer can have a logo (PNG, JPEG or WebP, 1 MB maximum) and a colour shown on their portal.
- Users: email, name, role, and the customer for a Customer account. They can be edited (name, new password), deactivated or deleted. No email is sent: give them the password yourself.

## 17. Customer portal

- List of the company's reports with total, open and closed counts, search by PO or serial number, and sorting.
- A report shows overview and progress, specifications, findings, pipes, rework, documents and history (without staff names).
- "Ready to sign" lists the approved reports they have not signed. Signing is optional.
- Read-only apart from signing. Light or dark display.
- Keyboard: left and right arrows change view; with a pipe open, up and down change pipe and Esc closes it.

## 18. Lists and metrics

- Staff report list: filter by status and customer, search by PO or serial number, sort.
- "Metrics" (Admin): turnaround time, time spent in each stage, per report and on average.

## 19. Offline

- Works without a connection, on reports already loaded on the device: status changes, pipes, results, submit, approve, return, rework.
- When a new version of the application is ready, "System Update" offers "Refresh Now" or "Later".
- Changes are sent automatically when the connection returns. The header shows what is waiting.
- If someone else changed the same record, "Sync conflicts" asks which version to keep, field by field where possible.
- Needs a connection: first sign-in, password, creating a report, export, signatures, files and pictures, templates, equipment management, branding, deleting a report.

## 20. What the application does not do

- No emails or notifications.
- No self-service "forgot password".
- No calculated overall verdict (compliant or not) on a report.
- No tracking of equipment calibration or quantities.
- No editing of the Excel layout in the application: it comes from the uploaded file.
- No automatic check of measurements against limits.
- The customer cannot create or change data, apart from their signature.

## 21. Deletions

Deletions cannot be undone from the application.

| What you delete    | What goes with it                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Report (Admin)     | Pipes, results, follow-up, batches, signatures, files. A reason is required.                              |
| Template           | **All reports created with that version** (Admin). A Supervisor can only delete an unused, undefined one. |
| Customer           | The customer record. Its reports and users stay but lose the link.                                        |
| Equipment category | Only the category. Its tools become uncategorised.                                                        |
| Tool               | Only the inventory entry. Reports keep their copy.                                                        |
| User               | The account.                                                                                              |
| Pipe or attachment | The pipe and its results, or the file.                                                                    |

Prefer "Deactivate" or "Deprecate" when possible.

## 22. Before reporting a problem

| What you see                            | Check                                                                 |
| --------------------------------------- | --------------------------------------------------------------------- |
| Export unavailable                      | Are you online? For a customer: is the report Approved or Closed?     |
| Report cannot be edited                 | It is Approved or Closed: reopen it.                                  |
| Specs cannot be edited                  | Is the report In Inspection?                                          |
| Pipe is read-only                       | It is submitted or approved: the supervisor must return it.           |
| Cannot add or remove pipes              | Has the inspection already started?                                   |
| Inspector cannot save anything          | Has the inspector saved a signature?                                  |
| Approval refused                        | Are all required fields filled? Has the approver saved a signature?   |
| Template missing when creating a report | Is it active, defined and approved? Are you online?                   |
| Unexpected statistic                    | Check the template rule: AND or OR, pipes or fields?                  |
| No follow-up report                     | Does the template have a follow-up rule, and do the results match it? |
| Change not visible to others            | Is it still waiting to sync, or in "Sync conflicts"?                  |

## 23. Making a request

| Type        | Definition                                                              | Example                                         | Handling                             |
| ----------- | ----------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------ |
| Bug         | The application does not do what this guide describes.                  | The customer signed but the file shows no name. | Fixed within the delivered scope.    |
| New feature | Adding or improving a function.                                         | Send an email when a report is approved.        | Quoted and accepted before any work. |
| Rule change | The application follows the intended rule and you want a different one. | Let customers export before approval.           | Quoted and accepted before any work. |

For every request, give: the report number, the role used, what you did, what you expected (with the guide section), what happened, and a screenshot.
