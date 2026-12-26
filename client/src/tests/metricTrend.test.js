import { describe, it, expect, vi, beforeEach } from 'vitest';
import { request } from '../services/apiClient.js';
import { fetchMetricTrend } from '../services/clinicianService.js';

vi.mock('../services/apiClient.js', () => ({
  request: vi.fn(),
  upload: vi.fn(),
}));

describe('fetchMetricTrend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('drops null, undefined, blank, and non-numeric values instead of converting them to 0', async () => {
    request.mockResolvedValue([
      { parsed_value: null, reviewed_value: null, created_at: '2026-01-01', lab_reports: { report_date: '2026-01-01' } },
      { parsed_value: undefined, reviewed_value: null, created_at: '2026-01-02' },
      { parsed_value: '', reviewed_value: null, created_at: '2026-01-03' },
      { parsed_value: '   ', reviewed_value: null, created_at: '2026-01-04' },
      { parsed_value: 'Negative', reviewed_value: null, created_at: '2026-01-05' },
      { parsed_value: 0, reviewed_value: null, created_at: '2026-01-06', lab_reports: { report_date: '2026-01-06' } },
      { parsed_value: 11.4, reviewed_value: null, created_at: '2026-01-07', lab_reports: { report_date: '2026-01-07' } },
    ]);

    const result = await fetchMetricTrend('hemoglobin', 'patient-1');

    expect(result).toEqual([
      { date: '2026-01-06', value: 0 },
      { date: '2026-01-07', value: 11.4 },
    ]);
  });

  it('excludes needs_review rows including failed unit conversions that still carry a numeric value', async () => {
    request.mockResolvedValue([
      {
        parsed_value: 120,
        reviewed_value: null,
        unit_raw: 'mIU/mL',
        unit_standard: 'g/dL',
        needs_review: true,
        created_at: '2026-01-01',
      },
      {
        parsed_value: 120,
        reviewed_value: 12.1,
        unit_raw: 'mIU/mL',
        unit_standard: 'g/dL',
        needs_review: false,
        created_at: '2026-01-02',
        lab_reports: { report_date: '2026-01-02' },
      },
    ]);

    const result = await fetchMetricTrend('hemoglobin', 'patient-1');

    expect(result).toEqual([{ date: '2026-01-02', value: 12.1 }]);
  });

  it('returns an empty array when the API returns nullish data', async () => {
    request.mockResolvedValue(null);
    expect(await fetchMetricTrend('hemoglobin', 'patient-1')).toEqual([]);
  });
});
