// @vitest-environment node
import { describe, expect, test, beforeAll } from 'vitest';
import { createReportPdf } from '../services/reporting/reportPdfService.js';
import { buildExportPresentation } from '../services/reporting/exportPresentation.js';

import { pdfContent } from './pdfReader.js';

describe('PDF stream extraction', () => {
  describe('Real PDFKit-generated PDFs', () => {
    let analyticsPdf;
    let dashboardPdf;

    beforeAll(async () => {
      const data = {
        dataset: {
          originalName: 'Test Dataset.csv',
          rowCount: 10,
          columnCount: 3,
          parserType: 'csv',
          parserVersion: '1.0.0',
          uploadDate: new Date().toISOString(),
          parsedAt: new Date().toISOString(),
        },
        report: {
          title: 'Test Report',
          narrative: 'Test narrative content',
          visuals: [
            {
              definition: { id: 'test-kpi', type: 'kpi', title: 'Test Metric', yField: 'value', aggregation: 'sum', description: 'Test KPI' },
              result: { data: [{ value: 42 }] },
            },
          ],
        },
      };

      const header = {
        appName: 'Smart Meter Platform',
        reportType: 'analytics',
        reportTitle: 'Test Analytics Report',
        generatedAt: '2026-07-14T12:00:00Z',
      };

      const presentation = buildExportPresentation(data.report);

      analyticsPdf = await createReportPdf({ header, report: data.report, presentation, dataset: data.dataset });
      dashboardPdf = await createReportPdf({ header, report: data.report, presentation, dataset: data.dataset });
    });

    test('extracts content from analytics PDF', () => {
      const result = pdfContent(analyticsPdf);

      expect(result.streams.length).toBeGreaterThan(0);
      // PDFKit produces text content in streams
      expect(result.text.length).toBeGreaterThan(0);
    });

    test('extracts content from dashboard PDF', () => {
      const result = pdfContent(dashboardPdf);

      expect(result.streams.length).toBeGreaterThan(0);
      expect(result.text.length).toBeGreaterThan(0);
    });

    test('extracts title from PDF', () => {
      const result = pdfContent(dashboardPdf);

      expect(result.text).toMatch(/smart.?meter.?platform/i);
    });

    test('extracts multiple text elements from PDF', () => {
      const result = pdfContent(dashboardPdf);

      // Should contain various PDF text elements
      expect(result.text.length).toBeGreaterThan(100);
    });
  });
});