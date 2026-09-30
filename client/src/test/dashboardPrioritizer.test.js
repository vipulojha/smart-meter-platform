import { describe, expect, test } from 'vitest';
import {
  curateDashboardVisuals,
  getAdaptiveSectionConfig,
  resolveVisualSection,
} from '../utils/dashboardPrioritizer';

describe('dashboardPrioritizer', () => {
  const mockSalesVisuals = [
    { id: 'v1', type: 'kpi', aggregation: 'count', title: 'Total Records', yField: 'id' },
    { id: 'v2', type: 'kpi', aggregation: 'distinctCount', title: 'Unique Customers', yField: 'customer_id' },
    { id: 'v3', type: 'kpi', aggregation: 'sum', title: 'Total Revenue', yField: 'revenue' },
    { id: 'v4', type: 'kpi', aggregation: 'average', title: 'Average Revenue', yField: 'revenue' },
    { id: 'v5', type: 'kpi', aggregation: 'sum', title: 'Total Orders', yField: 'orders' },
    { id: 'v6', type: 'kpi', aggregation: 'average', title: 'Average Orders', yField: 'orders' },
    { id: 'v7', type: 'kpi', aggregation: 'average', title: 'Average Discount', yField: 'discount' },
    { id: 'v8', type: 'line', xField: 'date', yField: 'revenue', aggregation: 'sum', title: 'Revenue over time' },
    { id: 'v9', type: 'line', xField: 'date', yField: 'orders', aggregation: 'sum', title: 'Orders over time' },
    { id: 'v10', type: 'column', xField: 'region', yField: 'revenue', aggregation: 'sum', title: 'Revenue by Region' },
    { id: 'v11', type: 'column', xField: 'category', yField: 'revenue', aggregation: 'sum', title: 'Revenue by Category' },
    { id: 'v12', type: 'column', xField: 'channel', yField: 'revenue', aggregation: 'sum', title: 'Revenue by Channel' },
    { id: 'v13', type: 'histogram', yField: 'revenue', aggregation: 'count', title: 'Revenue distribution' },
    { id: 'v14', type: 'histogram', yField: 'orders', aggregation: 'count', title: 'Orders distribution' },
    { id: 'v15', type: 'scatter', xField: 'discount', yField: 'revenue', title: 'Revenue vs Discount' },
    { id: 'v16', type: 'table', title: 'Sales sample records' },
  ];

  test('curates sales dataset to 5-10 meaningful visuals without chart spam', () => {
    const { curatedVisuals, isCurated, primaryVisualId } = curateDashboardVisuals(mockSalesVisuals, {
      isSgm: false,
      rowCount: 500,
    });

    expect(isCurated).toBe(true);
    expect(curatedVisuals.length).toBeGreaterThanOrEqual(5);
    expect(curatedVisuals.length).toBeLessThanOrEqual(10);
    expect(primaryVisualId).toBe('v8'); // Revenue over time

    // Key KPIs are preserved
    const kpiIds = curatedVisuals.filter((v) => v.type === 'kpi').map((v) => v.id);
    expect(kpiIds).toContain('v1'); // Total Records
    expect(kpiIds).toContain('v2'); // Unique Customers
    expect(kpiIds).toContain('v3'); // Total Revenue
    expect(kpiIds.length).toBeLessThanOrEqual(5);

    // Primary trend is present
    expect(curatedVisuals.some((v) => v.id === 'v8')).toBe(true);
    // Table is present
    expect(curatedVisuals.some((v) => v.type === 'table')).toBe(true);
  });

  test('adapts to no-date dataset by selecting primary categorical comparison', () => {
    const noDateVisuals = [
      { id: 'n1', type: 'kpi', aggregation: 'count', title: 'Total Records', yField: 'product_id' },
      { id: 'n2', type: 'kpi', aggregation: 'sum', title: 'Total Stock', yField: 'quantity' },
      { id: 'n3', type: 'kpi', aggregation: 'average', title: 'Average Price', yField: 'price' },
      { id: 'n4', type: 'column', xField: 'category', yField: 'quantity', title: 'Top 10 Products by Quantity' },
      { id: 'n5', type: 'column', xField: 'warehouse', yField: 'quantity', title: 'Stock by Warehouse' },
      { id: 'n6', type: 'histogram', yField: 'price', title: 'Price distribution' },
      { id: 'n7', type: 'table', title: 'Inventory records' },
    ];

    const { curatedVisuals, primaryVisualId } = curateDashboardVisuals(noDateVisuals, {
      isSgm: false,
      rowCount: 120,
    });

    expect(primaryVisualId).toBe('n4'); // Category comparison chosen as primary
    expect(curatedVisuals.some((v) => v.type === 'line')).toBe(false); // No forced time series
    expect(curatedVisuals.length).toBeLessThanOrEqual(7);
  });

  test('handles small datasets gracefully without histograms or chart spam', () => {
    const smallVisuals = [
      { id: 's1', type: 'kpi', aggregation: 'count', title: 'Total Records', yField: 'id' },
      { id: 's2', type: 'kpi', aggregation: 'sum', title: 'Total Amount', yField: 'amount' },
      { id: 's3', type: 'kpi', aggregation: 'average', title: 'Average Amount', yField: 'amount' },
      { id: 's4', type: 'kpi', aggregation: 'average', title: 'Average Score', yField: 'score' },
      { id: 's5', type: 'column', xField: 'name', yField: 'amount', title: 'Amount by Name' },
      { id: 's6', type: 'histogram', yField: 'amount', title: 'Amount distribution' },
      { id: 's7', type: 'table', title: 'Sample records' },
    ];

    const { curatedVisuals } = curateDashboardVisuals(smallVisuals, {
      isSgm: false,
      rowCount: 5,
    });

    expect(curatedVisuals.length).toBeLessThanOrEqual(5);
    // Meaningless histograms on 5 rows are omitted
    expect(curatedVisuals.some((v) => v.type === 'histogram')).toBe(false);
    expect(curatedVisuals.some((v) => v.type === 'table')).toBe(true);
  });

  test('preserves full SGM visual set and domain semantics in SGM mode', () => {
    const sgmVisuals = [
      { id: 'sgm1', type: 'kpi', title: 'Total Telemetry Records', section: 'Overview & Key Metrics' },
      { id: 'sgm2', type: 'kpi', title: 'Observed Meters (Unique)', section: 'Overview & Key Metrics' },
      { id: 'sgm3', type: 'line', title: 'Gas Consumption (m3) over time', section: 'Consumption & Usage Analysis' },
      { id: 'sgm4', type: 'histogram', title: 'Battery Voltage (V) distribution', section: 'Health & Telemetry' },
    ];

    const { curatedVisuals, isCurated } = curateDashboardVisuals(sgmVisuals, {
      isSgm: true,
      rowCount: 1000,
    });

    expect(isCurated).toBe(false);
    expect(curatedVisuals).toHaveLength(4);
  });

  test('prioritization is strictly deterministic', () => {
    const firstRun = curateDashboardVisuals(mockSalesVisuals, { isSgm: false, rowCount: 500 });
    const secondRun = curateDashboardVisuals(mockSalesVisuals, { isSgm: false, rowCount: 500 });

    expect(firstRun.curatedVisuals.map((v) => v.id)).toEqual(secondRun.curatedVisuals.map((v) => v.id));
    expect(firstRun.primaryVisualId).toEqual(secondRun.primaryVisualId);
  });

  test('generic section config contains zero SGM terminology', () => {
    const genericConfig = getAdaptiveSectionConfig({ isSgm: false, hasTemporal: true });
    const configString = JSON.stringify(genericConfig);

    expect(configString).not.toContain('Battery voltage');
    expect(configString).not.toContain('RSSI');
    expect(configString).not.toContain('SOV');
    expect(configString).not.toContain('telemetry');
    expect(configString).not.toContain('Observed meters');

    const sgmConfig = getAdaptiveSectionConfig({ isSgm: true, hasTemporal: true });
    expect(JSON.stringify(sgmConfig)).toContain('Battery voltage');
    expect(JSON.stringify(sgmConfig)).toContain('SOV Stuck');
  });

  test('resolveVisualSection categorizes visuals correctly', () => {
    expect(resolveVisualSection({ type: 'kpi' }, false)).toBe('overview');
    expect(resolveVisualSection({ type: 'line' }, false)).toBe('consumption');
    expect(resolveVisualSection({ type: 'column' }, false)).toBe('operations');
    expect(resolveVisualSection({ type: 'histogram' }, false)).toBe('health');
    expect(resolveVisualSection({ type: 'table' }, false)).toBe('data_quality');
  });
});
