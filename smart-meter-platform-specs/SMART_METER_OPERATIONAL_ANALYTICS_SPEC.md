# Smart Meter Operational Analytics Specification
## Source-of-Truth, Domain Metrics, Information Architecture & Implementation Mapping

**Document Version:** 1.0.0  
**Author:** Antigravity Engineering / Domain Analytics Review  
**Date:** September 23, 2026  
**Status:** Approved Specification & Source-of-Truth Matrix  
**Classification:** Product Specification & Operational Analytics Standard

---

## 1. Source Inventory

This specification is grounded strictly in the three primary operational workbooks provided in the project environment, verified against raw spreadsheet cell contents:

| Source Identifier | Filename | Primary Purpose | Record Count | Unique Meters | Temporal Coverage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SRC-SGM-TELEM** | `SGM Data-6-14 Jul 2026.xlsx` | Detailed hourly/periodic meter telemetry | 26,402 rows | 155 meters | 2026-07-07 to 2026-07-14 (Date Rx) |
| **SRC-HES-COMM** | `Daily_SGM-HES Communication_Report.xlsx` | HES daily fleet communication, command execution, and installation history | Multiple sheets (see §2) | 32 meters (pilot cohort) | 2026-01-16 to 2026-01-30 |
| **SRC-REG-MAP** | `SGM_Registration.xlsx` | Customer-to-meter binding and physical meter replacement history | 37 data rows | 37 meters | Static master mapping |

---

## 2. Sheet Inventory

### 2.1 `SGM Data-6-14 Jul 2026.xlsx` (SRC-SGM-TELEM)
- **`Sheet`** (26,402 rows × 29 columns): Detailed operational records. Each row represents a telemetry push packet received by the Head-End System (HES) from a physical smart gas meter.

### 2.2 `Daily_SGM-HES Communication_Report.xlsx` (SRC-HES-COMM)
- **`Dashboard_Data`** (131 data rows × 28 columns): Daily aggregated communication counts, fleet status, tamper event tallies, and threshold breaches per calendar date.
- **`Dailly SGM Report`** (265 rows × 30 columns): Daily operational report layout containing daily counts followed by meter-level exception callouts (e.g., `25000309[₹67.70]`).
- **`Sheet2` [Command Monitoring]** (316 data rows × 7 columns): Log of remote HES commands dispatched to meters (e.g., `Add Balance`, `Mod Balance`, `Set E-Credit Threshold`) with execution outcomes (`Delivered & Executed`, `Completed`, `Aborted`).
- **`Instalation dates`** (32 data rows × 7 columns): Fleet registry containing installation date, customer ID, meter ID, customer name, and contract account.
- **`Pivot Charts`** & **`Dashboard`**: Reference pivot summaries and visual layouts.

### 2.3 `SGM_Registration.xlsx` (SRC-REG-MAP)
- **`Sheet`** (37 data rows × 3 columns): Physical meter registration ledger showing `CustomerID`, `Meter Number`, and `Replaced Meter`.

---

## 3. Column Inventory & Source Datatypes

### 3.1 Detailed Telemetry (`SGM Data-6-14 Jul 2026.xlsx`)

