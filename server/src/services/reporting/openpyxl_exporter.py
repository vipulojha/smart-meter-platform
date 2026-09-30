"""
OpenPyXL Native Excel Chart Generator for Smart Meter Analytics Platform
Generates authentic native Excel chart objects (Line, Bar/Column, Pie, Scatter)
embedded into the primary 'Dashboard' sheet and linked to supporting data sheets.
"""

import sys
import json
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.chart import (
    LineChart,
    BarChart,
    PieChart,
    ScatterChart,
    Reference,
    Series,
)

def create_native_workbook(data):
    wb = openpyxl.Workbook()
    
    # Primary Sheet: Dashboard
    ws_dash = wb.active
    ws_dash.title = "Dashboard"
    ws_dash.views.sheetView[0].showGridLines = True
    
    report = data.get("report", {})
    dataset = report.get("dataset", {})
    visuals = report.get("visuals", [])
    sheet_name = report.get("sheetName", "Default")
    
    # Styles
    title_font = Font(name="Segoe UI", size=16, bold=True, color="1E3A8A")
    subtitle_font = Font(name="Segoe UI", size=11, bold=True, color="3B82F6")
    section_font = Font(name="Segoe UI", size=13, bold=True, color="0F172A")
    header_fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
    kpi_fill = PatternFill(start_color="EFF6FF", end_color="EFF6FF", fill_type="solid")
    bold_font = Font(name="Segoe UI", size=10, bold=True)
    regular_font = Font(name="Segoe UI", size=10)
    muted_font = Font(name="Segoe UI", size=9, color="64748B", italic=True)
    thin_border = Border(
        left=Side(style="thin", color="E2E8F0"),
        right=Side(style="thin", color="E2E8F0"),
        top=Side(style="thin", color="E2E8F0"),
        bottom=Side(style="thin", color="E2E8F0"),
    )
    
    # 1. Header Banner
    ws_dash["B2"] = "Smart Meter Analytics Platform"
    ws_dash["B2"].font = title_font
    ws_dash["B3"] = "Analytical Dashboard — Native Visualization Report"
    ws_dash["B3"].font = subtitle_font
    
    # 2. Report Information Block
    info_rows = [
        ("Dataset", dataset.get("originalName", "N/A")),
        ("Sheet", sheet_name),
        ("Total Rows", dataset.get("rowCount", 0)),
        ("Total Columns", dataset.get("columnCount", 0)),
        ("Date Range", report.get("dateRange") or "N/A"),
        ("Quality Score", f"{report.get('qualityScore')}%" if report.get("qualityScore") is not None else "N/A"),
    ]
    
    ws_dash["B5"] = "Report Information"
    ws_dash["B5"].font = Font(name="Segoe UI", size=11, bold=True, color="0F172A")
    
    for idx, (label, val) in enumerate(info_rows):
        r = 6 + idx
        ws_dash[f"B{r}"] = label
        ws_dash[f"B{r}"].font = bold_font
        ws_dash[f"B{r}"].fill = header_fill
        ws_dash[f"B{r}"].border = thin_border
        
        ws_dash[f"C{r}"] = val
        ws_dash[f"C{r}"].font = regular_font
        ws_dash[f"C{r}"].border = thin_border
        if isinstance(val, (int, float)):
            ws_dash[f"C{r}"].number_format = "#,##0"

    current_dash_row = 14

    # 2.5 Operational Observed Fleet Summary (if domainMode is SGM)
    op = report.get("operationalSummary")
    if op:
        ws_dash[f"B{current_dash_row}"] = "Smart Meter Operational Observed Fleet Summary"
        ws_dash[f"B{current_dash_row}"].font = section_font
        current_dash_row += 1
        
        ws_dash[f"B{current_dash_row}"] = "Metric"
        ws_dash[f"C{current_dash_row}"] = "Value"
        ws_dash[f"D{current_dash_row}"] = "Unit"
        ws_dash[f"E{current_dash_row}"] = "Detail"
        for col_letter in ["B", "C", "D", "E"]:
            ws_dash[f"{col_letter}{current_dash_row}"].font = bold_font
            ws_dash[f"{col_letter}{current_dash_row}"].fill = header_fill
            ws_dash[f"{col_letter}{current_dash_row}"].border = thin_border
        current_dash_row += 1
        
        # Thresholds are supplied by the server. Labels are only rendered when a
        # threshold was actually published, so no rule is invented here.
        thresholds = op.get("thresholds") or {}
        low_battery_v = thresholds.get("LOW_BATTERY_V")
        low_balance = thresholds.get("LOW_ACCOUNT_BALANCE_INR")
        e_balance = thresholds.get("E_BALANCE_ACTIVE_INR")

        fleet_metrics = [
            ("Observed Meters", op.get("observedMeters", 0), "meters", "Distinct meters that sent at least one telemetry record in the observed period. Not the installed fleet."),
            ("Active Reporting Observed Meters", op.get("activeReportingMeters", 0), "meters", f"Observed meters reporting on latest available date ({op.get('reportingDate', 'N/A')})"),
            ("Observed Reporting Rate", f"{op.get('activeReportingPercentage', 0)}%", "%", "Share of the observed population reporting on the latest available date"),
        ]
        if low_battery_v is not None:
            fleet_metrics.append((
                f"Low Battery (< {low_battery_v}V)",
                op.get("lowBatteryCount", 0),
                "meters",
                f"Latest battery voltage below {low_battery_v} V",
            ))
        if low_balance is not None:
            fleet_metrics.append((
                f"Low Account Balance (< Rs {low_balance})",
                op.get("lowBalanceCount", 0),
                "meters",
                f"Latest account balance below Rs {low_balance}",
            ))
        if e_balance is not None:
            fleet_metrics.append((
                f"Active E-Balance (< Rs {e_balance})",
                op.get("eBalanceCount", 0),
                "meters",
                f"Latest E-Balance below Rs {e_balance}",
            ))
        fleet_metrics.extend([
            ("SOV Stuck Meters", op.get("sovStuckCount", 0), "meters", "Latest valve status is SOV Stuck"),
            ("SOV Status Unrecognized", op.get("sovUnknownCount", 0), "meters", "Latest SOV status outside the verified set of states"),
            ("Unmeasured Signal Meters", op.get("unmeasuredSignalCount", 0), "meters", "Latest RSSI raw reading is the zero placeholder (no measurement recorded)"),
            ("Tamper-Affected Meters", op.get("tamperAlertMetersCount", 0), "meters", "Meters with at least one non-zero tamper indicator"),
            ("Tamper Indicator Rows", op.get("tamperIndicatorRowCount", 0), "rows", "Records carrying a non-zero tamper indicator. Counter semantics unresolved; not a verified event count."),
        ])
        for title, val, unit, detail in fleet_metrics:
            ws_dash[f"B{current_dash_row}"] = title
            ws_dash[f"B{current_dash_row}"].font = bold_font
            ws_dash[f"B{current_dash_row}"].border = thin_border
            ws_dash[f"C{current_dash_row}"] = val
            ws_dash[f"C{current_dash_row}"].font = bold_font
            ws_dash[f"C{current_dash_row}"].border = thin_border
            ws_dash[f"D{current_dash_row}"] = unit
            ws_dash[f"D{current_dash_row}"].font = regular_font
            ws_dash[f"D{current_dash_row}"].border = thin_border
            ws_dash[f"E{current_dash_row}"] = detail
            ws_dash[f"E{current_dash_row}"].font = muted_font
            ws_dash[f"E{current_dash_row}"].border = thin_border
            current_dash_row += 1
        current_dash_row += 1

    # 3. KPI Summary Cards
    kpis = [v for v in visuals if v.get("definition", {}).get("type") == "kpi"]
    if kpis:
        ws_dash[f"B{current_dash_row}"] = "Key Performance Indicators"
        ws_dash[f"B{current_dash_row}"].font = section_font
        current_dash_row += 1
        
        ws_dash[f"B{current_dash_row}"] = "Metric"
        ws_dash[f"C{current_dash_row}"] = "Value"
        ws_dash[f"D{current_dash_row}"] = "Aggregation"
        ws_dash[f"E{current_dash_row}"] = "Field"
        for col_letter in ["B", "C", "D", "E"]:
            ws_dash[f"{col_letter}{current_dash_row}"].font = bold_font
            ws_dash[f"{col_letter}{current_dash_row}"].fill = header_fill
            ws_dash[f"{col_letter}{current_dash_row}"].border = thin_border
        current_dash_row += 1

        for kpi in kpis:
            defn = kpi.get("definition", {})
            res = kpi.get("result", {})
            val = res.get("data", [{}])[0].get("value", 0) if res.get("data") else 0
            
            ws_dash[f"B{current_dash_row}"] = defn.get("title", "KPI")
            ws_dash[f"B{current_dash_row}"].font = bold_font
            ws_dash[f"B{current_dash_row}"].border = thin_border
            
            cell_val = ws_dash[f"C{current_dash_row}"]
            cell_val.value = val
            cell_val.font = Font(name="Segoe UI", size=11, bold=True, color="1E40AF")
            cell_val.border = thin_border
            if isinstance(val, (int, float)):
                cell_val.number_format = "#,##0.00" if isinstance(val, float) else "#,##0"
                
            ws_dash[f"D{current_dash_row}"] = defn.get("aggregation", "N/A")
            ws_dash[f"D{current_dash_row}"].font = regular_font
            ws_dash[f"D{current_dash_row}"].border = thin_border
            
            ws_dash[f"E{current_dash_row}"] = defn.get("yField") or defn.get("xField") or "N/A"
            ws_dash[f"E{current_dash_row}"].font = regular_font
            ws_dash[f"E{current_dash_row}"].border = thin_border
            
            current_dash_row += 1
        current_dash_row += 2

    # Group visuals by section
    def resolve_section(visual_defn):
        raw = visual_defn.get("section", "")
        if raw:
            s = str(raw).lower()
            if "consum" in s or "trend" in s or "usage" in s: return "consumption"
            if "health" in s or "telemetry" in s: return "health"
            if "event" in s or "status" in s: return "events"
            if "operation" in s or "financial" in s: return "operations"
            if "quality" in s or "record" in s: return "data_quality"
        text = f"{visual_defn.get('title', '')} {visual_defn.get('xField', '')} {visual_defn.get('yField', '')}".lower()
        if any(w in text for w in ["volt", "batt", "rssi", "temp", "signal"]): return "health"
        if any(w in text for w in ["status", "event", "alarm", "tamper"]): return "events"
        if any(w in text for w in ["tariff", "balance", "cost", "bill", "price"]): return "operations"
        if any(w in text for w in ["consum", "flow", "m3", "volume"]): return "consumption"
        return "data_quality"

    section_names = {
        "consumption": ("Consumption & Usage Analysis", "Consumption Data"),
        "health": ("Health & Telemetry", "Health Data"),
        "events": ("Events & Status", "Events Data"),
        "operations": ("Operations & Financial", "Operations Data"),
        "data_quality": ("Data Quality & Records", "Data Quality"),
    }

    # Supporting sheets dict: sheet_name -> { "ws": ws, "current_row": 1 }
    supporting_sheets = {}
    for sec_key, (disp_name, sheet_title) in section_names.items():
        ws_sup = wb.create_sheet(title=sheet_title)
        ws_sup.views.sheetView[0].showGridLines = True
        ws_sup["A1"] = f"{disp_name} — Analytical Supporting Data"
        ws_sup["A1"].font = Font(name="Segoe UI", size=13, bold=True, color="1E3A8A")
        ws_sup["A2"] = f"Dataset: {dataset.get('originalName', '')} | Sheet: {sheet_name}"
        ws_sup["A2"].font = muted_font
        supporting_sheets[sec_key] = {"ws": ws_sup, "current_row": 4}

    # Render Visuals into Supporting Sheets & Add Native Charts onto Dashboard
    non_kpi_visuals = [v for v in visuals if v.get("definition", {}).get("type") != "kpi"]
    
    current_section = None

    for visual_item in non_kpi_visuals:
        defn = visual_item.get("definition", {})
        result = visual_item.get("result", {})
        raw_data = result.get("data", [])
        vtype = defn.get("type", "column")
        title = defn.get("title", "Analytical Visual")
        desc = defn.get("description", "Generated analytical visualization.")
        
        sec_key = resolve_section(defn)
        disp_name, sup_sheet_title = section_names.get(sec_key, ("Analytics", "Data"))
        sup_info = supporting_sheets[sec_key]
        ws_sup = sup_info["ws"]
        sup_start_row = sup_info["current_row"]

        # Section Header on Dashboard
        if current_section != sec_key:
            current_section = sec_key
            ws_dash[f"B{current_dash_row}"] = f"=== {disp_name.upper()} ==="
            ws_dash[f"B{current_dash_row}"].font = section_font
            current_dash_row += 1
            ws_dash[f"B{current_dash_row}"] = f"Supporting Data Sheet: '{sup_sheet_title}'"
            ws_dash[f"B{current_dash_row}"].font = muted_font
            current_dash_row += 2

        # Header in Supporting Sheet
        ws_sup[f"A{sup_start_row}"] = f"Visual: {title}"
        ws_sup[f"A{sup_start_row}"].font = Font(name="Segoe UI", size=11, bold=True, color="1E40AF")
        ws_sup[f"B{sup_start_row}"] = f"Type: {vtype} | Metric: {defn.get('yField') or defn.get('xField') or 'value'}"
        ws_sup[f"B{sup_start_row}"].font = muted_font
        sup_start_row += 1

        # Table Column Headers in Supporting Sheet
        ws_sup[f"A{sup_start_row}"] = "Category / Dimension"
        ws_sup[f"B{sup_start_row}"] = "Value"
        ws_sup[f"A{sup_start_row}"].font = bold_font
        ws_sup[f"B{sup_start_row}"].font = bold_font
        ws_sup[f"A{sup_start_row}"].fill = header_fill
        ws_sup[f"B{sup_start_row}"].fill = header_fill
        ws_sup[f"A{sup_start_row}"].border = thin_border
        ws_sup[f"B{sup_start_row}"].border = thin_border
        
        header_row = sup_start_row
        sup_start_row += 1

        # Insert Data Rows into Supporting Sheet
        num_rows = 0
        if vtype == "histogram":
            for b in raw_data[:200]:
                lbl = b.get("label") or f"{b.get('x')} - {b.get('end')}"
                val = b.get("value", 0)
                ws_sup[f"A{sup_start_row}"] = str(lbl)
                ws_sup[f"B{sup_start_row}"] = val
                ws_sup[f"A{sup_start_row}"].border = thin_border
                ws_sup[f"B{sup_start_row}"].border = thin_border
                if isinstance(val, (int, float)):
                    ws_sup[f"B{sup_start_row}"].number_format = "#,##0.00" if isinstance(val, float) else "#,##0"
                sup_start_row += 1
                num_rows += 1
        elif vtype == "scatter":
            for pt in raw_data[:200]:
                px = pt.get("x", 0)
                py = pt.get("y", 0)
                ws_sup[f"A{sup_start_row}"] = px
                ws_sup[f"B{sup_start_row}"] = py
                ws_sup[f"A{sup_start_row}"].border = thin_border
                ws_sup[f"B{sup_start_row}"].border = thin_border
                sup_start_row += 1
                num_rows += 1
        elif vtype == "table":
            # For table visuals, list key columns
            for idx, item in enumerate(raw_data[:50]):
                for col_k, col_v in list(item.items())[:5]:
                    ws_sup[f"A{sup_start_row}"] = f"Row {idx+1}: {col_k}"
                    ws_sup[f"B{sup_start_row}"] = col_v
                    ws_sup[f"A{sup_start_row}"].border = thin_border
                    ws_sup[f"B{sup_start_row}"].border = thin_border
                    sup_start_row += 1
                    num_rows += 1
        else:
            for row in raw_data[:200]:
                cat = row.get("legend") and f"{row.get('x') or row.get('label') or ''} ({row['legend']})" or (row.get("x") or row.get("label") or "")
                val = row.get("value") if row.get("value") is not None else row.get("y", 0)
                ws_sup[f"A{sup_start_row}"] = str(cat)
                ws_sup[f"B{sup_start_row}"] = val
                ws_sup[f"A{sup_start_row}"].border = thin_border
                ws_sup[f"B{sup_start_row}"].border = thin_border
                if isinstance(val, (int, float)):
                    ws_sup[f"B{sup_start_row}"].number_format = "#,##0.00" if isinstance(val, float) else "#,##0"
                sup_start_row += 1
                num_rows += 1

        sup_info["current_row"] = sup_start_row + 2

        # Visual Card Header on Dashboard
        ws_dash[f"B{current_dash_row}"] = title
        ws_dash[f"B{current_dash_row}"].font = Font(name="Segoe UI", size=11, bold=True, color="0F172A")
        current_dash_row += 1
        
        ws_dash[f"B{current_dash_row}"] = desc
        ws_dash[f"B{current_dash_row}"].font = muted_font
        current_dash_row += 1

        # CREATE NATIVE EXCEL CHART OBJECT IF DATA EXISTS
        if num_rows > 0:
            chart = None
            data_ref = Reference(ws_sup, min_col=2, min_row=header_row, max_row=header_row + num_rows)
            cats_ref = Reference(ws_sup, min_col=1, min_row=header_row + 1, max_row=header_row + num_rows)
            
            if vtype in ("line", "area"):
                chart = LineChart()
                chart.title = title
                chart.style = 13
                chart.y_axis.title = defn.get("yField") or "Value"
                chart.x_axis.title = defn.get("xField") or "Time"
                chart.add_data(data_ref, titles_from_data=True)
                chart.set_categories(cats_ref)
            elif vtype in ("bar", "column", "histogram"):
                chart = BarChart()
                chart.type = "bar" if vtype == "bar" else "col"
                chart.title = title
                chart.style = 10
                chart.y_axis.title = defn.get("yField") or "Frequency" if vtype == "histogram" else "Value"
                chart.x_axis.title = defn.get("xField") or "Category"
                chart.add_data(data_ref, titles_from_data=True)
                chart.set_categories(cats_ref)
                chart.legend = None if vtype == "histogram" else chart.legend
            elif vtype in ("pie", "donut"):
                chart = PieChart()
                chart.title = title
                chart.add_data(data_ref, titles_from_data=True)
                chart.set_categories(cats_ref)
            elif vtype == "scatter":
                chart = ScatterChart()
                chart.title = title
                chart.style = 13
                xvalues = Reference(ws_sup, min_col=1, min_row=header_row + 1, max_row=header_row + num_rows)
                yvalues = Reference(ws_sup, min_col=2, min_row=header_row + 1, max_row=header_row + num_rows)
                series = Series(yvalues, xvalues, title_from_data=False)
                chart.series.append(series)
                chart.x_axis.title = defn.get("xField") or "X"
                chart.y_axis.title = defn.get("yField") or "Y"

            if chart:
                chart.width = 16
                chart.height = 9
                ws_dash.add_chart(chart, f"B{current_dash_row}")
                current_dash_row += 18
            else:
                current_dash_row += 2
        else:
            ws_dash[f"B{current_dash_row}"] = "(No data available for chart)"
            ws_dash[f"B{current_dash_row}"].font = muted_font
            current_dash_row += 2

    # Auto-adjust column widths
    ws_dash.column_dimensions["A"].width = 4
    ws_dash.column_dimensions["B"].width = 30
    ws_dash.column_dimensions["C"].width = 25
    ws_dash.column_dimensions["D"].width = 20
    ws_dash.column_dimensions["E"].width = 20
    
    for s_info in supporting_sheets.values():
        ws = s_info["ws"]
        ws.column_dimensions["A"].width = 32
        ws.column_dimensions["B"].width = 24

    if op and op.get("exceptions"):
        ws_ex = wb.create_sheet(title="Exceptions")
        ws_ex.views.sheetView[0].showGridLines = True
        ws_ex["A1"] = "Smart Meter Operational Exceptions & Attention Required"
        ws_ex["A1"].font = section_font
        ws_ex["A2"] = (
            f"Reporting Date: {op.get('reportingDate', 'N/A')} | Observed Meters: {op.get('observedMeters', 0)}"
            f" | Meters Requiring Review: {op.get('exceptionCount', len(op.get('exceptions', [])))}"
        )
        ws_ex["A2"].font = muted_font
        
        # The RSSI column is an unsigned raw reading, so the header must not
        # claim a dBm unit. Units are written in ASCII to match the JS exporter.
        headers = ["Meter ID", "Latest Date/Time", "SOV Status", "Battery Voltage (V)", "RSSI (raw)", "Temp (degC)", "Account Balance (Rs)", "E-Balance (Rs)", "Gas (m3)", "Flagged Issues"]
        for col_idx, h in enumerate(headers, start=1):
            cell = ws_ex.cell(row=4, column=col_idx, value=h)
            cell.font = bold_font
            cell.fill = header_fill
            cell.border = thin_border
            
        for row_idx, row in enumerate(op.get("exceptions", []), start=5):
            ws_ex.cell(row=row_idx, column=1, value=str(row.get("meterId", ""))).border = thin_border
            ws_ex.cell(row=row_idx, column=2, value=str(row.get("latestDateTime", ""))).border = thin_border
            ws_ex.cell(row=row_idx, column=3, value=str(row.get("sovStatus", ""))).border = thin_border
            ws_ex.cell(row=row_idx, column=4, value=row.get("batteryVoltage")).border = thin_border
            ws_ex.cell(row=row_idx, column=5, value=row.get("rssi")).border = thin_border
            ws_ex.cell(row=row_idx, column=6, value=row.get("temperature")).border = thin_border
            ws_ex.cell(row=row_idx, column=7, value=row.get("accountBalance")).border = thin_border
            ws_ex.cell(row=row_idx, column=8, value=row.get("eBalance")).border = thin_border
            ws_ex.cell(row=row_idx, column=9, value=row.get("gasConsumption")).border = thin_border
            ws_ex.cell(row=row_idx, column=10, value="; ".join(row.get("flags", []))).border = thin_border
            
        for col in ws_ex.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            col_letter = openpyxl.utils.get_column_letter(col[0].column)
            ws_ex.column_dimensions[col_letter].width = max(max_len + 3, 14)

    return wb

def main():
    if len(sys.argv) < 3:
        print("Usage: python openpyxl_exporter.py <input_json_path> <output_xlsx_path>", file=sys.stderr)
        sys.exit(1)
        
    in_path = sys.argv[1]
    out_path = sys.argv[2]
    
    with open(in_path, "r", encoding="utf-8") as f:
        data = json.load(f)
        
    wb = create_native_workbook(data)
    wb.save(out_path)
    print("SUCCESS")

if __name__ == "__main__":
    main()
