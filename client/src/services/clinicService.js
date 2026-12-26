import { request } from './apiClient';

export const clinicService = {
  async searchClinics({ lat, lng, radiusKm, search } = {}) {
    const params = new URLSearchParams();
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      params.set('lat', String(lat));
      params.set('lng', String(lng));
    }
    if (radiusKm) params.set('radiusKm', String(radiusKm));
    if (search?.trim()) params.set('search', search.trim());
    const qs = params.toString();
    return request(`/api/clinics${qs ? `?${qs}` : ''}`);
  },

  async requestAppointment({ clinicianId, preferredAt, reason }) {
    return request('/api/appointments/request', {
      method: 'POST',
      body: {
        clinicianId,
        preferredAt,
        ...(reason?.trim() ? { reason: reason.trim() } : {}),
      },
    });
  },
};