| Col # | Exact Column Header | Inferred Type | Domain Role | Non-Null % | Distinct Values / Range |
| :---: | :--- | :--- | :--- | :---: | :--- |
| 1 | `Meter ID` | String | Entity Primary Key | 100% | 155 unique meter IDs (e.g., `24000143`, `25000424`) |
| 2 | `Date Rx` | Date | HES Packet Arrival Date | 100% | `2026-07-07` to `2026-07-14` |
| 3 | `TimeRx` | Time / String | HES Packet Arrival Time | 100% | `00:00:00` to `23:59:59` |
| 4 | `Date` | Date / String | Internal Meter Timestamp (Date) | 100% | Meter RTC Date |
| 5 | `Time` | Time / String | Internal Meter Timestamp (Time) | 100% | Meter RTC Time |
| 6 | `Record No` | Numeric / String | Sequential Record Counter | 100% | `00001` to `10999` |
| 7 | `Gas Consumption (m3)` | Numeric | Incremental Volume in Interval | 100% | Min `0.000`, Max `0.220`, Mean `0.00572` |
| 8 | `Total Consumption (m3)` | Numeric | Cumulative Meter Register Reading | 100% | Min `0.000`, Max `43.682` |
| 9 | `Account Balance (₹)` | Numeric | Customer Account Balance | 100% | Min `-0.98`, Max `25000.00`, Median `2000.00` |
| 10 | `E-Balance (₹)` | Numeric | Emergency Credit / Reserve Balance | 100% | Min `0.00`, Max `1000.00` |
| 11 | `SOV Status` | Categorical | Shut-Off Valve Physical Position | 100% | `SOV Open` (19,222), `SOV Close` (4,392), `SOV Not Present` (2,548), `SOV Stuck` (231), `Unknown` (9) |
| 12 | `Battery Voltage (V)` | Numeric | Primary Cell Voltage | 100% | Min `0.000` V, Max `7.498` V, Mean `3.559` V |
| 13 | `Magnet Tamper` | Integer Flag | Magnetic Interference Event Flag | 100% | `0` (Normal), `1` (Tamper active/logged) |
| 14 | `Case Tamper` | Integer Flag | Enclosure / Enclosure Breach Flag | 100% | `0` (Normal), `1` (Tamper active/logged) |
| 15 | `Battery Remove Tamper` | Integer Flag | Power Disconnection Tamper Flag | 100% | `0` (Normal: 25,782), `1` (Tamper: 458), `2` (162) |
| 16 | `Excessive Gas Flow` | Integer Flag | Flow Exceedance Safety Event | 100% | `0` (Normal), `1` (Exceeded flow) |
| 17 | `Excessive Push Key Usage Tamper`| Integer Flag | User Interface / Keypad Tamper | 100% | `0` (Normal), `1` (Excessive key presses) |
| 18 | `SOV Tamper` | Integer Flag | Valve Actuator Tamper Flag | 100% | `0` (Normal), `1` (Valve tampered) |
| 19 | `Unmounted Tamper` | Integer Flag | Meter Dislodged / Tilt Flag | 100% | `0` (Normal), `1` (Unmounted) |
| 20 | `Invalid User Login Tamper` | Integer Flag | Unauthorized Optical/Keypad Login | 100% | `0` (Normal), `1` (Invalid login attempt) |
| 21 | `NB-IoT Module Error` | Categorical | Cellular Modem Diagnostic Code | 100% | `0` (No error), `97`, `99` (Modem exception codes) |
| 22 | `Tariff (₹ / MMBTU)` | Numeric | Contract Energy Rate | 100% | Min `0.00`, Max `1427.72` |
| 23 | `NB-IoT RSSI` | Numeric | Cellular Received Signal Strength | 100% | Raw range `0` to `112` (0 represents unmeasured/loss) |
| 24 | `Continuous Consumption (Hrs)`| Numeric | Uninterrupted Gas Flow Duration | 100% | Min `0`, Max `24` |
| 25 | `MWT (Secs)` | Numeric | Meter Wakeup Time / Window | 100% | e.g. `2` seconds |
| 26 | `Meter Internal Temperature (°C)` | Numeric | Onboard Enclosure Temperature | 100% | Min `0` °C, Max `215` °C, Normal range `25`–`38` °C |
| 27 | `Gas Calorific Value (Kcal/SCM)`| Numeric | Gas Gross Heating Value | 100% | `8000.0`, `9310.9`, `10000.0` |
| 28 | `Tarrif Name` | Categorical | Commercial Customer Rate Plan | 100% | `Standard` (13,993), `Undefined` (12,409) |
| 29 | `Checksum` | Categorical | Packet Integrity Verification | 100% | `Valid` (100%) |

---

