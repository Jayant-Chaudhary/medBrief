jest.mock('../../src/config/supabaseAdminClient', () => ({
  from: jest.fn(),
}));
jest.mock('../../src/services/access.service', () => ({
  assertAppointmentAccess: jest.fn(),
  clinicianHasPatient: jest.fn(),
  resolvePatientScope: jest.fn(),
}));
jest.mock('../../src/services/reportSharing.service', () => ({
  shareAllReportsWithAppointment: jest.fn(),
  reportIdsSharedWithClinician: jest.fn(),
}));

const supabaseAdmin = require('../../src/config/supabaseAdminClient');
const { resolvePatientScope } = require('../../src/services/access.service');
const { getMetricTrend } = require('../../src/controllers/labReports.controller');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('getMetricTrend (#18)', () => {
  test('filters out needs_review rows (including failed unit conversions) and null values', async () => {
    resolvePatientScope.mockResolvedValue({ ok: true, patientId: 'patient-1' });

    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockResolvedValue({
        data: [
          { parsed_value: 11.4, reviewed_value: null, needs_review: false, created_at: '2026-01-01' },
          { parsed_value: null, reviewed_value: null, needs_review: false, created_at: '2026-01-02' },
          { parsed_value: 140, reviewed_value: null, needs_review: true, unit_standard: 'g/dL', created_at: '2026-01-03' },
          { parsed_value: 11.8, reviewed_value: 12.1, needs_review: false, created_at: '2026-01-04' },
        ],
        error: null,
      }),
    };
    supabaseAdmin.from.mockReturnValue(chain);

    const res = mockRes();
    await getMetricTrend(
      { params: { standardKey: 'hemoglobin' }, user: { id: 'patient-1', role: 'patient' }, query: {} },
      res,
      jest.fn()
    );

    expect(chain.eq).toHaveBeenCalledWith('needs_review', false);
    expect(res.body).toHaveLength(2);
    expect(res.body.map((r) => r.reviewed_value ?? r.parsed_value)).toEqual([11.4, 12.1]);
  });
});
