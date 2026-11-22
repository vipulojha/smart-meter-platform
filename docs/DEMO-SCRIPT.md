# Smart Meter Platform — Supervisor Demonstration Script

**Prepared by: Vipul Ojha**

**Total Duration**: 12-15 minutes

**Prerequisites**:
- Node.js installed
- MongoDB running or `USE_MEMORY_DB=true`
- Environment configured (`.env.example` → `.env`)

---

## Demo Prerequisites Checklist

| Item | Status | Notes |
|------|--------|-------|
| Node.js 18+ | ✅ | `node --version` |
| npm 9+ | ✅ | `npm --version` |
| MongoDB | ⚠️ Optional | Set `USE_MEMORY_DB=true` |
| Port 5173 available | ✅ | Client dev server |
| Port 5000 available | ✅ | API server |

---

## Environment Setup (2 min)

```bash
cd /Users/Vipul/Projects/smart-meter-platform

# Copy environment
cp .env.example .env

# For demo: use memory DB to avoid MongoDB dependency
sed -i 's/USE_MEMORY_DB=false/USE_MEMORY_DB=true/' .env

# Set minimal JWT secret for demo
echo "JWT_SECRET=demo-secret-key-for-supervisor-demo-32ch" >> .env

# Install dependencies (if needed)
npm install

# Seed admin user (optional but recommended)
echo "ADMIN_SEED_ENABLED=true" >> .env
```

---

## Demo Flow

### 1. Application Startup (1 min)

**Speaker**: "The platform runs as a Vite frontend with Express API backend."

**Actions**:
```bash
# Terminal 1: Start client
npm run dev

# Terminal 2: Start server  
npm start
```

**Expected Result**: 
- Client: "Vite dev server running at http://localhost:5173"
- Server: "Server running on port 5000"

**Recovery**: If port in use, stop existing process or change `PORT` env var.

---

### 2. Login Screen (1 min)

**Speaker**: "Authentication uses JWT tokens with rate-limiting on login attempts."

**Actions**:
1. Open browser to `http://localhost:5173/login`
2. Enter credentials (if admin seeded):
   - Email: `admin@smartmeter.local`
   - Credentials: Use the seeded password from ADMIN_SEED_PASSWORD
3. Or use seeded analyst account

**Expected Result**: Redirected to Dashboard with "Welcome" greeting.

**API Evidence**: `POST /api/auth/login` returns `{ user, token }`.

---

### 3. Role Behavior - Admin Access (2 min)

**Speaker**: "Admins can access user management and audit logs."

**Actions**:
1. Click "Users" in sidebar (visible only to ADMIN)
2. Navigate to `/users`
3. View user list table
4. Click "Audit Logs" in sidebar
5. Navigate to `/audit-logs`

**Expected Result**: 
- Users page shows all registered users with roles
- Audit logs show login/logout events

**Security Evidence**: 
- `GET /api/users` requires `requirePermission(PERMISSIONS.USERS_MANAGE)` (ADMIN only)
- `GET /api/audit-logs` requires `requirePermission(PERMISSIONS.AUDIT_READ)` (ADMIN only)

---

### 3b. Private Datasets and Sharing (3 min)

**Speaker**: "Datasets are private to their owner, even from Administrators. Owners can share read-only access and take it back."

**Actions**:
1. As an Analyst, upload a synthetic dataset and copy its preview URL
2. As the Administrator, open that URL: "Uploaded dataset not found."
3. As the Analyst, on the preview page **Sharing** panel, grant read access to the Administrator's email
4. As the Administrator, reload: the dataset opens with a "Shared with you" badge; analytics and drilldown work
5. As the Analyst, click **Revoke**
6. As the Administrator, reload: "Uploaded dataset not found." again

**Security Evidence**:
- One check for every dataset path: `assertCanAccessDataset()` (owner or active grant; role ignored)
- Grant/revoke appear in Audit Logs as `DATASET_ACCESS_GRANTED` / `DATASET_ACCESS_REVOKED`
- Rules: [ROLE-PERMISSION-MATRIX.md](ROLE-PERMISSION-MATRIX.md)

---

### 4. Dashboard & Analytics (2 min)

**Speaker**: "The dashboard shows KPIs for uploaded datasets. Analytics provides drill-down."

**Actions**:
1. On Dashboard, view KPI cards
2. Click "Analytics" in sidebar
3. View recommended visualizations
4. Run sample query

**Expected Result**: 
- Dashboard loads with dataset count and quality metrics
- Analytics workspace shows query editor

**API Evidence**: `GET /api/analytics/:uploadId/metadata`