## 4. Domain Glossary

- **HES (Head-End System):** Central utility server that receives incoming packet telemetry and issues commands.
- **Reporting Date:** The calendar date selected by the operator for dashboard analysis (defaults to the maximum Date Rx).
- **Date Rx / TimeRx:** The timestamp when a telemetry frame arrived at the HES.
- **Latest Received Telemetry:** The newest record per unique `Meter ID` ordered by `(Date Rx DESC, TimeRx DESC, Record No DESC)`.
- **Communicating Meter:** An entity explicitly confirmed by the HES communication layer as having successfully exchanged communication on the target reporting date.
- **Active / Reporting Meter:** A derived measure representing unique meter IDs with at least one telemetry record on a given `Date Rx`. (Not synonymous with fleet communication status unless verified by HES communication report).
- **Installed Fleet:** The total population of provisioned smart gas meters. Derived from the installation ledger or HES communication report (`Installed` column).
- **SOV (Shut-Off Valve):** The internal motorized valve inside the smart meter that permits or halts gas delivery.
- **E-Balance:** Emergency credit balance extended to the customer when main balance drops near zero, preventing abrupt shutoff.
- **Tamper Event:** Physical or electronic security alerts triggered by internal sensors (magnet, optical, casing, battery removal).
- **Delivered & Executed:** A remote command confirmed received and acted upon by the target meter.

---

## 5. Source-of-Truth Matrix

Each operational metric is rigorously categorized by evidence status:

