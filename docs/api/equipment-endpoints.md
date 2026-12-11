# Equipment API

The tenant's tool inventory ([ADR-0014](../adr/0014-equipment-inventory.md)). All endpoints are tenant-scoped and require authentication.

## Security

- **Read** (`GET /equipment`): `ADMIN`, `SUPERVISOR`, `INSPECTOR`, `RECEIVER` — everyone who fills in a report header.
- **Write** (everything else): `ADMIN` and `SUPERVISOR`.
- `CUSTOMER` has no access. Every id is resolved inside the caller's tenant; another tenant's id is a `404`.

## Endpoints

### List

`GET /equipment`

```json
{
  "categories": [
    {
      "id": "…",
      "name": "Gauges",
      "isActive": true,
      "version": 1,
      "tenantId": "…",
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "tools": [
    {
      "id": "…",
      "name": "OD gauge",
      "number": "SN-1",
      "categoryId": "…",
      "isActive": true,
      "version": 1,
      "tenantId": "…",
      "createdAt": "…",
      "updatedAt": "…"
    }
  ]
}
```

Both lists are alphabetical (tools by name, then number) and include inactive rows; clients filter on `isActive`.

### Categories

| Method / path                      | Body                            | Notes                                           |
| ---------------------------------- | ------------------------------- | ----------------------------------------------- |
| `POST /equipment/categories`       | `{ name }`                      | `409` if the name already exists in the tenant. |
| `PATCH /equipment/categories/:id`  | `{ version, name?, isActive? }` | `409 Version mismatch` when `version` is stale. |
| `DELETE /equipment/categories/:id` | —                               | Its tools are kept and become uncategorised.    |

### Tools

| Method / path                 | Body                                                          | Notes                                                                                     |
| ----------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `POST /equipment/tools`       | `{ name, number?, categoryId? }`                              | `404` for a category outside the tenant; `409` on a duplicate `(name, number)`.           |
| `PATCH /equipment/tools/:id`  | `{ version, name?, number?, categoryId? \| null, isActive? }` | `categoryId: null` makes the tool uncategorised. `409` on a stale `version` or duplicate. |
| `DELETE /equipment/tools/:id` | —                                                             | Reports that used the tool keep their own copy.                                           |

## Rules

- `number` is the tool's batch number / serial number. `name` is required, trimmed, ≤ 120 characters; `number` is a `;` separated list of batch / serial numbers (normalized server side: trimmed, empties dropped, duplicates removed), ≤ 1000 characters, `''` when absent. Unknown body fields are rejected (`400`).
- An update that changes nothing returns the row unchanged — no version bump, no audit row.
- Every change writes an `AuditLog` row (`entity` `TOOL` or `TOOL_CATEGORY`; actions `…_CREATE` / `…_UPDATE` / `…_DELETE`) in the same transaction.
