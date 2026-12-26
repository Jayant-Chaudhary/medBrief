const request = require('supertest');
const app = require('../app');
const supabaseAdmin = require('../config/supabaseAdminClient');
const { ok, mockTables, profileRow } = require('./helpers/supabaseMock');
const { isValidStoragePath, storagePathSchema } = require('../validators/storagePath.validator');
const { standardizeMetrics } = require('../services/standardization/standardizeLabReport.service');
const { maybeFlagReportForTriage } = require('../services/triage.service');
const { removeFile } = require('../services/storage.service');

jest.mock('../config/supabaseAdminClient', () => ({
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
}));

jest.mock('../services/storage.service', () => ({
  LAB_REPORTS_BUCKET: 'lab-reports',
  PRESCRIPTIONS_BUCKET: 'prescriptions',
  uploadFile: jest.fn(),
  createSignedUrl: jest.fn().mockResolvedValue(null),
  removeFile: jest.fn(),
}));

jest.mock('../services/standardization/standardizeLabReport.service', () => ({
  standardizeMetrics: jest.fn().mockResolvedValue([]),
}));

jest.mock('../services/triage.service', () => ({
  maybeFlagReportForTriage: jest.fn().mockResolvedValue(null),
  getTriageQueue: jest.fn().mockResolvedValue([]),
}));

describe('storagePath validator', () => {
  it('accepts valid <ownerId>/<filename> paths', () => {
    expect(isValidStoragePath('patient-123/550e8400-e29b-41d4-a716-446655440000.pdf', 'patient-123')).toBe(true);
    expect(isValidStoragePath('patient_123/report_1.png', 'patient_123')).toBe(true);
    expect(storagePathSchema.safeParse('patient-123/report.pdf').success).toBe(true);
  });

  it('rejects mismatched owner prefixes including partial prefix matches', () => {
    expect(isValidStoragePath('patient-999/report.pdf', 'patient-123')).toBe(false);
    expect(isValidStoragePath('patient-1234/report.pdf', 'patient-123')).toBe(false);
    expect(isValidStoragePath('labs/report.pdf', 'patient-123')).toBe(false);
    expect(isValidStoragePath('patient-123/report.pdf', '')).toBe(false);
  });

  it.each([
    ['parent traversal', '../patient-123/report.pdf'],
    ['embedded traversal', 'patient-123/../other/report.pdf'],
    ['double dots in filename', 'patient-123/report..pdf'],
    ['leading slash', '/patient-123/report.pdf'],
    ['backslash separator', 'patient-123\\report.pdf'],
    ['null byte', 'patient-123/report.pdf\0.png'],
    ['nested directory', 'patient-123/nested/report.pdf'],
    ['missing filename', 'patient-123/'],
    ['single segment', 'report.pdf'],
    ['trailing newline', 'patient-123/report.pdf\n'],
    ['empty string', ''],
  ])('rejects %s', (_label, path) => {
    expect(isValidStoragePath(path, 'patient-123')).toBe(false);
    expect(storagePathSchema.safeParse(path).success).toBe(false);
  });
});