| Business Question | Metric Name | Source Workbook | Source Sheet | Source Field(s) | Evidence Status | Calculation Rule | Unit | Entity & Time Basis |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **How many meters are installed?** | Installed Meters | `Daily_SGM-HES...` OR `Instalation dates` | `Dashboard_Data` / `Instalation dates` | `Installed` OR count of `Meter ID` | **DIRECTLY SUPPORTED** | Latest date `Installed` cell, or distinct count of `Meter ID` in registry | Count | Fleet-level on reporting date |
| **How many meters are communicating?** | Communicating Meters | `Daily_SGM-HES...` | `Dashboard_Data` | `Comm.` | **DIRECTLY SUPPORTED** | Value of `Comm.` column for selected date | Count | Fleet-level on reporting date |
| **How many meters are non-communicating?** | Non-Communicating Meters | `Daily_SGM-HES...` | `Dashboard_Data` | `NonComm.` | **DIRECTLY SUPPORTED** | Value of `NonComm.` column for selected date | Count | Fleet-level on reporting date |
| **What is communication percentage?** | Communication % | `Daily_SGM-HES...` | `Dashboard_Data` | `Comm.%` | **DIRECTLY SUPPORTED** | `(Comm. / Installed) * 100` or direct column value | % | Fleet-level on reporting date |
| **How many meters reported telemetry today?** | Active Reporting Meters | `SGM Data-6-14 Jul...` | `Sheet` | `Meter ID`, `Date Rx` | **DERIVED** | `COUNT(DISTINCT Meter ID)` where `Date Rx = Selected Date` | Count | Per-day active telemetry population |
| **How many meters have low battery?** | Low Battery Meters | `SGM Data-6-14 Jul...` | `Sheet` | `Battery Voltage (V)`, `Meter ID` | **DERIVED** (Confirmed threshold) | `COUNT(DISTINCT Meter ID)` where latest record has `0 < Battery Voltage (V) < 3.55` | Count | Latest record per meter |
| **How many meters have dead/zero battery?** | Battery Disconnected / Zero | `SGM Data-6-14 Jul...` | `Sheet` | `Battery Voltage (V)` | **DERIVED** | `COUNT(DISTINCT Meter ID)` where latest record has `Battery Voltage (V) == 0` | Count | Latest record per meter |
| **How many meters have weak/no signal?** | Low / No Signal Meters | `SGM Data-6-14 Jul...` | `Sheet` | `NB-IoT RSSI`, `Meter ID` | **DERIVED** (Confirmed threshold) | `COUNT(DISTINCT Meter ID)` where latest record has `NB-IoT RSSI == 0` (or `≤ -90 dBm` if signed) | Count | Latest record per meter |
| **How many meters have abnormal temperature?** | High Temperature Meters | `SGM Data-6-14 Jul...` | `Sheet` | `Meter Internal Temperature (°C)` | **DERIVED** (Confirmed threshold) | `COUNT(DISTINCT Meter ID)` where latest record has `Meter Internal Temperature > 40°C` | Count | Latest record per meter |
| **How many meters have SOV issues?** | SOV Stuck / Disconnected | `SGM Data-6-14 Jul...` | `Sheet` | `SOV Status`, `Meter ID` | **DERIVED** | `COUNT(DISTINCT Meter ID)` where latest record has `SOV Status IN ('SOV Stuck', 'SOV Not Present')` | Count | Latest record per meter |
| **How many meters have low account balance?** | Low Account Balance | `SGM Data-6-14 Jul...` | `Sheet` | `Account Balance (₹)`, `Meter ID` | **DERIVED** (Confirmed threshold) | `COUNT(DISTINCT Meter ID)` where latest record has `Account Balance (₹) < 100.00` | Count | Latest record per meter |
| **How many meters are running on E-Balance?** | E-Balance Active Meters | `SGM Data-6-14 Jul...` | `Sheet` | `E-Balance (₹)`, `Account Balance (₹)` | **DERIVED** (Confirmed threshold) | `COUNT(DISTINCT Meter ID)` where latest record has `E-Balance (₹) < 250.00` and `Account Balance <= 0` | Count | Latest record per meter |
| **How much gas was consumed?** | Total Gas Consumption | `SGM Data-6-14 Jul...` | `Sheet` | `Gas Consumption (m3)` | **DIRECTLY SUPPORTED** | `SUM(Gas Consumption (m3))` across filtered range | m³ | Aggregated volume over period |
| **Which meters consume the most gas?** | Top N Meters by Consumption | `SGM Data-6-14 Jul...` | `Sheet` | `Meter ID`, `Gas Consumption (m3)` | **DERIVED** | `SUM(Gas Consumption (m3))` grouped by `Meter ID`, ordered DESC, Top 10 | m³ | Per-meter aggregation |
| **How many meters have zero consumption?** | Zero Consumption Fleet | `SGM Data-6-14 Jul...` | `Sheet` | `Gas Consumption (m3)`, `Meter ID` | **DERIVED** | `COUNT(DISTINCT Meter ID)` where total consumption in period == 0 | Count | Per-meter period aggregation |
| **How many tamper events occurred?** | Total Tamper Events | `SGM Data-6-14 Jul...` | `Sheet` | Cols 13-20 | **DERIVED** | Sum of all positive flag occurrences across tamper columns | Count | Total event count over period |
| **How many meters are affected by tampers?** | Unique Tampered Meters | `SGM Data-6-14 Jul...` | `Sheet` | Cols 13-20, `Meter ID` | **DERIVED** | `COUNT(DISTINCT Meter ID)` having at least one positive tamper flag in period | Count | Distinct affected meters |
| **What commands were executed/completed?** | Command Outcome Counts | `Daily_SGM-HES...` | `Sheet2` | `Status`, `Event Name` | **DIRECTLY SUPPORTED** | Group by `Status` (`Delivered & Executed`, `Completed`, `Aborted`) | Count | Total commands in log |
| **How many meters were replaced?** | Replaced Meter Count | `SGM_Registration...` | `Sheet` | `Replaced Meter` | **DIRECTLY SUPPORTED** | Count of rows where `Replaced Meter` is not null/empty | Count | Physical replacement records |
| **What is customer revenue?** | Revenue (₹) | Prototype formula | Prototype script | `Gas Consumption * GCV * factor * Tariff` | **REFERENCE / PROTOTYPE ONLY** | Do NOT display as authoritative without utility contract sign-off | ₹ | Unverified financial metric |

