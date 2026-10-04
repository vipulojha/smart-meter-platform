import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Card, { CardBody, CardHeader } from '../ui/Card';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';

const COLORS = ['#004ac6', '#006242', '#515f74', '#b45309', '#ba1a1a', '#2563eb', '#007d55'];

function formatValue(value) {
  if (value == null || Number.isNaN(value)) return '—';
  if (typeof value !== 'number') return String(value);
  const magnitude = Math.abs(value);
  const maximumFractionDigits = magnitude > 0 && magnitude < 0.01 ? 6 : magnitude < 1 ? 4 : 2;
  return value.toLocaleString(undefined, { maximumFractionDigits });
}

function formatAxisTick(val) {
  if (val == null) return '';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
  }
  if (typeof val === 'string' && val.length > 16) {
    return `${val.slice(0, 15)}…`;
  }
  return val;
}

function pivotData(data) {
  const legends = [...new Set(data.map((row) => row.legend).filter((value) => value != null))];
  if (!legends.length) return { rows: data, series: ['value'] };
  const rows = new Map();
  data.forEach((entry) => {
    const current = rows.get(String(entry.x)) || { x: entry.x };
    current[String(entry.legend)] = entry.value;
    rows.set(String(entry.x), current);
  });
  return { rows: [...rows.values()], series: legends.map(String) };
}

const AGGREGATION_LABELS = {
  average: 'Average',
  sum: 'Total',
  distinctCount: 'Unique values',
  count: 'Count',
  min: 'Minimum',
  max: 'Maximum',
  latest: 'Latest',
};

const CHART_TYPE_LABELS = {
  bar: 'Bar Chart',
  column: 'Column Chart',
  line: 'Trend Line',
  area: 'Area Trend',
  pie: 'Breakdown',
  scatter: 'Distribution',
  histogram: 'Frequency Distribution',
  table: 'Detail Table',
  kpi: 'Key Metric',
};

function getVisualContext(visual) {
  if (visual.description) return visual.description;
  const agg = AGGREGATION_LABELS[visual.aggregation] || visual.aggregation || '';
  if (visual.type === 'kpi') {
    return `Shows the ${agg.toLowerCase()} for ${visual.yField || visual.xField || 'available records'} as a quick summary.`;
  }
  if (visual.type === 'line' || visual.type === 'area') {
    return `Shows how ${agg.toLowerCase()} ${visual.yField || 'values'} changes across ${visual.xField || 'the available sequence'} so trends and peaks are easy to identify.`;
  }
  if (visual.type === 'histogram') {
    return `Shows how ${visual.yField || visual.xField || 'numeric values'} is distributed and helps reveal common ranges and unusual values.`;
  }
  if (visual.type === 'scatter') {
    return `Compares ${visual.xField || 'one numeric field'} with ${visual.yField || 'another numeric field'} to reveal possible relationships and unusual points.`;
  }
  if (visual.type === 'table') {
    return 'Shows a bounded record sample for checking the detail behind the dashboard summaries.';
  }
  if (visual.xField && visual.yField) {
    return `Compares ${agg.toLowerCase()} ${visual.yField} across ${visual.xField} so leading groups and differences are easy to identify.`;
  }
  if (visual.xField) {
    return `Shows how records are distributed across ${visual.xField} so the most common groups are easy to identify.`;
  }
  if (visual.yField) {
    return `Summarizes the ${agg.toLowerCase()} for ${visual.yField} using the available records.`;
  }
  return 'Shows a bounded analytical view derived from the selected dataset and sheet.';
}

