import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

import { clinicService } from '../services/clinicService';
import { patientService } from '../services/patientService';

describe('clinicService & requested appointments (#38)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('passes lat, lng, radiusKm, and search query params to /api/clinics', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ clinics: [], radiusKm: 25 }),
    });

    await clinicService.searchClinics({ lat: 28.61, lng: 77.2, radiusKm: 25, search: 'Delhi' });
    const [url] = globalThis.fetch.mock.calls[0];
    expect(url).toContain('/api/clinics?');
    expect(url).toContain('lat=28.61');
    expect(url).toContain('lng=77.2');
    expect(url).toContain('radiusKm=25');
    expect(url).toContain('search=Delhi');
  });

  it('keeps requested appointments in upcoming list on HomePage', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => [
        { id: 'a1', status: 'requested', scheduled_at: '2026-12-30T10:00:00Z' },
        { id: 'a2', status: 'completed', scheduled_at: '2026-12-01T10:00:00Z' },
      ],
    });

    const res = await patientService.getAppointments();
    expect(res.upcoming.map((a) => a.id)).toEqual(['a1']);
    expect(res.past.map((a) => a.id)).toEqual(['a2']);
  });
});
