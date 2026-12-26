const supabaseAdmin = require('../config/supabaseAdminClient');
const clinicsConfig = require('../config/clinics.config');
const { filterAndSortClinics } = require('../utils/geo');

async function listVerifiedClinics(req, res, next) {
  try {
    const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
    const rawLng = req.query.lng !== undefined ? Number(req.query.lng) : null;
    const lat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : null;
    const lng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : null;

    const requestedRadius = req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : clinicsConfig.defaultRadiusKm;
    const radiusKm = Number.isFinite(requestedRadius) && requestedRadius > 0
      ? Math.min(requestedRadius, clinicsConfig.maxRadiusKm)
      : clinicsConfig.defaultRadiusKm;

    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const { data, error } = await supabaseAdmin
      .from('clinician_details')
      .select(
        'profile_id, specialty, clinic_name, clinic_address, city, postal_code, latitude, longitude, accepting_patients, profiles!inner ( id, full_name )'
      )
      .eq('is_verified', true)
      .eq('accepting_patients', true);

    if (error) throw error;

    const normalized = (data || []).map((row) => ({
      clinicianId: row.profile_id,
      fullName: row.profiles?.full_name || 'Verified Clinician',
      specialty: row.specialty || 'Obstetrics & Gynecology',
      clinicName: row.clinic_name || row.profiles?.full_name || 'Verified Clinic',
      clinicAddress: row.clinic_address || null,
      city: row.city || null,
      postalCode: row.postal_code || null,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      acceptingPatients: Boolean(row.accepting_patients),
    }));

    const clinics = filterAndSortClinics(normalized, { lat, lng, radiusKm, search });
    res.json({ clinics, radiusKm });
  } catch (err) {
    next(err);
  }
}

module.exports = { listVerifiedClinics };