---

## 6. Official Threshold Definitions

Derived from explicit column qualifiers in `Daily_SGM-HES Communication_Report.xlsx` (`Dashboard_Data` sheet):

1. **Low Battery Threshold:**
   - **Official Rule:** `Battery Voltage (V) < 3.55 V` (explicit in HES header `Battery Low (<3.55 V)`).
   - **Severe/Critical Battery:** `Battery Voltage (V) < 3.30 V` (historical shutdown threshold).
   - **Disconnected/Dead Cell:** `Battery Voltage (V) == 0.00 V`.
2. **Low Signal Threshold:**
   - **Official Rule:** `NB-IoT RSSI ≤ -90 dBm` (or `NB-IoT RSSI == 0` for raw unmeasured/unconnected state).
3. **High Internal Temperature:**
   - **Official Rule:** `Meter Internal Temperature (°C) > 40 °C` (explicit in HES header `High Internal Temp (>40 °C)`).
4. **Low Account Balance:**
   - **Official Rule:** `Account Balance (₹) < ₹100.00` (explicit in HES header `Low Account Balance (<₹100)`).
5. **Emergency Balance Active:**
   - **Official Rule:** `E-Balance (₹) < ₹250.00` (explicit in HES header `Meters Running on E Balance (<₹250)`).
6. **High Consumption Event:**
   - **Official Rule:** `Gas Consumption (m3) > 0.01 m3` in a single interval (explicit in HES header `Gas Consumption (>0.01 m3)`).

---

## 7. Time Semantics & Operational Rules

1. **Reporting Date Principle:**
   - Operational dashboards display results relative to a **Selected Reporting Date**.
   - Defaults to `MAX(Date Rx)` in the dataset.
   - For `SGM Data-6-14 Jul 2026.xlsx`, the latest available date is **2026-07-14**.
   - **Rule:** Never use the word "Today" for historical data. Use:
     - *"Selected Reporting Date: Jul 14, 2026"*
     - *"Latest Available Telemetry: Jul 14, 2026 12:27:45"*
2. **Active vs Communicating:**
   - On `2026-07-14`, exactly **144 unique meters** reported telemetry in `SGM Data-6-14 Jul 2026.xlsx`.
   - **Rule:** This must be labeled:
     *"144 Active Reporting Meters (92.9% of 155 fleet meters)"*
     and NOT *"144 Communicating Meters"*, because the telemetry sheet does not contain the HES carrier ping logs.
   - When `Daily_SGM-HES Communication_Report.xlsx` is uploaded, the explicit `Comm.` column (e.g., 32 of 32 = 100%) MUST be displayed as *"Communicating Meters"*.

---

## 8. Entity Semantics & Disambiguation

- **Meter ID:** Canonical identifier for a physical gas meter (8-digit string, e.g. `24000143`, `25000424`).
- **Customer ID:** Canonical identifier for a utility billing account (10-digit string, e.g. `1000039476`).
- **Record Count vs Meter Count vs Event Count:**
  - `Total Records (26,402)`: Total telemetry packets received.
  - `Unique Meters (155)`: Total distinct physical devices observed.
  - `Affected Meters`: Count of distinct meter IDs meeting a failure/tamper condition.
  - `Event Count`: Total occurrences of a flag across rows (one meter may log 20 events).
  - **Rule:** Every metric card and chart subtitle must state its population basis (Records vs Meters vs Events).

---

## 9. Cross-Sheet Relationship Definitions

1. **Telemetry to Installation Ledger:**
   - Key: `Meter ID` (exact string match).
   - Cardinality: N:1 (many telemetry rows map to one installation record).
   - Missing Match: If a meter exists in telemetry but not in installation, display `Customer: Unregistered`.
2. **Meter to Replacement Ledger:**
   - Key: `Meter Number` (new meter) and `Replaced Meter` (old meter).
   - Cardinality: 1:1 replacement mapping.
