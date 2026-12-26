const { haversineDistanceKm, filterAndSortClinics } = require('../utils/geo');

jest.mock('../config/supabaseAdminClient', () => ({
  from: jest.fn(),
}));
jest.mock('../services/invite.service', () => ({
  createAndSendInvite: jest.fn(),
}));
jest.mock('../services/authUsers.service', () => ({
  findAuthUserByEmail: jest.fn(),
}));
jest.mock('../services/access.service', () => ({
  assertAppointmentAccess: jest.fn(),
  clinicianHasPatient: jest.fn(),
}));

const supabaseAdmin = require('../config/supabaseAdminClient');
const { listVerifiedClinics } = require('../controllers/clinics.controller');
const { requestAppointment } = require('../controllers/appointments.controller');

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

describe('clinic discovery & distance filtering (#38)', () => {
  test('haversineDistanceKm calculates distance and handles invalid coordinates', () => {
    const dist = haversineDistanceKm(28.6139, 77.209, 28.5355, 77.391);
    expect(dist).toBeGreaterThan(15);
    expect(dist).toBeLessThan(25);
    expect(haversineDistanceKm(null, 77.2, 28.5, 77.3)).toBeNull();
  });

  test('filterAndSortClinics sorts nearest-first within radius and supports text fallback', () => {
    const clinics = [
      { clinicianId: 'c1', clinicName: 'Far Clinic', city: 'Noida', latitude: 28.5355, longitude: 77.391 },
      { clinicianId: 'c2', clinicName: 'Near Clinic', city: 'Delhi', latitude: 28.62, longitude: 77.21 },
      { clinicianId: 'c3', clinicName: 'Very Far Clinic', city: 'Jaipur', latitude: 26.9124, longitude: 75.7873 },
    ];

    const nearby = filterAndSortClinics(clinics, { lat: 28.6139, lng: 77.209, radiusKm: 25 });
    expect(nearby.map((c) => c.clinicianId)).toEqual(['c2', 'c1']);
    expect(nearby[0].distanceKm).toBeLessThan(nearby[1].distanceKm);

    const byCity = filterAndSortClinics(clinics, { search: 'jaipur' });
    expect(byCity.map((c) => c.clinicianId)).toEqual(['c3']);
  });

  test('listVerifiedClinics queries only verified and accepting clinicians', async () => {
    const eqMock = jest.fn();
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: eqMock,
    };
    eqMock
      .mockReturnValueOnce(chain)
      .mockResolvedValueOnce({
        data: [
          {
            profile_id: 'doc-1',
            specialty: 'Obstetrics',
            clinic_name: 'Sunrise Maternal Care',
            city: 'Delhi',
            latitude: 28.62,
            longitude: 77.21,
            accepting_patients: true,
            profiles: { id: 'doc-1', full_name: 'Dr. Synthetic' },
          },
        ],
        error: null,
      });
    supabaseAdmin.from.mockReturnValue(chain);

    const res = mockRes();
    await listVerifiedClinics({ query: { lat: '28.6139', lng: '77.2090', radiusKm: '10' } }, res, jest.fn());

    expect(eqMock).toHaveBeenCalledWith('is_verified', true);
    expect(eqMock).toHaveBeenCalledWith('accepting_patients', true);
    expect(res.body.clinics).toHaveLength(1);
    expect(res.body.clinics[0].clinicName).toBe('Sunrise Maternal Care');
  });

  test('requestAppointment creates a requested appointment and blocks duplicate open requests', async () => {
    // 1. Duplicate check returns existing request -> 409
    supabaseAdmin.from.mockImplementation((table) => {
      if (table === 'clinician_details') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { profile_id: 'doc-1', is_verified: true, accepting_patients: true },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'appointments') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 'existing-req' }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const dupRes = mockRes();
    await requestAppointment(
      {
        user: { id: 'pat-1', role: 'patient' },
        validated: { clinicianId: 'doc-1', preferredAt: '2026-12-30T10:00:00Z' },
      },
      dupRes,
      jest.fn()
    );
    expect(dupRes.statusCode).toBe(409);

    // 2. No duplicate -> creates appointment with status = 'requested'
    supabaseAdmin.from.mockImplementation((table) => {
      if (table === 'clinician_details') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { profile_id: 'doc-1', is_verified: true, accepting_patients: true },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'appointments') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          }),
          insert: (row) => ({
            select: () => ({
              single: async () => ({ data: { id: 'new-req', ...row }, error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const okRes = mockRes();
    await requestAppointment(
      {
        user: { id: 'pat-1', role: 'patient' },
        validated: { clinicianId: 'doc-1', preferredAt: '2026-12-30T10:00:00Z', reason: 'First prenatal checkup' },
      },
      okRes,
      jest.fn()
    );
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.status).toBe('requested');
  });
});