---

### 5. Dataset Upload (2 min)

**Speaker**: "Upload CSV/XLSX files with automatic validation."

**Actions**:
1. Navigate to `/upload`
2. Drag sample CSV file (see below)
3. Watch upload progress

**Sample CSV** (create `sample-meters.csv`):
```csv
meter_id,installation_date,voltage,amperage
MTR-001,2024-01-15,240.5,12.3
MTR-002,2024-01-15,238.2,15.1
MTR-003,2024-01-16,241.0,11.8
```

**Expected Result**:
- File shows in upload list
- Status: "Processing" → "Complete"
- Clicking dataset opens preview/schema/profile tabs

---

### 6. Dataset Preview & Profile (2 min)

**Speaker**: "Preview, view schema, and generate quality profile."

**Actions**:
1. Click uploaded dataset
2. Tab: "Preview" - shows first rows
3. Tab: "Schema" - shows column types
4. Tab: "Profile" - shows quality metrics

**Expected Result**: 
- Schema shows `meter_id: string`, `voltage: number`, etc.
- Profile shows "Quality Score: 100%" with no missing values

**API Evidence**: 
- `GET /api/datasets/:uploadId/preview`
- `GET /api/datasets/:uploadId/schema`  
- `GET /api/datasets/:uploadId/profile`

---

### 7. Report Generation (2 min)

**Speaker**: "Generate PDF/CSV/XLSX reports for any dataset."

**Actions**:
1. Navigate to `/reports`
2. Select "Dataset Summary Report"
3. Choose uploaded dataset
4. Click "Generate"
5. Click "Export PDF"

**Expected Result**: File downloads as `profile-report.pdf`

**Backend Evidence**: 
- `GET /api/reports/:uploadId/profile/pdf`
- Uses `pdfkit` for PDF generation

---

### 8. Export Formats (1 min)

**Speaker**: "Reports support PDF, CSV, and XLSX export."

**Actions**:
1. In same report view, try "Export CSV"
2. Try "Export XLSX"

**Expected Result**: 
- CSV downloads as `profile-report.csv`
- XLSX downloads as `profile-report.xlsx`

---

### 9. Logout (30 sec)

**Speaker**: "Logout clears session and logs the event."

**Actions**:
1. Click user avatar in top bar
2. Select "Logout"

**Expected Result**: Redirected to login page with "Logged out" message.

**Audit Evidence**: `POST /api/auth/logout` creates `AUTH_LOGOUT` audit event.

---

## Demo Recovery Procedures

| Failure | Recovery |
|---------|----------|
| Server won't start | Check `.env` has `JWT_SECRET` > 32 chars |
| Database connection error | Set `USE_MEMORY_DB=true` |
| Port already in use | Stop conflicting process or change `PORT` |
| File upload fails | Check file size, use .csv/.xlsx extension |
| Report generation hangs | Check server logs, ensure MongoDB running |

---

## Screenshot Evidence Plan

| Step | Screenshot File | Notes |
|------|-----------------|-------|
| Login page | `docs/screenshots/01-login.png` | Existing - verify current |
| Dashboard | `docs/screenshots/02-dashboard.png` | Existing - verify current |
| Upload page | Create new | Requires running client |
| Dataset view | Create new | After upload completes |
| Report PDF | Generate live | Verify export works |

> **Note**: Screenshots require running application with synthetic data. Existing screenshots in `docs/screenshots/` should be compared against live UI to verify they match current implementation.

**Screenshot Verification**: A browser verification screenshot was captured at `docs/screenshots/01-login-browser-verify.png`. Before demo, compare live UI against existing screenshots.

6. Browser Verification Status

| Component | Status |
|-----------|--------|
| Server startup | ✅ Verified |
| Registration flow | ✅ Verified via API |
| Login flow | ✅ Verified via API |
| Role-based routing | ✅ Verified (VIEWER role created) |
| API endpoints | ✅ Verified protected |
| UI rendering | ⏸️ Requires live browser |

---

## Appendix: Verification Commands

```bash
# Start server (in-memory DB)
PORT=5000 USE_MEMORY_DB=true JWT_SECRET=demo-secret-key-for-supervisor-demo-32ch CLIENT_URL=http://localhost:5173 JWT_EXPIRES_IN=1d node server/src/server.js

# Start client
cd client && VITE_API_BASE_URL=/api npx vite --port 5173

# Health check
curl http://localhost:5000/health

# Register test user
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Analyst User","email":"analyst@test.local","password":"TestPass123!"}'

# Login
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"analyst@test.local","password":"TestPass123!"}'
```