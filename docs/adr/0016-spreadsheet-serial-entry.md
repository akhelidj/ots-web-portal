# ADR-0016 — Serials are entered in the table like a spreadsheet

**Status:** Accepted.

## Context

Inspecting serials meant clicking "Inspect", filling one serial in a drawer, saving, and reopening the drawer for the next. For a report with dozens of serials and mostly repeated values that is slow; inspectors asked to work "like an Excel file" — edit in the table, repeat a value down a column or across a row, paste.

## Decision

The ops **Pipes table is an editable grid** whenever the drawer form would be editable (`fieldModes.inspectionData` or `disposition` is `editable`, never for a customer). The drawer stays for the one-serial-at-a-time view, `View` on locked serials and the history.

- **Cells.** One column per template field (a `…Min` / `…Max` pair is two cells here; the read-only table and the customer table keep the composed range column). Text/number/date open an input, select/boolean a dropdown. A printable key on a cell starts editing with that character; on a choice column it picks the matching option immediately. `Enter` ↓, `Tab` →, arrows move, `F2`/double-click edits, `Esc` cancels, `Delete` clears.
- **Selection and repeat.** Click/drag/`Shift`-click selects a block, a header click selects a column. `Ctrl+D` repeats the top row down (or the cell above), `Ctrl+R` the first column across, and dragging the corner handle repeats the block along the dragged axis. Copy/cut/paste use tab-separated text, so blocks move to and from Excel; one pasted value fills the whole selection. Values that do not fit a column (text in a number, an unknown choice, a non-ISO date) are skipped and counted, never stored. `Ctrl+Z` undoes the last 50 edits.
- **Saving.** Each edit is written at once — one write per changed serial, carrying that serial's **full** `inspectionJson` (the API replaces it wholesale; unknown keys are preserved because the grid edits a copy). It uses the existing `saveSerialNumberInspection` path, so online it is the normal versioned PATCH and offline it is the outbox; writes are serialised with the drawer's autosave. The table shows the typed values immediately and a failed batch reloads the truth and says why.
- **Locks.** Serials that are submitted for approval or approved are read-only in the grid; fills and pastes skip them and say so. Server rules (report status, version conflict) are unchanged and remain the authority.
- **Rework.** After a batch the existing rework sync runs once, as after a drawer save.

## Consequences

No API, sync-core or data-model change; the grid is a different front end on the same write path. A large paste is one request per changed serial (no bulk endpoint yet). Required-field validation still happens at the existing `PENDING_APPROVAL` gate, not per keystroke. Numbers/dates/booleans are stored in the same shapes the drawer stores them.

## Addendum — full screen, and no scrollbars on a short list

- **Full screen.** The Equipment List card has a **Full screen** button (every role) that turns the card into a fixed overlay over the whole app; **Esc** or **Exit full screen** brings it back. It is an overlay rather than the browser's element-fullscreen so it also works on iPhone Safari, and it clears the notch and home indicator through the safe-area insets. An Esc that closes a cell editor does not also leave full screen.
- **One-row tables.** The fill handle now sits inside its cell. It used to overhang the last row by 3px, which made a table with a single serial grow a vertical scrollbar (and shrink its width) as soon as a cell was selected.
- **Two columns fewer.** The Result and Sync columns are gone. Clicking a serial's cell (not just its name) opens the inspection; rename, remove and history are small icons beside the name, the rework flag sits under it, and the sync state is a small dot (green synced, amber waiting, red conflict or error) with a tooltip.
