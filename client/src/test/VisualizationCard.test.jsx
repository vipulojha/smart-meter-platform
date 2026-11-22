// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import VisualizationCard from '../components/analytics/VisualizationCard';

describe('VisualizationCard field presentation', () => {
  test('shows verified units and user-facing labels for SGM measures', () => {
    const { container } = render(
      <VisualizationCard
        visual={{ id: 'gas-total', type: 'kpi', yField: 'gas_consumption_m3', aggregation: 'sum', title: 'Total Gas Consumption (m³)' }}
        result={{ data: [{ value: 151.027 }] }}
        fields={[{ key: 'gas_consumption_m3', label: 'gas_consumption_m3', displayLabel: 'Gas Consumption', unit: 'm³' }]}
        readOnly
      />,
    );

    expect(container.textContent).toContain('151.03 m³');
    expect(screen.getByText('Gas Consumption')).toBeTruthy();
  });

  test('does not add an unverified unit to generic measures', () => {
    const { container } = render(
      <VisualizationCard
        visual={{ id: 'generic-total', type: 'kpi', yField: 'consumption', aggregation: 'sum', title: 'Total Consumption' }}
        result={{ data: [{ value: 151.027 }] }}
        fields={[{ key: 'consumption', label: 'Consumption' }]}
        readOnly
      />,
    );

    expect(container.textContent).toContain('151.03');
    expect(container.textContent).not.toContain('m³');
    expect(container.textContent).not.toContain('kWh');
  });
});
