# Role and Permission Matrix

This document describes the access rules the platform enforces today. The code is the source of truth:

- Role permissions: `server/src/config/permissions.js`
- Dataset ownership and grants: `server/src/services/datasets/datasetAccessService.js` and `datasetGrantService.js`
- Route guards: `requirePermission()` in `server/src/middleware/authorize.js`

The client mirrors the same permission list (`client/src/services/permissions.js`) only to decide what to show. Every rule is enforced on the server. Hiding a button is never the security boundary.

## 1. Two independent checks

Every request passes two separate checks:

1. **Role permission (what kind of action).** The user's role must include the action's permission, for example `datasets:create` for uploads.
2. **Dataset access (which data).** Any request that touches a dataset must come from its **owner** or from a holder of an **active owner-issued grant**. Roles play no part in this check. ADMIN gets no automatic access.

## 2. Roles

| Role | Purpose |
|---|---|
| **ADMIN**: Platform Administrator | Manages accounts, roles and the audit trail. It does not get to look inside other users' data. |
| **MANAGER**: Operational Manager | Works with their own and shared datasets: analytics and reports. |
| **ANALYST**: Data Analyst | Uploads and analyzes datasets and produces reports. New self-registered accounts get this role. |
| **VIEWER**: Read-only User | Reviews datasets they own or that were shared with them. Cannot upload or create datasets. |

Permission codes per role (`server/src/config/permissions.js`):

| Permission | ADMIN | MANAGER | ANALYST | VIEWER |
|---|---|---|---|---|
| `users:manage` | ✅ | — | — | — |
| `audit:read` | ✅ | — | — | — |
| `datasets:create` | ✅ | ✅ | ✅ | — |
| `reports:generate` | ✅ | ✅ | ✅ | ✅ |

Key rules:

- **Self-registration creates ANALYST accounts.** `POST /api/auth/register` always assigns `ANALYST` (`DEFAULT_REGISTRATION_ROLE`) and ignores any `role`, `status`, or `permissions` field sent by the client. Only an ADMIN can assign another role.
- **VIEWER can generate reports.** VIEWER holds `reports:generate`. It can preview, generate, and download PDF/CSV/XLSX reports and reconciliation/multi-source reports, but only for datasets it owns or holds an active grant for. VIEWER cannot upload or create derived datasets (`datasets:create`).
- **ADMIN has no implicit access to private datasets.** ADMIN's extra permissions cover user management and audit logs only. Reading another user's dataset requires an active grant that the owner issued.

## 3. Feature matrix

Legend: **Allowed**; **Denied**; **Owner/grant** = allowed only for datasets the user owns or holds an active grant for.

| Feature | ADMIN | MANAGER | ANALYST | VIEWER |
|---|---|---|---|---|
| User management (list, create, edit, disable, reset access) | Allowed | Denied | Denied | Denied |
| Role assignment | Allowed (with safeguards, see §6) | Denied | Denied | Denied |
| Platform settings (administrative configuration) | Through environment configuration only; there is no in-app global settings screen | Denied | Denied | Denied |
| Personal notification preferences (`/settings`) | Allowed (own) | Allowed (own) | Allowed (own) | Allowed (own) |
| Audit logs | Allowed | Denied | Denied | Denied |
| Own dataset access | Owner | Owner | Owner | Owner (for example, datasets created before a role change) |
| Shared dataset access | Owner/grant (read-only) | Owner/grant (read-only) | Owner/grant (read-only) | Owner/grant (read-only) |
| Dataset upload | Allowed | Allowed | Allowed | Denied (`403`) |
| Derived datasets (Combine) | Allowed; owned sources only | Allowed; owned sources only | Allowed; owned sources only | Denied (`403`) |
| Dataset edit/delete | No edit or delete endpoint exists. Grants never confer write access. | same | same | same |
| Analytics (metadata, queries, dashboards) | Owner/grant | Owner/grant | Owner/grant | Owner/grant |
| Meter drilldown | Owner/grant | Owner/grant | Owner/grant | Owner/grant |
| Report generation and export (PDF/CSV/XLSX) | Owner/grant | Owner/grant | Owner/grant | Owner/grant |
| Report history | Own history; entries hidden once any source is inaccessible | same | same | same |
| Notifications | Own | Own | Own | Own |
| Share own dataset (grant/revoke) | Owner only | Owner only | Owner only | Owner only |

Saved analytics workspaces (chart layouts) are stored per user. When a recipient saves a layout for a shared dataset, the layout is stored under the recipient's own account. The owner's workspace never changes.

## 4. Dataset ownership rules

1. The uploader owns a dataset (`Dataset.uploadedBy`). A derived dataset is owned by the user who created it.
2. Only the owner and holders of an active grant can reach a dataset. This covers details, preview, schema, profile, columns, lineage, analytics, workspace, recommendations, drilldown, comparison, reconciliation and multi-source sources, reports and exports.
3. ADMIN follows the same rule as everyone else.
4. A caller who may not see a dataset gets **`404 Uploaded dataset not found.`**, exactly as if the dataset did not exist. The response never reveals whether another user's private dataset exists. A malformed id returns `400`.
5. Ownership is checked on the server for every request. Changing a URL, dataset id, request body, query parameter or client state cannot widen access.
6. A grant recipient does not see the comparison with the owner's earlier versions of the file. Each version is a separate dataset.

## 5. Exclusive access grants

Model: `DatasetGrant` (`server/src/models/DatasetGrant.js`)

