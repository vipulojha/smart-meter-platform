"""
OpenPyXL Native Excel Chart Generator for Smart Meter Analytics Platform
Generates authentic native Excel chart objects (Line, Bar/Column, Pie, Scatter)
embedded into the primary 'Dashboard' sheet and linked to supporting data sheets.
"""

import sys
import json
import math
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.chart import (
    LineChart,
    AreaChart,
    BarChart,
    PieChart,
    DoughnutChart,
    ScatterChart,
    Reference,
    Series,
)
from openpyxl.chart.series import DataPoint
from openpyxl.chart.marker import Marker

def safe_text(value):
    """Labels are data, never spreadsheet expressions."""
    text = str(value if value is not None else "")
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text


# The numeric precision policy is shared with the JavaScript exporter, so a
# figure reads the same in the charted workbook, the plain workbook and the PDF.
DEFAULT_NUMBER_POLICY = {
    "largeValueDecimals": 2,
    "smallValueDecimals": 6,
    "scientificBelow": 1e-6,
}
NUMBER_POLICY = dict(DEFAULT_NUMBER_POLICY)


def number_format(value):
    """The spreadsheet number format for a value, per the shared policy."""
    if float(value).is_integer():
        return '#,##0'
    magnitude = abs(value)
    if magnitude < NUMBER_POLICY['scientificBelow']:
        return '0.000E+00'
    if magnitude >= 1:
        return '#,##0.' + ('#' * NUMBER_POLICY['largeValueDecimals'])
    return '#,##0.' + ('#' * NUMBER_POLICY['smallValueDecimals'])


def write_text(ws, row, col, value):
    cell = ws.cell(row, col, safe_text(value))
    cell.data_type = "s"
    return cell


def write_value(ws, row, col, value):
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        cell = ws.cell(row, col, value)
        cell.number_format = number_format(value)
        return cell
    return write_text(ws, row, col, value)


def build_operational_detail(op):
    """Fallback metric list, used only when the exporter runs standalone."""
    thresholds = op.get('thresholds') or {}
    metrics = [
        ('Observed Meters', op.get('observedMeters', 0), 'meters', 'Distinct meters that sent at least one telemetry record in the observed period. Not the installed fleet.'),
        ('Active Reporting Observed Meters', op.get('activeReportingMeters', 0), 'meters', "Observed meters reporting on latest available date (%s)" % op.get('reportingDate', 'N/A')),
        ('Observed Reporting Rate', "%s%%" % op.get('activeReportingPercentage', 0), '%', 'Share of the observed population reporting on the latest available date'),
    ]
    if thresholds.get('LOW_BATTERY_V') is not None:
        t = thresholds['LOW_BATTERY_V']
        metrics.append(('Low Battery (< %sV)' % t, op.get('lowBatteryCount', 0), 'meters', 'Latest battery voltage below %s V' % t))
    if thresholds.get('LOW_ACCOUNT_BALANCE_INR') is not None:
        t = thresholds['LOW_ACCOUNT_BALANCE_INR']
        metrics.append(('Low Account Balance (< Rs %s)' % t, op.get('lowBalanceCount', 0), 'meters', 'Latest account balance below Rs %s' % t))
    if thresholds.get('E_BALANCE_ACTIVE_INR') is not None:
        t = thresholds['E_BALANCE_ACTIVE_INR']
        metrics.append(('Active E-Balance (< Rs %s)' % t, op.get('eBalanceCount', 0), 'meters', 'Latest E-Balance below Rs %s' % t))
    metrics.extend([
        ('SOV Stuck Meters', op.get('sovStuckCount', 0), 'meters', 'Latest valve status is SOV Stuck'),
        ('SOV Status Unrecognized', op.get('sovUnknownCount', 0), 'meters', 'Latest SOV status outside the verified set of states'),
        ('Unmeasured Signal Meters', op.get('unmeasuredSignalCount', 0), 'meters', 'Latest RSSI raw reading is the zero placeholder (no measurement recorded)'),
        ('Tamper-Affected Meters', op.get('tamperAlertMetersCount', 0), 'meters', 'Distinct meters with a non-zero tamper counter on at least one record in the observed period'),
        ('Tamper Indicator Rows', op.get('tamperIndicatorRowCount', 0), 'rows', 'Records carrying a non-zero tamper indicator. Counter semantics unresolved; not a verified event count.'),
    ])
    return metrics


