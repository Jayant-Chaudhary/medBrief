const request = require('supertest');
const app = require('../app');
const supabaseAdmin = require('../config/supabaseAdminClient');
const { ok, mockTables, profileRow } = require('./helpers/supabaseMock');
const { standardizeMetrics } = require('../services/standardization/standardizeLabReport.service');

jest.mock('../config/supabaseAdminClient', () => ({
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
}));

describe('GET /api/lab-reports/trend/:standardKey safety filtering', () => {
  const patient = { id: 'patient-123', email: 'patient@example.com' };

  beforeEach(() => {
    jest.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: patient }, error: null });
  });

  it('filters needs_review=false and excludes null values at the query level', async () => {
    const chains = mockTables(supabaseAdmin, {
      profiles: profileRow('patient'),
      lab_report_metrics: ok([]),
    });

    const res = await request(app)
      .get('/api/lab-reports/trend/hemoglobin')
      .set('Authorization', 'Bearer token');

    expect(res.status).toBe(200);
    expect(chains.lab_report_metrics[0].eq).toHaveBeenCalledWith('needs_review', false);
    expect(chains.lab_report_metrics[0].or).toHaveBeenCalledWith(
      'reviewed_value.not.is.null,parsed_value.not.is.null'
    );
  });

  it('drops needs_review rows, null/empty values, and non-numeric values while keeping verified numbers and 0', async () => {
    mockTables(supabaseAdmin, {
      profiles: profileRow('patient'),
      lab_report_metrics: ok([
        { parsed_value: 11.8, reviewed_value: null, needs_review: false, created_at: '2026-01-01' },
        { parsed_value: 0, reviewed_value: null, needs_review: false, created_at: '2026-01-02' },
        { parsed_value: null, reviewed_value: 12.4, needs_review: false, created_at: '2026-01-03' },
        { parsed_value: null, reviewed_value: null, needs_review: false, created_at: '2026-01-04' },
        { parsed_value: '', reviewed_value: null, needs_review: false, created_at: '2026-01-05' },
        { parsed_value: 'Negative', reviewed_value: null, needs_review: false, created_at: '2026-01-06' },
        { parsed_value: 99, reviewed_value: null, needs_review: true, created_at: '2026-01-07' },
      ]),
    });

    const res = await request(app)
      .get('/api/lab-reports/trend/hemoglobin')
      .set('Authorization', 'Bearer token');

    expect(res.status).toBe(200);
    expect(res.body.map((r) => r.created_at)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
  });

  it('excludes a row whose unit conversion failed because standardizeMetrics flags it needs_review', async () => {
    mockTables(supabaseAdmin, {
      metric_dictionary: ok([
        {
          standard_key: 'hemoglobin',
          display_name: 'Hemoglobin',
          category: 'blood',
          unit_standard: 'g/dL',
          aliases: ['Hb'],
        },
      ]),
      profiles: profileRow('patient'),
    });

    const [failedConversion] = await standardizeMetrics([
      { key: 'Hb', value: '120', unit: 'mIU/mL', confidence: 0.99 },
    ]);

    expect(failedConversion.needs_review).toBe(true);
    expect(failedConversion.parsed_value).toBe(120);

    mockTables(supabaseAdmin, {
      profiles: profileRow('patient'),
      lab_report_metrics: ok([
        {
          ...failedConversion,
          reviewed_value: null,
          created_at: '2026-01-08',
        },
        {
          parsed_value: 11.5,
          reviewed_value: null,
          unit_standard: 'g/dL',
          needs_review: false,
          created_at: '2026-01-09',
        },
      ]),
    });

    const res = await request(app)
      .get('/api/lab-reports/trend/hemoglobin')
      .set('Authorization', 'Bearer token');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].parsed_value).toBe(11.5);
  });
});
