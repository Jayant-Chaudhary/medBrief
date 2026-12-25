import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

import { fetchMetricTrend } from '../services/clinicianService';

describe('fetchMetricTrend (#18)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('skips null/undefined values and needs_review rows instead of converting null to 0', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => [
        { parsed_value: null, reviewed_value: null, needs_review: false, created_at: '2026-01-01' },
        { parsed_value: 140, reviewed_value: null, needs_review: true, created_at: '2026-01-02' },
        { parsed_value: '', reviewed_value: null, needs_review: false, created_at: '2026-01-03' },
        { parsed_value: 10.5, reviewed_value: null, needs_review: false, lab_reports: { report_date: '2026-01-04' } },
        { parsed_value: 10.2, reviewed_value: 11.2, needs_review: false, lab_reports: { report_date: '2026-01-05' } },
      ],
    });

    const points = await fetchMetricTrend('hemoglobin', 'patient-1');
    expect(points).toEqual([
      { date: '2026-01-04', value: 10.5 },
      { date: '2026-01-05', value: 11.2 },
    ]);
  });
});