3. **Telemetry to Command Log:**
   - Key: `Meter ID`.
   - Cardinality: 1:N (a meter may receive multiple remote commands).

---

## 10. Dashboard Information Architecture (10 Sections)

### Section 1: Fleet & Communication Status
- **KPI 1: Installed Fleet** (`155` from telemetry / `32` in pilot HES). Subtitle: *Total provisioned smart gas meters.*
- **KPI 2: Reporting Meters (Latest Date)** (`144 / 155` - 92.9%). Subtitle: *Meters with telemetry received on latest reporting date.*
- **KPI 3: Non-Reporting Meters** (`11` meters). Subtitle: *Meters with no packet received on selected date.*
- **KPI 4: Reporting Rate Trend** Line chart of active reporting meter percentage by `Date Rx`.

### Section 2: Meter Health & Connectivity Diagnostics
- **KPI 1: Low Battery (<3.55V)** (`47` meters on latest record). Subtitle: *Meters requiring battery maintenance.*
- **KPI 2: Zero Battery / Unpowered** (`1` meter on latest record). Subtitle: *Meters reporting 0.0V cell voltage.*
- **KPI 3: Weak / Loss of Signal** (`93` meters reporting RSSI=0). Subtitle: *Meters with unrecorded or lost RF signal.*
- **KPI 4: High Temperature (>40°C)** (`2` meters on latest record). Subtitle: *Internal meter temperature above normal threshold.*
- **Visuals:**
  - Battery Voltage Distribution (Histogram with bins: `0–3.3V`, `3.3–3.55V`, `3.55–3.65V`, `>3.65V`).
  - Signal Strength Distribution (RSSI breakdown).
  - Internal Temperature Distribution (Histogram).
  - Health Issues by Category (Column chart).

### Section 3: Consumption & Usage Patterns
- **KPI 1: Total Gas Consumed** (`151.027 m³`). Subtitle: *Cumulative volume across observed period.*
- **KPI 2: Average Daily Consumption** (`0.00572 m³ / interval`).
- **KPI 3: Zero Consumption Meters** (`7` meters with 0 consumption across entire 8-day window).
- **KPI 4: Peak Hourly Consumption** (`0.220 m³`).
- **Visuals:**
  - Daily Gas Consumption Trend (Line chart of daily sum of `Gas Consumption (m3)`).
  - Top 10 High-Consumption Meters (Horizontal bar chart).
  - Gas Consumption Volume Distribution (Histogram).

### Section 4: Commercial, Balance & Tariff Breakdown
- **KPI 1: Low Account Balance (<₹100)** (`18` meters on latest record). Subtitle: *Customers requiring recharge notice.*
- **KPI 2: Active on E-Balance (<₹250)** (`64` meters on latest record). Subtitle: *Meters utilizing emergency credit.*
- **KPI 3: Negative / Overdrawn Balance** (`2` meters with Balance < 0).
- **Visuals:**
  - Account Balance Distribution (Histogram of balances).
  - E-Balance Distribution (Histogram).
  - Tariff Plan Breakdown (`Standard` vs `Undefined` Donut chart).
  - Gas Consumption by Tariff Plan (Bar chart).

### Section 5: Shut-Off Valve (SOV) Operational Status
- **KPI 1: SOV Open** (`114` meters on latest status - 73.5%).
- **KPI 2: SOV Closed** (`21` meters on latest status - 13.5%).
- **KPI 3: SOV Stuck / Failure** (`2` meters: `24000109`, `25000309`). High Priority!
- **KPI 4: SOV Not Present / Bypass** (`17` meters).
- **Visuals:**
  - SOV Status Distribution (Donut / Bar chart).
  - SOV Status Over Time (Stacked area / bar trend).
  - SOV Stuck Affected Meter Table.

