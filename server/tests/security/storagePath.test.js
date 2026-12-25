const { isSafeStoragePath, isOwnedStoragePath } = require('../../src/utils/storagePath');
const { ocrPayloadSchema } = require('../../src/validators/labReports.validators');
const { createPrescriptionSchema } = require('../../src/validators/postVisit.validators');

jest.mock('../../src/config/supabaseAdminClient', () => ({
  from: jest.fn(),
}));
jest.mock('../../src/services/access.service', () => ({
  assertAppointmentAccess: jest.fn(),
  assertRowAccessViaAppointment: jest.fn(),
  clinicianHasPatient: jest.fn(),
  resolvePatientScope: jest.fn(),
}));
jest.mock('../../src/services/storage.service', () => ({
  LAB_REPORTS_BUCKET: 'lab-reports',
  PRESCRIPTIONS_BUCKET: 'prescriptions',
  uploadFile: jest.fn(),
  createSignedUrl: jest.fn(),
  removeFile: jest.fn(),
}));

const supabaseAdmin = require('../../src/config/supabaseAdminClient');
const { assertAppointmentAccess } = require('../../src/services/access.service');
const { removeFile } = require('../../src/services/storage.service');
const { ingestReport, deleteReport } = require('../../src/controllers/labReports.controller');
const { addPrescription } = require('../../src/controllers/postVisit.controller');

const PATIENT_A = '11111111-1111-4111-8111-111111111111';
const PATIENT_B = '22222222-2222-4222-8222-222222222222';
const APPT_ID = '33333333-3333-4333-8333-333333333333';

function mockRes() {
  const res = {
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
    send() {
      return this;
    },
  };
  return res;
}

describe('storagePath validation (#17)', () => {
  test.each([
    [`${PATIENT_A}/report-1.pdf`, true],
    [`${PATIENT_A}/abc_123.png`, true],
    [`../${PATIENT_B}/report.pdf`, false],
    [`${PATIENT_A}/../${PATIENT_B}/report.pdf`, false],
    [`/${PATIENT_A}/report.pdf`, false],
    [`${PATIENT_A}\\report.pdf`, false],
    [`${PATIENT_A}/report.pdf\0.png`, false],
    [`${PATIENT_A}/nested/report.pdf`, false],
    ['not-a-uuid/report.pdf', false],
    ['', false],
  ])('isSafeStoragePath(%j) === %s', (input, expected) => {
    expect(isSafeStoragePath(input)).toBe(expected);
  });

  test('isOwnedStoragePath enforces exact owner UUID prefix', () => {
    expect(isOwnedStoragePath(`${PATIENT_A}/file.pdf`, PATIENT_A)).toBe(true);
    expect(isOwnedStoragePath(`${PATIENT_B}/file.pdf`, PATIENT_A)).toBe(false);
    expect(isOwnedStoragePath(`${PATIENT_A}/../${PATIENT_B}/file.pdf`, PATIENT_A)).toBe(false);
  });

  test('Zod validators reject traversal and invalid storagePath formats', () => {
    expect(ocrPayloadSchema.safeParse({ storagePath: `../${PATIENT_B}/secret.pdf` }).success).toBe(false);
    expect(ocrPayloadSchema.safeParse({ storagePath: `/${PATIENT_A}/secret.pdf` }).success).toBe(false);
    expect(ocrPayloadSchema.safeParse({ storagePath: `${PATIENT_A}/valid.pdf` }).success).toBe(true);

    expect(createPrescriptionSchema.safeParse({ storagePath: `${PATIENT_A}/../x.pdf` }).success).toBe(false);
    expect(createPrescriptionSchema.safeParse({ storagePath: `${PATIENT_A}/rx.pdf` }).success).toBe(true);
  });

  test('ingestReport blocks cross-patient storagePath and non-patient callers with 403', async () => {
    const resCross = mockRes();
    await ingestReport(
      {
        user: { id: PATIENT_A, role: 'patient' },
        validated: { storagePath: `${PATIENT_B}/stolen.pdf`, metrics: [], ocrStatus: 'success' },
        body: {},
      },
      resCross,
      jest.fn()
    );
    expect(resCross.statusCode).toBe(403);

    const resClinician = mockRes();
    await ingestReport(
      {
        user: { id: PATIENT_A, role: 'clinician' },
        validated: { storagePath: `${PATIENT_A}/file.pdf`, metrics: [], ocrStatus: 'success' },
        body: {},
      },
      resClinician,
      jest.fn()
    );
    expect(resClinician.statusCode).toBe(403);
  });

  test('addPrescription blocks cross-patient storagePath with 403', async () => {
    assertAppointmentAccess.mockResolvedValue({
      ok: true,
      appointment: { id: APPT_ID, patient_id: PATIENT_A },
    });

    const res = mockRes();
    await addPrescription(
      {
        params: { appointmentId: APPT_ID },
        user: { id: 'clinician-1', role: 'clinician' },
        validated: { storagePath: `${PATIENT_B}/other-rx.pdf` },
      },
      res,
      jest.fn()
    );
    expect(res.statusCode).toBe(403);
  });

  test('deleteReport does not call removeFile for unowned or traversal storage_path', async () => {
    removeFile.mockClear();
    supabaseAdmin.from.mockImplementation((table) => {
      if (table === 'lab_reports') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'rep-1',
                  patient_id: PATIENT_A,
                  storage_path: `${PATIENT_B}/foreign.pdf`,
                },
                error: null,
              }),
            }),
          }),
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      return {};
    });

    const res = mockRes();
    await deleteReport(
      { params: { reportId: 'rep-1' }, user: { id: PATIENT_A, role: 'patient' } },
      res,
      jest.fn()
    );
    expect(res.statusCode).toBe(204);
    expect(removeFile).not.toHaveBeenCalled();
  });
});
