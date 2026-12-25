jest.mock('../../src/config/supabaseAdminClient', () => ({
  from: jest.fn(),
}));
jest.mock('../../src/services/invite.service', () => ({
  createAndSendInvite: jest.fn().mockResolvedValue({ inviteLink: 'https://synthetic.invalid/invite/tok', emailSent: true }),
}));
jest.mock('../../src/services/authUsers.service', () => ({
  findAuthUserByEmail: jest.fn(),
}));
jest.mock('../../src/services/access.service', () => ({
  assertAppointmentAccess: jest.fn(),
  clinicianHasPatient: jest.fn(),
}));

const supabaseAdmin = require('../../src/config/supabaseAdminClient');
const { findAuthUserByEmail } = require('../../src/services/authUsers.service');
const { clinicianHasPatient } = require('../../src/services/access.service');
const { createAppointment, listAppointments } = require('../../src/controllers/appointments.controller');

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

describe('appointments consent & invite expiry (#19)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('createAppointment does NOT link existing patient when alreadyTreating is false', async () => {
    findAuthUserByEmail.mockResolvedValue({ id: 'patient-1' });
    clinicianHasPatient.mockResolvedValue(false);

    let insertedAppt = null;
    supabaseAdmin.from.mockImplementation((table) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'patient-1', role: 'patient' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'appointments') {
        return {
          insert: (row) => {
            insertedAppt = row;
            return {
              select: () => ({
                single: async () => ({ data: { id: 'appt-1', ...row }, error: null }),
              }),
            };
          },
        };
      }
      return {};
    });

    const res = mockRes();
    await createAppointment(
      {
        user: { id: 'clinician-1', role: 'clinician' },
        validated: { patientEmail: 'patient@example.invalid', scheduledAt: '2026-12-30T10:00:00Z' },
      },
      res,
      jest.fn()
    );

    expect(res.statusCode).toBe(201);
    expect(insertedAppt.patient_id).toBeNull();
    expect(insertedAppt.status).toBe('invited');
    expect(res.body.patientLinked).toBe(false);
    expect(res.body.isReturningPatient).toBe(true);
  });

  test('createAppointment links returning patient immediately when alreadyTreating is true', async () => {
    findAuthUserByEmail.mockResolvedValue({ id: 'patient-1' });
    clinicianHasPatient.mockResolvedValue(true);

    let insertedAppt = null;
    supabaseAdmin.from.mockImplementation((table) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'patient-1', role: 'patient' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'appointments') {
        return {
          insert: (row) => {
            insertedAppt = row;
            return {
              select: () => ({
                single: async () => ({ data: { id: 'appt-2', ...row }, error: null }),
              }),
            };
          },
        };
      }
      return {};
    });

    const res = mockRes();
    await createAppointment(
      {
        user: { id: 'clinician-1', role: 'clinician' },
        validated: { patientEmail: 'patient@example.invalid', scheduledAt: '2026-12-30T10:00:00Z' },
      },
      res,
      jest.fn()
    );

    expect(res.statusCode).toBe(201);
    expect(insertedAppt.patient_id).toBe('patient-1');
    expect(insertedAppt.status).toBe('active');
    expect(res.body.patientLinked).toBe(true);
  });

  test('listAppointments escapes LIKE wildcards and skips expired invites', async () => {
    let ilikeArg = null;
    let gtCalled = false;
    let updateCalled = false;

    supabaseAdmin.from.mockImplementation((table) => {
      if (table === 'appointment_invites') {
        return {
          select: () => ({
            ilike: (_col, val) => {
              ilikeArg = val;
              return {
                is: () => ({
                  gt: async () => {
                    gtCalled = true;
                    // Return an expired invite to ensure JS defense-in-depth also skips it
                    return {
                      data: [
                        { id: 'inv-expired', appointment_id: 'appt-old', expires_at: '2020-01-01T00:00:00Z' },
                      ],
                      error: null,
                    };
                  },
                }),
              };
            },
          }),
          update: () => {
            updateCalled = true;
            return { in: async () => ({ error: null }) };
          },
        };
      }
      if (table === 'appointments') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
          update: () => {
            updateCalled = true;
            return { in: () => ({ is: async () => ({ error: null }) }) };
          },
        };
      }
      return {};
    });

    const res = mockRes();
    await listAppointments(
      { user: { id: 'patient-1', role: 'patient', email: 'a_b%c@example.invalid' } },
      res,
      jest.fn()
    );

    expect(ilikeArg).toBe('a\\_b\\%c@example.invalid');
    expect(gtCalled).toBe(true);
    expect(updateCalled).toBe(false);
    expect(res.body).toEqual([]);
  });
});
