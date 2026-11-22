# Smart Meter Platform — User Guide

**Prepared by: Vipul Ojha**

> All data shown in this guide is synthetic and for demonstration only.

---

## User Roles

| Role | Description |
|------|-------------|
| **Viewer** | Read-only: review own and shared datasets, run analytics, generate reports. Cannot upload or combine datasets. |
| **Analyst** | Upload datasets, run analytics, generate reports. New self-registered accounts are Analysts. |
| **Manager** | Same as Analyst |
| **Administrator** | Analyst features + user management, role assignment, audit logs |

Every dataset is private to the person who uploaded it — including from Administrators. To let someone else see a dataset, its owner shares it (see [Sharing a Dataset](#sharing-a-dataset)). Full rules: [ROLE-PERMISSION-MATRIX.md](ROLE-PERMISSION-MATRIX.md).

---

## Authentication Workflows

### Login

**Prerequisites**: Valid account email and password.

**Steps**:
1. Navigate to `http://localhost:5173/login`
2. Enter email and password
3. Click "Sign In"
4. Dashboard loads on success

**Expected result**: User redirected to Dashboard with username in top bar.

### Registration

**Prerequisites**: Email availability (not already registered).

**Steps**:
1. Navigate to `http://localhost:5173/register`
2. Fill Name, Email, Password (min 8 chars)
3. Click "Create Account"
4. Success message appears

**Expected result**: Redirected to login page with "Account created successfully" message.

### Password Reset

**Prerequisites**: Registered email address with correct password.

**Steps**:
1. Navigate to `http://localhost:5173/forgot-password`
2. Enter registered email
3. Click "Send Reset Link"
4. Check email for reset link (if MAIL_ENABLED)

**Expected result**: "If an account exists for this address, password reset instructions have been generated."

---

## Dataset Upload Workflow

### Upload CSV/XLSX File

**Prerequisites**: 
- Authenticated session
- Valid CSV or XLSX file
- File size within limits (configured by `uploadRateLimit`)

**Steps**:
1. Click "Upload" in sidebar or navigate to `/upload`
2. Drag file to dropzone or click to browse
3. Select CSV or XLSX file
4. Upload begins automatically

**Expected result**: 
- Upload status appears
- Dataset appears in file list
- Status: "Processing" → "Complete" or "Failed"

### Upload Validation Errors

**Error**: "Only CSV and XLSX files are supported."
- File type incorrect
- Fix: Use .csv or .xlsx extension

**Error**: "A CSV or XLSX file is required."
- No file selected
- Fix: Select a file

**Error**: "File too large"
- Exceeded size limit
- Fix: Use smaller file

---

## Dataset Preview Workflow

### View Dataset Details

**Prerequisites**: At least one uploaded dataset.

**Steps**:
1. Navigate to `/upload`
2. Click on an uploaded dataset row
3. Dataset detail view loads

**Expected result**: Shows dataset name, size, upload date, and options.

### Preview Content

**Steps**:
1. From dataset detail view, click "Preview" tab
2. First rows displayed in tabular format

**Expected result**: CSV/XLSX content rendered in browser.

### View Schema

**Steps**:
1. From dataset detail view, click "Schema" tab
2. Column names, types, and constraints listed

**Expected result**: Table shows columns with inferred data types.

### View Quality Profile

**Steps**:
1. From dataset detail view, click "Profile" tab
2. Quality metrics displayed

**Expected result**: Shows total records, missing values per column, duplicate rates, data quality score.

---

## Sharing a Dataset

**Prerequisites**: You own the dataset (you uploaded or created it).

**Grant read-only access**:
1. Open the dataset's preview page (Datasets → Preview)
2. In the **Sharing** panel, enter the recipient's account email
3. Optionally pick an expiry date
4. Click **Grant read access**

**Revoke access**: In the same panel, click **Revoke** next to the person. Access stops on their next request, including links they already have.

**Expected result**: The recipient sees the dataset in their library with a **Shared with you** badge. They can preview it, run analytics and drilldowns, and generate reports. They cannot change it, share it with anyone else, or copy it into a combined dataset. Grants and revocations are recorded in the audit log.

If you open a dataset that is not yours and has not been shared with you, the page shows **"Uploaded dataset not found."** This applies to Administrators too.

---

## Analytics Workflow

### Run Query

**Prerequisites**: Uploaded dataset with data.

**Steps**:
1. Navigate to `/analytics`
2. Select dataset from dropdown
3. Enter SQL-like query in editor
4. Click "Run Query"

**Expected result**: Results table with query output.

### View Recommendations

**Steps**:
1. Navigate to `/analytics`
2. Click "Recommendations" tab
3. View suggested visualizations

**Expected result**: List of recommended chart types based on data.

### Meter Drilldown

**Steps**:
1. Navigate to `/analytics`
2. Select dataset
3. Use "Meter Drilldown" section
4. Group by meter ID column

**Expected result**: Per-meter statistics, outliers highlighted.

---

## Report Generation Workflow

### Generate Dashboard Summary Report

**Prerequisites**: At least one dataset.

**Steps**:
1. Navigate to `/reports`
2. Select report type: "Dashboard Summary Report"
3. Choose dataset(s)
4. Click "Generate"

**Expected result**: Report preview with charts.

### Export PDF Report

**Steps**:
1. In report view, click "Export PDF"
2. File downloads as `dashboard-report.pdf`

### Export CSV Report

**Steps**:
1. In report view, click "Export CSV"
2. File downloads as `dashboard-report.csv`

### Export XLSX Report

**Steps**:
1. In report view, click "Export XLSX"
2. File downloads as `dashboard-report.xlsx`

---

## Reconciliation Report Workflow

### Validate Sources

**Prerequisites**: Two or more datasets (installation and telemetry).

**Steps**:
1. Navigate to `/reports`
2. Select "Reconciliation Report"
3. Map installation dataset and fields
4. Map telemetry dataset and fields
5. Click "Validate Sources"

**Expected result**: Validation status shows matching columns and any blockers.

### Generate Reconciliation Report

**Steps**:
1. After validation passes
2. Configure period and options
3. Click "Generate Report"

**Expected result**: PDF report with executive summary, reconciliation data, exception details.

---

## Notifications

### View Notifications

**Steps**:
1. Click bell icon in top bar
2. Or navigate to `/notifications`

**Expected result**: List of system notifications (uploads, alerts, updates).

### Mark All Read

**Steps**:
1. In notifications page, click "Mark read" on one notification, or "Mark all read"

**Expected result**: The unread count on the page and the bell badge in the top bar update immediately and stay in sync. If the request fails, the count does not change.

---

## Settings Workflow

### Update Notification Preferences

**Steps**:
1. Navigate to `/settings`
2. Toggle notification types:
   - Uploads
   - Quality Alerts
   - Report Status
   - Schema Changes
   - System

**Expected result**: Preferences saved immediately.

### Change Password

**Steps**:
1. Navigate to `/settings`
2. Enter current password
3. Enter new password (min 8 chars)
4. Confirm new password
5. Click "Save"

**Expected result**: Password changed; logged out with message.

---

## Audit Logs (ADMIN Only)

**Prerequisites**: ADMIN role.

**Steps**:
1. Navigate to `/audit-logs`
2. View filtered by date range

**Expected result**: Table of audit events (login, logout, data access, modifications).

---

## User Management (ADMIN Only)

**Prerequisites**: ADMIN role.

**Steps**:
1. Navigate to `/users`
2. View user list
3. Click user row for details
4. Edit role or status

**Expected result**: User management capabilities for team administration.

**Safeguards**: You cannot remove your own Administrator role or disable your own account, so the platform always keeps at least one active Administrator. Managing users does not give access to their datasets.