export default function VisualizationCard({
  visual,
  result,
  loading,
  selected,
  onSelect,
  onDuplicate,
  onDelete,
  onMoveUp,
  onMoveDown,
  readOnly = false,
  onCustomize = null,
}) {
  const pivoted = useMemo(() => pivotData(result?.data || []), [result]);
  const hasData = result?.data?.length > 0;
  const contextText = useMemo(() => getVisualContext(visual), [visual]);

  return (
    <Card className={`min-w-0 overflow-hidden transition-all duration-150 rounded-lg ${selected ? 'border-primary ring-2 ring-primary/20 shadow-md' : 'hover:border-outline-variant/60'}`}>
      <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-outline-variant/20 bg-surface-container-low/40 px-4 py-3">
        <button type="button" className={`min-w-0 flex-1 text-left ${readOnly ? 'cursor-default' : 'cursor-pointer group'}`} onClick={readOnly ? undefined : onSelect} aria-pressed={selected} disabled={readOnly}>
          <div className="flex items-center gap-2">
            <h3 className={`truncate text-xs font-bold tracking-tight text-on-surface ${readOnly ? '' : 'group-hover:text-primary transition-colors'}`}>
              {visual.title}
            </h3>
            {selected && (
              <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary font-mono">
                Editing
              </span>
            )}
          </div>
          {contextText && visual.type !== 'kpi' ? (
            <p className="mt-1 text-[11px] text-on-surface-variant font-normal leading-relaxed line-clamp-2" title={contextText}>
              {contextText}
            </p>
          ) : null}
          {visual.type !== 'kpi' && (
            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-secondary-container/70 text-on-secondary-container">
                {CHART_TYPE_LABELS[visual.type] || visual.type}
              </span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-container text-on-surface-variant">
                {AGGREGATION_LABELS[visual.aggregation] || visual.aggregation}
              </span>
            </div>
          )}
        </button>
        {!readOnly ? (
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="sm" onClick={onMoveUp} aria-label={`Move ${visual.title} up`} className="h-7 w-7 p-0 text-on-surface-variant hover:text-on-surface">
              <span className="material-symbols-outlined text-sm" aria-hidden="true">arrow_upward</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={onMoveDown} aria-label={`Move ${visual.title} down`} className="h-7 w-7 p-0 text-on-surface-variant hover:text-on-surface">
              <span className="material-symbols-outlined text-sm" aria-hidden="true">arrow_downward</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={onDuplicate} className="h-7 px-2 text-xs text-on-surface-variant hover:text-on-surface">
              Duplicate
            </Button>
            <Button variant="ghost" size="sm" onClick={onDelete} className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30">
              Delete
            </Button>
          </div>
        ) : onCustomize ? (
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={onCustomize}
              aria-label={`Customize ${visual.title}`}
              className="h-7 px-2.5 text-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">tune</span>
              <span>Customize</span>
            </Button>
          </div>
        ) : null}
      </CardHeader>
      <CardBody className={visual.type === 'kpi' ? 'min-w-0 min-h-[130px] p-4' : 'min-w-0 min-h-[280px] p-4'}>
        {loading ? (
          <div className={`flex ${visual.type === 'kpi' ? 'h-[100px]' : 'h-[240px]'} items-center justify-center rounded-md bg-surface-container-low`} role="status" aria-label={`Loading ${visual.title}`}>
            <div className="flex flex-col items-center gap-2">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <p className="text-xs text-on-surface-variant">Rendering visual...</p>
            </div>
          </div>
        ) : result?.error ? (
          <EmptyState
            title="Unable to load this visualization."
            description={result.error}
          />
        ) : !hasData ? (
          <EmptyState title="Not enough data to visualize" description="Adjust fields or filters, then apply the visual settings." />
        ) : (
          <Visual visual={visual} result={result} pivoted={pivoted} />
        )}
        {result?.meta?.approximate ? (
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-outline font-mono">
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">info</span>
            <span>Bounded result shown for performance.</span>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

function Visual({ visual, result, pivoted }) {
  if (visual.type === 'kpi') {
    const val = result.data[0]?.value;
    const aggLabel = visual.aggregation === 'distinctCount' ? 'Unique Count' : visual.aggregation === 'count' ? 'Total Count' : visual.aggregation === 'average' ? 'Average' : visual.aggregation === 'sum' ? 'Total' : visual.aggregation;
    return (
      <div className="flex min-h-[100px] flex-col justify-center py-1">
        <p className="font-mono text-3xl sm:text-4xl font-bold tracking-tight text-on-surface tabular-nums">
          {formatValue(val)}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary font-mono">
            {aggLabel}
          </span>
          {visual.yField && (
            <span className="text-xs text-on-surface-variant font-mono truncate">
              {visual.yField}
            </span>
          )}
        </div>
      </div>
    );
  }
  if (visual.type === 'table') return <TableVisual data={result.data} />;
  if (visual.type === 'heatmap') return <HeatmapVisual data={result.data} />;
  if (visual.type === 'pie' || visual.type === 'donut') {
    return (
      <ResponsiveContainer width="100%" height={260}>
        <PieChart>
          <Pie data={result.data} dataKey="value" nameKey="x" innerRadius={visual.type === 'donut' ? 62 : 0} outerRadius={100} isAnimationActive={false}>
            {result.data.map((entry, index) => <Cell key={`${entry.x}-${index}`} fill={COLORS[index % COLORS.length]} />)}
          </Pie>
          <Tooltip formatter={formatValue} />
          {visual.options?.showLegend !== false ? <Legend /> : null}
        </PieChart>
      </ResponsiveContainer>
    );
  }
  if (visual.type === 'scatter') {
    return (
      <ResponsiveContainer width="100%" height={260}>
        <ScatterChart margin={{ top: 12, right: 18, bottom: 20, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis type="number" dataKey="x" name={visual.xField} tickFormatter={formatValue} />
          <YAxis type="number" dataKey="y" name={visual.yField} tickFormatter={formatValue} />
          <Tooltip cursor={{ strokeDasharray: '3 3' }} formatter={formatValue} />
          <Scatter data={result.data} fill={COLORS[0]} isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>
    );
  }
  if (visual.type === 'line' || visual.type === 'area') {
    const Chart = visual.type === 'line' ? LineChart : AreaChart;
    const Series = visual.type === 'line' ? Line : Area;
    return (
      <ResponsiveContainer width="100%" height={260}>
        <Chart data={pivoted.rows} margin={{ top: 12, right: 18, bottom: 20, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="x" minTickGap={24} tickFormatter={formatAxisTick} />
          <YAxis tickFormatter={formatValue} width={64} />
          <Tooltip formatter={formatValue} />
          {visual.options?.showLegend !== false ? <Legend /> : null}
          {pivoted.series.map((series, index) => <Series key={series} type="monotone" dataKey={series} stroke={COLORS[index % COLORS.length]} fill={COLORS[index % COLORS.length]} fillOpacity={visual.type === 'area' ? 0.18 : 0} strokeWidth={2.5} isAnimationActive={false} />)}
        </Chart>
      </ResponsiveContainer>
    );
  }

  const horizontal = visual.type === 'bar';
  const data = visual.type === 'histogram' ? result.data.map((row) => ({ x: row.label, value: row.value })) : pivoted.rows;
  const series = visual.type === 'histogram' ? ['value'] : pivoted.series;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 12, right: 18, bottom: 24, left: horizontal ? 44 : 0 }}>
        <CartesianGrid strokeDasharray="3 3" />
        {horizontal ? <XAxis type="number" tickFormatter={formatValue} /> : <XAxis dataKey="x" type="category" minTickGap={16} tickFormatter={formatAxisTick} />}
        {horizontal ? <YAxis dataKey="x" type="category" width={100} tickFormatter={formatAxisTick} /> : <YAxis tickFormatter={formatValue} width={64} />}
        <Tooltip formatter={formatValue} />
        {visual.options?.showLegend !== false ? <Legend /> : null}
        {series.map((seriesKey, index) => <Bar key={seriesKey} dataKey={seriesKey} stackId={visual.options?.stacked ? 'stack' : undefined} fill={COLORS[index % COLORS.length]} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

function TableVisual({ data }) {
  const columns = Object.keys(data[0] || {});
  return (
    <div className="max-h-[260px] overflow-auto rounded-md border border-outline-variant/30 bg-surface-container-lowest">
      <table className="w-full text-left text-xs border-collapse">
        <thead className="sticky top-0 bg-surface-container-low text-[11px] font-bold uppercase tracking-wider text-outline">
          <tr>
            {columns.map((column) => (
              <th key={column} className="border-b border-outline-variant/30 px-3 py-2">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/20 font-mono text-on-surface">
          {data.map((row, index) => (
            <tr key={index} className="hover:bg-surface-container-low/50">
              {columns.map((column) => (
                <td key={column} className="px-3 py-1.5 text-on-surface">
                  {formatValue(row[column])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HeatmapVisual({ data }) {
  const max = Math.max(...data.map((row) => Number(row.value) || 0), 1);
  return (
    <div className="grid max-h-[260px] grid-cols-2 gap-2 overflow-auto sm:grid-cols-3">
      {data.map((row, index) => (
        <div
          key={`${row.x}-${row.legend}-${index}`}
          className="rounded-md border border-outline-variant/30 p-3 text-xs transition-colors"
          style={{
            backgroundColor: `color-mix(in srgb, var(--primary, #004ac6) ${(Number(row.value) / max) * 35}%, transparent)`,
          }}
        >
          <p className="truncate font-medium text-on-surface">{String(row.x)}</p>
          <p className="truncate text-[11px] text-outline">{row.legend ?? 'Count'}</p>
          <p className="mt-2 font-mono text-base font-bold text-on-surface tabular-nums">{formatValue(row.value)}</p>
        </div>
      ))}
    </div>
  );
}