def create_native_workbook(data):
    global NUMBER_POLICY
    policy = dict(DEFAULT_NUMBER_POLICY)
    policy.update(data.get('numberPolicy') or {})
    NUMBER_POLICY = policy

    report = data.get('report') or {}
    presentation = report.get('presentation') or {}
    dataset = report.get('dataset') or {}
    op = report.get('operationalSummary') or {}
    wb = openpyxl.Workbook()
    ws_dash = wb.active
    ws_dash.title = 'Dashboard'
    ws_dash.sheet_view.showGridLines = False
    ws_dash.sheet_view.zoomScale = 100
    ws_dash.sheet_properties.pageSetUpPr.fitToPage = True
    ws_dash.page_setup.orientation = 'landscape'
    ws_dash.page_setup.paperSize = ws_dash.PAPERSIZE_A3
    ws_dash.page_setup.fitToWidth = 1
    ws_dash.page_setup.fitToHeight = 0
    ws_dash.page_margins.left = ws_dash.page_margins.right = .25
    ws_dash.page_margins.top = ws_dash.page_margins.bottom = .4
    ws_dash.print_options.horizontalCentered = True
    ws_dash.column_dimensions['A'].width = 3
    for col in 'BCDEFGHIJKLM':
        ws_dash.column_dimensions[col].width = 12
    ws_dash.column_dimensions['N'].width = 3

    navy, blue, teal, slate = '142B49', '004AC6', '006242', '515F74'
    muted = Font(name='Aptos', size=10, color=slate)
    muted_font = muted
    bold_font = Font(name='Aptos', size=10, bold=True, color=navy)
    section_font = Font(name='Aptos Display', size=14, bold=True, color=navy)
    header_fill = PatternFill('solid', fgColor='EAF0F7')
    thin_border = Border(bottom=Side(style='hair', color='DCE4EE'))

    def band(row, text, fill=navy, color='FFFFFF', height=30):
        ws_dash.merge_cells(start_row=row, start_column=2, end_row=row, end_column=13)
        for cells in ws_dash.iter_rows(min_row=row, max_row=row, min_col=2, max_col=13):
            for cell in cells:
                cell.fill = PatternFill('solid', fgColor=fill)
        cell = write_text(ws_dash, row, 2, text)
        cell.font = Font(name='Aptos Display', size=14, bold=True, color=color)
        cell.alignment = Alignment(vertical='center', indent=1, wrap_text=True)
        ws_dash.row_dimensions[row].height = max(height, min(75, 20 * math.ceil(len(str(text)) / 100)))

    def prose(row, text, tone=slate):
        ws_dash.merge_cells(start_row=row, start_column=2, end_row=row, end_column=13)
        cell = write_text(ws_dash, row, 2, text)
        cell.font = Font(name='Aptos', size=10, color=tone, italic=True)
        cell.alignment = Alignment(wrap_text=True, vertical='center', indent=1)
        ws_dash.row_dimensions[row].height = min(90, max(22, 16 * math.ceil(len(str(text)) / 125)))

    band(2, 'Smart Meter Analytics Platform  /  Analytical Dashboard', height=38)
    prose(3, f"Dataset: {dataset.get('originalName', 'N/A')}   •   Sheet: {report.get('sheetName', 'N/A')}   •   Rows: {dataset.get('rowCount', 0)}   •   Columns: {dataset.get('columnCount', 0)}")
    prose(4, f"Period: {report.get('dateRange') or 'N/A'}   •   Quality score: {str(report.get('qualityScore')) + '%' if report.get('qualityScore') is not None else 'N/A'}")
    band(6, 'Report Information', fill='EAF0F7', color=navy, height=26)
    row = 8
    kpis = presentation.get('kpis') or []
    tone_colors = {'neutral': ('EAF0FA', blue), 'success': ('E3F5F0', teal), 'warning': ('FFF1D9', 'B45309'), 'error': ('FDE8E8', 'B91C1C')}
    cards_per_row = 4 if len(kpis) >= 4 else min(3, len(kpis))
    for start in range(0, len(kpis), cards_per_row or 1):
        width = 12 // cards_per_row
        group = kpis[start:start + cards_per_row]
        for idx, kpi in enumerate(group):
            left = 2 + idx * width
            bg, accent = tone_colors.get(kpi.get('tone'), tone_colors['neutral'])
            for rr in range(row, row + 3):
                for cc in range(left, left + width):
                    ws_dash.cell(rr, cc).fill = PatternFill('solid', fgColor=bg)
                ws_dash.merge_cells(start_row=rr, start_column=left, end_row=rr, end_column=left + width - 1)
            label = write_text(ws_dash, row, left, kpi.get('title', ''))
            label.font = Font(name='Aptos', size=10, color=navy, bold=True)
            label.alignment = Alignment(wrap_text=True, vertical='center')
            val = write_value(ws_dash, row + 1, left, kpi.get('value'))
            val.font = Font(name='Aptos Display', size=18, color=accent, bold=True)
            val.alignment = Alignment(horizontal='left', vertical='center')
            if kpi.get('unit'):
                if val.data_type == 'n':
                    val.number_format += ' "' + str(kpi['unit']).replace('"', '')[:20] + '"'
            description = write_text(ws_dash, row + 2, left, kpi.get('description', ''))
            description.font = muted
            description.alignment = Alignment(wrap_text=True, vertical='center')
        ws_dash.row_dimensions[row].height = min(75, max(25, 14 * math.ceil(max(len(str(k.get('title', ''))) for k in group) / (width * 8))))
        ws_dash.row_dimensions[row + 1].height = 35
        ws_dash.row_dimensions[row + 2].height = min(90, max(33, 15 * math.ceil(max(len(str(k.get('description', ''))) for k in group) / (width * 8))))
        row += 4
    if presentation.get('statusNote'):
        prose(row, presentation['statusNote'], 'B45309')
        row += 1
    if presentation.get('takeaway'):
        band(row, 'Key Operational Takeaway' if op else 'Key Takeaway', fill='E3F5F0', color=navy, height=25)
        row += 1
        prose(row, presentation['takeaway'], navy)
        row += 2

    supporting = {}
    issues = list(presentation.get('issues') or [])
    used_names = {'Dashboard', 'Exceptions', 'Notes & Issues'}

    def support(section):
        key = section.get('key') or section.get('title') or 'Data'
        if key in supporting:
            return supporting[key]
        base = (''.join(c for c in str(section.get('title') or key) if c not in '[]:*?/\\')[:25] or 'Data') + ' Data'
        base = base[:31]
        name = base
        index = 2
        while name.lower() in {n.lower() for n in used_names}:
            name = f'{base[:28]} {index}'
            index += 1
        used_names.add(name)
        ws = wb.create_sheet(name)
        ws.sheet_view.showGridLines = False
        ws.column_dimensions['A'].width = 34
        for cc in 'BCDEFGHIJKLMNOP':
            ws.column_dimensions[cc].width = 22
        write_text(ws, 1, 1, section.get('title') or key).font = Font(name='Aptos', bold=True, size=15, color=navy)
        write_text(ws, 2, 1, f"Dataset: {dataset.get('originalName', 'N/A')}").font = muted
        supporting[key] = {'ws': ws, 'row': 4}
        return supporting[key]

    def render_visual(section, item, anchor_row, left, wide=False):
        defn = item.get('definition') or {}
        result = item.get('result') or {}
        title = defn.get('title') or 'Visual'
        kind = defn.get('type') or 'column'
        raw = result.get('data') or []
        if not isinstance(raw, list) or not raw:
            raise ValueError('No data available')
        if kind not in ('line', 'area', 'bar', 'column', 'pie', 'donut', 'scatter', 'histogram', 'table'):
            raise ValueError(f'Unsupported visual type: {kind}')
        if not all(isinstance(point, dict) for point in raw):
            raise ValueError('Unexpected visual data shape')
        sup = support(section)
        sws = sup['ws']
        sr = sup['row']
        write_text(sws, sr, 1, title).font = bold_font
        if defn.get('description'):
            write_text(sws, sr + 1, 1, defn['description'])
        header = sr + 2
        if kind == 'table':
            columns = list(dict.fromkeys(k for entry in raw for k in entry.keys()))
            if not columns:
                raise ValueError('Table has no columns')
            for cc, key in enumerate(columns, 1):
                write_text(sws, header, cc, key).font = bold_font
                sws.cell(header, cc).fill = header_fill
            for rr, entry in enumerate(raw, header + 1):
                for cc, key in enumerate(columns, 1):
                    write_value(sws, rr, cc, entry.get(key))
            preview_count = min(5, len(raw))
            available = 12 if wide else 6
            preview_columns = columns[:available]
            for index, name in enumerate(preview_columns):
                cc = left + index * available // len(preview_columns)
                end_col = left + (index + 1) * available // len(preview_columns) - 1
                ws_dash.merge_cells(start_row=anchor_row + 2, start_column=cc, end_row=anchor_row + 2, end_column=end_col)
                preview_header = write_text(ws_dash, anchor_row + 2, cc, name)
                preview_header.font = bold_font
                preview_header.alignment = Alignment(wrap_text=True, vertical='center')
                ws_dash.cell(anchor_row + 2, cc).fill = header_fill
            for n in range(preview_count):
                for index, name in enumerate(preview_columns):
                    cc = left + index * available // len(preview_columns)
                    end_col = left + (index + 1) * available // len(preview_columns) - 1
                    ws_dash.merge_cells(start_row=anchor_row + 3 + n, start_column=cc, end_row=anchor_row + 3 + n, end_column=end_col)
                    preview_cell = write_value(ws_dash, anchor_row + 3 + n, cc, raw[n].get(name))
                    preview_cell.alignment = Alignment(wrap_text=True, vertical='center')
            ws_dash.row_dimensions[anchor_row + 2].height = 36
            for n in range(preview_count):
                ws_dash.row_dimensions[anchor_row + 3 + n].height = 26
            note = f'Showing {preview_count} of {len(raw)} rows; full table on {sws.title}.'
            height = 9
        else:
            for cc, name in enumerate(('X' if kind == 'scatter' else 'Category', 'Y' if kind == 'scatter' else defn.get('yField') or 'Value'), 1):
                write_text(sws, header, cc, name).font = bold_font
                sws.cell(header, cc).fill = header_fill
            category_labels = []
            legends = []
            for n, entry in enumerate(raw, header + 1):
                x = entry.get('x') if kind == 'scatter' else entry.get('label') or entry.get('x')
                if kind == 'histogram':
                    x = entry.get('label') or f"{entry.get('x', '')} - {entry.get('end', '')}"
                if entry.get('legend') and kind != 'scatter':
                    legend = str(entry['legend'])
                    if legend not in legends:
                        legends.append(legend)
                if kind != 'scatter' and x not in category_labels:
                    category_labels.append(x)
                y = entry.get('y') if kind == 'scatter' else entry.get('value', entry.get('y'))
                write_value(sws, n, 1, x)
                write_value(sws, n, 2, y)
            limit = 500 if kind == 'scatter' else (12 if kind in ('pie', 'donut', 'bar', 'column', 'histogram') else 40)
            shown = min(len(raw), limit)
            if kind == 'scatter':
                chart = ScatterChart()
                chart.series.append(Series(Reference(sws, min_col=2, min_row=header + 1, max_row=header + shown), Reference(sws, min_col=1, min_row=header + 1, max_row=header + shown)))
            else:
                chart = {'line': LineChart, 'area': AreaChart, 'bar': BarChart, 'column': BarChart, 'histogram': BarChart, 'pie': PieChart, 'donut': DoughnutChart}[kind]()
                if isinstance(chart, BarChart):
                    chart.type = 'bar' if kind == 'bar' else 'col'
                if legends and kind not in ('pie', 'donut'):
                    categories = category_labels[:limit]
                    chart_header = header + len(raw) + 2
                    write_text(sws, chart_header, 1, 'Chart category')
                    for col, legend in enumerate(legends, 2):
                        write_text(sws, chart_header, col, legend)
                    # Empty cells represent missing observations, never invented zeroes.
                    lookup = {}
                    for entry in raw:
                        key = (entry.get('label') or entry.get('x'), str(entry.get('legend')))
                        lookup.setdefault(key, []).append(entry.get('value', entry.get('y')))
                    slots = [(category, occurrence) for category in categories for occurrence in range(max(len(lookup.get((category, legend), [])) for legend in legends))]
                    slots = slots[:limit]
                    for offset, (category, occurrence) in enumerate(slots, 1):
                        rr = chart_header + offset
                        write_value(sws, rr, 1, f'{category} ({occurrence + 1})' if occurrence else category)
                        for col, legend in enumerate(legends, 2):
                            values = lookup.get((category, legend), [])
                            value = values[occurrence] if occurrence < len(values) else None
                            if value is not None:
                                write_value(sws, rr, col, value)
                    chart.add_data(Reference(sws, min_col=2, max_col=len(legends) + 1, min_row=chart_header, max_row=chart_header + len(slots)), titles_from_data=True)
                    chart.set_categories(Reference(sws, min_col=1, min_row=chart_header + 1, max_row=chart_header + len(slots)))
                    shown = sum(1 for category, occurrence in slots for legend in legends if len(lookup.get((category, legend), [])) > occurrence)
                    if isinstance(chart, (LineChart, AreaChart)):
                        chart.display_blanks = 'gap'
                else:
                    chart.add_data(Reference(sws, min_col=2, min_row=header, max_row=header + shown), titles_from_data=True)
                    chart.set_categories(Reference(sws, min_col=1, min_row=header + 1, max_row=header + shown))
            chart.title = title
            chart.style = 13
            if not legends and kind not in ('pie', 'donut'):
                chart.legend = None
            if kind not in ('pie', 'donut'):
                # Native axis titles overlap ticks in some Excel versions. Keep
                # those exact field labels in a caption outside the plot instead.
                chart.x_axis.title = None
                chart.y_axis.title = None
                for axis in (chart.x_axis, chart.y_axis):
                    axis.delete = False
                    axis.tickLblPos = 'nextTo'
                    axis.numFmt = 'General'
                    axis.majorGridlines = None
                numeric_values = [entry.get('value', entry.get('y')) for entry in raw]
                numeric_values = [v for v in numeric_values if isinstance(v, (int, float)) and math.isfinite(v)]
                all_integers = all(float(v).is_integer() for v in numeric_values)
                maximum = max((abs(v) for v in numeric_values), default=0)
                chart.y_axis.numFmt = '#,##0' if all_integers else ('0.00000' if maximum < 1 else '#,##0.00')
                if all_integers and maximum <= 10:
                    chart.y_axis.majorUnit = 1
                caption = ' · '.join(filter(None, [defn.get('xLabel') or defn.get('xField'), 'Frequency' if kind == 'histogram' else defn.get('yLabel') or defn.get('yField')]))
                end_col = min(13, left + (12 if wide else 6) - 1)
                ws_dash.merge_cells(start_row=anchor_row + 2, start_column=left, end_row=anchor_row + 2, end_column=end_col)
                caption_cell = write_text(ws_dash, anchor_row + 2, left, caption)
                caption_cell.font = Font(name='Aptos', size=9, color=slate)
                caption_cell.alignment = Alignment(wrap_text=True, vertical='center')
                ws_dash.row_dimensions[anchor_row + 2].height = 24
            if kind in ('pie', 'donut'):
                chart.legend.position = 'r'
            palette = (blue, teal, slate, 'B45309', 'BA1A1A', '2563EB', '007D55')
            for index, series in enumerate(chart.series):
                try:
                    series.graphicalProperties.solidFill = palette[index % len(palette)]
                    series.graphicalProperties.line.solidFill = palette[index % len(palette)]
                except AttributeError:
                    pass
                if kind in ('pie', 'donut'):
                    series.data_points = [DataPoint(idx=n, spPr=openpyxl.chart.shapes.GraphicalProperties(solidFill=palette[n % len(palette)])) for n in range(shown)]
                if kind == 'line':
                    series.smooth = False
                if kind == 'scatter':
                    series.graphicalProperties.line.solidFill = None
                    series.graphicalProperties.line.noFill = True
                    series.marker = Marker(symbol='circle', size=4)
                    series.marker.graphicalProperties.solidFill = palette[index % len(palette)]
                    series.marker.graphicalProperties.line.solidFill = palette[index % len(palette)]
            chart.width = 26.5 if wide else 12.8
            chart.height = 8.7
            ws_dash.add_chart(chart, ws_dash.cell(anchor_row + 3, left).coordinate)
            note = f'Displaying {shown} of {len(raw)} source points (first {min(len(category_labels), limit)} categories); full data on {sws.title}.' if shown < len(raw) and legends and kind not in ('pie', 'donut') else (f'Displaying first {shown} of {len(raw)} points; full data on {sws.title}.' if shown < len(raw) else f'Full data on {sws.title}.')
            height = 22
        sup['row'] = max(header + len(raw) + 3, chart_header + len(slots) + 3) if kind != 'table' and kind != 'scatter' and legends and kind not in ('pie', 'donut') else header + len(raw) + 3
        top = write_text(ws_dash, anchor_row, left, title)
        top.font = Font(name='Aptos', size=12, bold=True, color=navy)
        end = min(13, left + (12 if wide else 6) - 1)
        ws_dash.merge_cells(start_row=anchor_row, start_column=left, end_row=anchor_row, end_column=end)
        top.alignment = Alignment(wrap_text=True, vertical='center')
        ws_dash.row_dimensions[anchor_row].height = min(52, max(26, 15 * math.ceil(len(str(title)) / (85 if wide else 40))))
        detail = write_text(ws_dash, anchor_row + 1, left, defn.get('description') or '')
        detail.font = muted
        ws_dash.merge_cells(start_row=anchor_row + 1, start_column=left, end_row=anchor_row + 1, end_column=end)
        detail.alignment = Alignment(wrap_text=True, vertical='center')
        ws_dash.row_dimensions[anchor_row + 1].height = min(60, max(30, 15 * math.ceil(len(str(defn.get('description') or '')) / (110 if wide else 55))))
        note_cell = write_text(ws_dash, anchor_row + height, left, note)
        note_cell.font = muted
        ws_dash.merge_cells(start_row=anchor_row + height, start_column=left, end_row=anchor_row + height, end_column=end)
        note_cell.alignment = Alignment(wrap_text=True, vertical='center')
        ws_dash.row_dimensions[anchor_row + height].height = min(48, max(25, 15 * math.ceil(len(note) / (110 if wide else 55))))
        return height + 2

    primary = presentation.get('primaryVisualId')
    for section in presentation.get('sections') or []:
        entries = section.get('visuals') or []
        if not entries and not section.get('takeaway') and not section.get('description'):
            continue
        band(row, section.get('title') or section.get('key') or 'Analysis')
        row += 1
        if section.get('description'):
            prose(row, section['description'])
            row += 1
        if section.get('takeaway'):
            prose(row, section['takeaway'], teal)
            row += 1
        queued = []
        def flush_queued():
            nonlocal row
            heights = []
            for idx, queued_item in enumerate(queued):
                try:
                    heights.append(render_visual(section, queued_item, row, 2 + idx * 6, len(queued) == 1))
                except Exception as exc:
                    issues.append({'title': (queued_item.get('definition') or {}).get('title') or 'Visual', 'message': str(exc)})
            if heights:
                row += max(heights)
            queued.clear()
        for item in entries:
            defn = item.get('definition') or {}
            if defn.get('type') == 'table' or (primary and (defn.get('id') == primary or item.get('id') == primary)):
                flush_queued()
                try:
                    row += render_visual(section, item, row, 2, True)
                except Exception as exc:
                    issues.append({'title': defn.get('title') or 'Visual', 'message': str(exc)})
                continue
            queued.append(item)
            if len(queued) == 2:
                flush_queued()
        flush_queued()
        row += 1

    if presentation.get('sourceNotes') or issues:
        band(row, 'SOURCES & REPORT NOTES', height=26)
        row += 1
        notes = wb.create_sheet('Notes & Issues')
        notes.sheet_view.showGridLines = False
        notes.column_dimensions['A'].width = 35
        notes.column_dimensions['B'].width = 35
        notes.column_dimensions['C'].width = 100
        notes.append(['Type', 'Title', 'Text'])
        for source in presentation.get('sourceNotes') or []:
            prose(row, f"{source.get('title', 'Source')}: {source.get('text', '')}")
            row += 1
            notes.append(['Source', safe_text(source.get('title', '')), safe_text(source.get('text', ''))])
        for issue in issues:
            prose(row, f"{issue.get('title', 'Issue')}: {issue.get('message', '')}", 'B45309')
            row += 1
            notes.append(['Issue', safe_text(issue.get('title', '')), safe_text(issue.get('message', ''))])
    ws_dash.print_area = f'B2:M{max(row, 5)}'

    if op:
        detail = wb.create_sheet('Operational Detail')
        detail.sheet_view.showGridLines = False
        detail.column_dimensions['A'].width = 39
        detail.column_dimensions['B'].width = 23
        detail.column_dimensions['C'].width = 18
        detail.column_dimensions['D'].width = 100
        detail.append(['Metric', 'Value', 'Unit', 'Detail'])
        # The metric list is supplied by the JavaScript exporter so both
        # workbooks describe the same figures in the same words.
        metrics = data.get('operationalDetail') or build_operational_detail(op)
        for title, value, unit, explanation in metrics:
            rr = detail.max_row + 1
            write_text(detail, rr, 1, title)
            write_value(detail, rr, 2, value)
            write_text(detail, rr, 3, unit)
            write_text(detail, rr, 4, explanation)

    if op and op.get("exceptions"):
        ws_ex = wb.create_sheet(title="Exceptions")
        ws_ex.views.sheetView[0].showGridLines = False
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
            write_text(ws_ex, row_idx, 1, row.get("meterId", "")).border = thin_border
            write_text(ws_ex, row_idx, 2, row.get("latestDateTime", "")).border = thin_border
            write_text(ws_ex, row_idx, 3, row.get("sovStatus", "")).border = thin_border
            # Numeric columns go through write_value so they carry the shared
            # number format and can never hold a bare spreadsheet expression.
            for col_idx, field in ((4, "batteryVoltage"), (5, "rssi"), (6, "temperature"),
                                   (7, "accountBalance"), (8, "eBalance"), (9, "gasConsumption")):
                write_value(ws_ex, row_idx, col_idx, row.get(field)).border = thin_border
            write_text(ws_ex, row_idx, 10, "; ".join(map(str, row.get("flags", [])))).border = thin_border
            
        for col in ws_ex.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            col_letter = openpyxl.utils.get_column_letter(col[0].column)
            ws_ex.column_dimensions[col_letter].width = min(max(max_len + 3, 14), 65)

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