| Field | Meaning |
|---|---|
| `datasetId` | The shared dataset |
| `ownerId` | The dataset owner when the grant was issued. A grant counts only while this is still the owner. |
| `recipientId` | The user receiving access |
| `grantedBy` | The user who issued the grant (always the owner) |
| `scope` | `READ`, the only scope in this version |
| `expiresAt` | Optional expiry (within 366 days); `null` means no expiry |
| `revokedAt`, `revokedBy` | Set when revoked. A revoked grant is never reactivated. |
| `createdAt`, `updatedAt` | Timestamps |

A grant is **active** when `revokedAt` is null and `expiresAt` is null or in the future. Validity is checked against the database **on every request**. Nothing is cached, so revocation and expiry take effect on the very next request, including from URLs the recipient already has.

### Lifecycle

| Step | API | Who |
|---|---|---|
| List active grants | `GET /api/datasets/:uploadId/grants` | Owner only |
| Create a grant | `POST /api/datasets/:uploadId/grants` `{ recipientEmail, expiresAt? }` → `201` | Owner only |
| Revoke a grant | `DELETE /api/datasets/:uploadId/grants/:grantId` → `200` | Owner only |

In the UI, the owner uses the **Sharing** panel on the dataset preview page. Recipients see a "Shared with you" badge in the dataset library and a read-only notice on the preview page.

Rules enforced by the server:

- Only the owner can list, create or revoke grants. Everyone else, including the recipient and ADMIN, gets `404`. This means a recipient cannot re-share, cannot revoke, and cannot grant themselves access.
- The recipient must be an existing, active account and not the owner (`400`). Only one active grant may exist per recipient and dataset (`409`).
- Expiry must be a future date within 366 days (`400`).
- A grant allows reading: metadata, preview, analytics, drilldown and reports. It does **not** allow editing, deleting, changing ownership, re-sharing, or copying the data into a derived dataset. Derived datasets require ownership of every source, because the copy would outlive a revocation.
- After revocation, the recipient's stored reports that used the dataset drop out of their report history and can no longer be downloaded (`404`).
- Grant creation and revocation are written to the audit log (`DATASET_ACCESS_GRANTED`, `DATASET_ACCESS_REVOKED`). The entries record the actor, the dataset id, the grant id, the recipient id, the scope and the expiry. They never contain dataset contents.

## 6. ADMIN limitations and safeguards

- ADMIN gets no automatic access to other users' datasets. Grants are the only way in, and only the owner can issue one.
- There is no impersonation feature.
- ADMIN cannot remove their own ADMIN role or disable their own account (`400`). Demoting or disabling another ADMIN is refused (`400 At least one active administrator is required.`) if it would leave zero active ADMIN accounts. The server checks before the write and re-checks after it, rolling the change back if concurrent requests (for example two admins demoting each other) would otherwise remove the last active ADMIN.
- Non-admins cannot call any user-management route (`403`), so they cannot raise their own role. The register endpoint ignores any `role` or `status` sent by the client.
- Role and status are re-read from the database on every request, and `/api/auth/me` derives `permissions` from that current role. A role change is enforced by the server on the user's next request without signing in again. The client refreshes its cached permission list from `/me` on every page load (no storage clearing needed); until then it may still show controls the server will now refuse. The server never reads a permission list or role from the client.

## 7. Authorization failure behavior

| Situation | Response |
|---|---|
| No or invalid token | `401 UNAUTHORIZED` |
| Role lacks the permission (for example, VIEWER uploading, non-admin calling `/api/users`) | `403 FORBIDDEN` |
| Dataset not owned and no active grant, or missing dataset | `404 Uploaded dataset not found.` (identical in both cases) |
| Grant operation by a non-owner | `404` (same as above) |
| Rate limit exceeded | `429 RATE_LIMITED` with a user-readable message |

In the client, `PermissionRoute` sends users without the permission to `/unauthorized`. Pages show the server's error message for `404` and `429`.

## 8. Rate limits

| Limiter | Routes | Default | Configuration |
|---|---|---|---|
| Report generation | All report generation and export routes | 20 per 15 min per user | `REPORT_RATE_LIMIT_WINDOW_MS`, `REPORT_RATE_LIMIT_MAX` |
| Report history | `GET /api/reports/reconciliation/history`, `.../:reportId/download` | 300 per 15 min per user | `REPORT_HISTORY_RATE_LIMIT_WINDOW_MS`, `REPORT_HISTORY_RATE_LIMIT_MAX` |
| Grant creation | `POST /api/datasets/:uploadId/grants` | 20 per 15 min per user | `GRANT_RATE_LIMIT_WINDOW_MS`, `GRANT_RATE_LIMIT_MAX` |

The two limiters keep separate counters. Browsing history does not use up the generation allowance, and running out of generation requests does not block history.

## 9. Security considerations

- The recipient is looked up by email, so an owner can still learn whether an active account exists for an address. This is limited by: one generic `400` message for unknown and disabled accounts, an owner-only endpoint (non-owners get `404` before any lookup), and a per-user grant-creation limit (20 per 15 min, `GRANT_RATE_LIMIT_*`).
- Grants are read-only. There is no write scope.
- A user whose role changes to VIEWER keeps ownership of datasets they already have. They can still read and share those datasets, but cannot add new ones.
- Existing accounts are not migrated. Accounts that self-registered before this change keep the `VIEWER` role, and therefore lose upload, until an ADMIN changes their role.