### Section 6: Tamper & Security Incident Monitoring
- **KPI 1: Total Tamper Events** (Sum of all tamper flags in period).
- **KPI 2: Unique Meters Affected** (Distinct meters with at least 1 tamper event).
- **KPI 3: Battery Removal Alerts** (`458` records, `12` distinct meters).
- **KPI 4: Case / Optical Alerts** (`0` magnet, `0` case in this period).
- **Visuals:**
  - Tamper Incidents by Type (Bar chart: Battery Removal, Excessive Flow, Unmounted, etc.).
  - Tamper Event Trend by Date (Line chart).
  - Top Tamper-Affected Meters (Bar chart).

### Section 7: Command Monitoring & Execution (HES Datasets)
- **KPI 1: Commands Issued** (Total command rows).
- **KPI 2: Delivered & Executed** (Success count and %).
- **KPI 3: Completed** (Direct completion count).
- **KPI 4: Aborted / Failed** (Failure count).
- **Visuals:**
  - Command Outcomes Breakdown (Donut chart).
  - Command Types Breakdown (`Add Balance`, `Mod Balance`, `Set E-Credit Threshold`).
  - Command Execution Log Table (Paginated).

### Section 8: Meter-Level Exceptions & Attention Required
A central operational drill-down table highlighting meters that have active flags:
- Columns: `Meter ID`, `Latest Date Rx`, `SOV Status`, `Battery (V)`, `RSSI`, `Temp (°C)`, `Account Balance (₹)`, `E-Balance (₹)`, `Tamper Flags`, `Action Needed`.
- Filters:
  - `[ All Attention ]`
  - `[ SOV Stuck (2) ]`
  - `[ Low Battery (47) ]`
  - `[ Low Balance (18) ]`
  - `[ Tampers Logged ]`
  - `[ Inactive / Missing ]`

### Section 9: Registration & Fleet Composition
- Visuals:
  - Customer Registration vs Unregistered Meters.
  - Replaced Meter Mapping Table (`CustomerID`, `Meter Number`, `Replaced Meter`).

### Section 10: Data Coverage & Integrity
- Metadata cards: Total Records (`26,402`), Observed Window (`Jul 7 – Jul 14, 2026`), Checksum Validity (`100% Valid`), Completeness (`99%`).

---

## 11. Generic Dataset vs SGM Operational Mode Rules

The platform automatically classifies incoming datasets:

```mermaid
graph TD
    Upload[Incoming Upload CSV/XLSX] --> Detect{Inspect Columns & Sheets}
    Detect -->|Contains 'Meter ID' AND 'Gas Consumption'| SGM_Mode[Activate SGM Operational Dashboard]
    Detect -->|Contains 'Installed' AND 'Comm.' AND 'NonComm.'| HES_Mode[Activate HES Fleet Communication Dashboard]
    Detect -->|Contains 'CustomerID' AND 'Replaced Meter'| REG_Mode[Activate Meter Registration View]
    Detect -->|Arbitrary Schema e.g. Airline, Retail| Generic_Mode[Activate Generic Analytics Mode]
```

- **SGM Operational Mode Trigger:**
  A sheet contains `Meter ID` (or `meter_id`) AND at least three of: `Gas Consumption`, `SOV Status`, `Battery Voltage`, `Account Balance`, `E-Balance`, `Date Rx`.
- **Generic Fallback:**
  If the criteria are not met, the application seamlessly uses the existing universal exploratory engine (distributions, trends, relationships, data quality).

---

## 12. Verification & Validation Rules

1. **Zero Mocks / Real Computations:**
   Every KPI and visual must be computed dynamically by server-side aggregators from the parsed dataset storage.
2. **Bounds & Safety:**
   Server-side endpoints must bound response sizes (`$limit`, `$group`, Top-10) to ensure instant rendering without transferring 26,000+ rows to the browser client.
3. **Exports Consistency:**
   PDF, XLSX, CSV, and Summary CSV must reuse the exact same operational domain metrics and sections.

---
*End of Specification — Prepared for Implementation Execution.*