describe('storagePath ownership enforcement on routes', () => {
  const patient = { id: 'patient-123', email: 'patient@example.com' };
  const clinician = { id: 'clinician-456', email: 'dr@example.com' };
  const appointment = { id: 'appt-1', patient_id: patient.id, clinician_id: clinician.id };

  const signInAs = (user) => {
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user }, error: null });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    standardizeMetrics.mockResolvedValue([]);
    maybeFlagReportForTriage.mockResolvedValue(null);
  });

  describe('POST /api/lab-reports (ingestReport)', () => {
    it('allows the patient to ingest their own storagePath', async () => {
      signInAs(patient);
      mockTables(supabaseAdmin, {
        profiles: profileRow('patient'),
        lab_reports: ok({ id: 'report-1', patient_id: patient.id, storage_path: 'patient-123/report.pdf' }),
      });

      const res = await request(app)
        .post('/api/lab-reports')
        .set('Authorization', 'Bearer token')
        .send({ storagePath: 'patient-123/report.pdf', ocrStatus: 'success', metrics: [] });

      expect(res.status).toBe(201);
    });

    it('rejects a cross-patient storagePath with 403 and writes nothing', async () => {
      signInAs(patient);
      const chains = mockTables(supabaseAdmin, {
        profiles: profileRow('patient'),
      });

      const res = await request(app)
        .post('/api/lab-reports')
        .set('Authorization', 'Bearer token')
        .send({ storagePath: 'other-patient/secret.pdf', ocrStatus: 'success', metrics: [] });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Not authorized for this storage path');
      expect(chains.lab_reports).toBeUndefined();
    });

    it.each([
      '../other-patient/secret.pdf',
      '/patient-123/report.pdf',
      'patient-123\\report.pdf',
      'patient-123/report.pdf\0.png',
    ])('rejects traversal/malformed storagePath %p with 400', async (storagePath) => {
      signInAs(patient);
      const chains = mockTables(supabaseAdmin, {
        profiles: profileRow('patient'),
      });

      const res = await request(app)
        .post('/api/lab-reports')
        .set('Authorization', 'Bearer token')
        .send({ storagePath, ocrStatus: 'success', metrics: [] });

      expect(res.status).toBe(400);
      expect(chains.lab_reports).toBeUndefined();
    });
  });

  describe('DELETE /api/lab-reports/:reportId (deleteReport)', () => {
    it('deletes the report and file when storage_path belongs to the patient', async () => {
      signInAs(patient);
      const chains = mockTables(supabaseAdmin, {
        profiles: profileRow('patient'),
        lab_reports: [
          ok({ id: 'report-1', patient_id: patient.id, storage_path: 'patient-123/report.pdf' }),
          ok(null),
        ],
      });

      const res = await request(app)
        .delete('/api/lab-reports/report-1')
        .set('Authorization', 'Bearer token');

      expect(res.status).toBe(204);
      expect(chains.lab_reports[1].delete).toHaveBeenCalled();
      expect(removeFile).toHaveBeenCalledWith('lab-reports', 'patient-123/report.pdf');
    });

    it.each([
      'other-patient/secret.pdf',
      '../other-patient/secret.pdf',
      '/patient-123/report.pdf',
      'patient-123\\report.pdf',
      'patient-123/report.pdf\0.png',
    ])('blocks deletion with 403 when stored path is %p', async (storagePath) => {
      signInAs(patient);
      const chains = mockTables(supabaseAdmin, {
        profiles: profileRow('patient'),
        lab_reports: ok({ id: 'report-1', patient_id: patient.id, storage_path: storagePath }),
      });

      const res = await request(app)
        .delete('/api/lab-reports/report-1')
        .set('Authorization', 'Bearer token');

      expect(res.status).toBe(403);
      expect(chains.lab_reports).toHaveLength(1);
      expect(removeFile).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/post-visit/:appointmentId/prescriptions (addPrescription)', () => {
    it('allows adding a prescription under the appointment patient prefix', async () => {
      signInAs(clinician);
      mockTables(supabaseAdmin, {
        profiles: profileRow('clinician'),
        appointments: ok(appointment),
        prescriptions: ok({ id: 'rx-1', storage_path: 'patient-123/rx.pdf' }),
      });

      const res = await request(app)
        .post('/api/post-visit/appt-1/prescriptions')
        .set('Authorization', 'Bearer token')
        .send({ storagePath: 'patient-123/rx.pdf', typedInstructions: 'Once daily' });

      expect(res.status).toBe(201);
    });

    it('rejects a prescription storagePath belonging to another patient with 403', async () => {
      signInAs(clinician);
      const chains = mockTables(supabaseAdmin, {
        profiles: profileRow('clinician'),
        appointments: ok(appointment),
      });

      const res = await request(app)
        .post('/api/post-visit/appt-1/prescriptions')
        .set('Authorization', 'Bearer token')
        .send({ storagePath: 'victim-999/rx.pdf', typedInstructions: 'Once daily' });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Not authorized for this storage path');
      expect(chains.prescriptions).toBeUndefined();
    });

    it.each([
      '../victim-999/rx.pdf',
      '/patient-123/rx.pdf',
      'patient-123\\rx.pdf',
      'patient-123/rx.pdf\0.png',
    ])('rejects traversal/malformed prescription storagePath %p with 400', async (storagePath) => {
      signInAs(clinician);
      const chains = mockTables(supabaseAdmin, {
        profiles: profileRow('clinician'),
        appointments: ok(appointment),
      });

      const res = await request(app)
        .post('/api/post-visit/appt-1/prescriptions')
        .set('Authorization', 'Bearer token')
        .send({ storagePath });

      expect(res.status).toBe(400);
      expect(chains.prescriptions).toBeUndefined();
    });
  });
});
