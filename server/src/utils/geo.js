const EARTH_RADIUS_KM = 6371;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in kilometers between two coordinates.
 */
function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

/**
 * Filters verified clinics by text search and optional Haversine distance radius.
 * Never logs or mutates input coordinates.
 */
function filterAndSortClinics(clinics = [], { lat = null, lng = null, radiusKm = 25, search = '' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  const hasGeo = Number.isFinite(lat) && Number.isFinite(lng);

  const enriched = [];
  for (const clinic of clinics) {
    if (q) {
      const haystack = [
        clinic.clinicName,
        clinic.clinicAddress,
        clinic.city,
        clinic.postalCode,
        clinic.specialty,
        clinic.fullName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) continue;
    }

    if (hasGeo) {
      const dist = haversineDistanceKm(lat, lng, clinic.latitude, clinic.longitude);
      if (dist === null || dist > radiusKm) continue;
      enriched.push({ ...clinic, distanceKm: dist });
    } else {
      enriched.push({ ...clinic, distanceKm: null });
    }
  }

  if (hasGeo) {
    enriched.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  } else {
    enriched.sort((a, b) =>
      String(a.clinicName || a.fullName || '').localeCompare(String(b.clinicName || b.fullName || ''))
    );
  }

  return enriched;
}

module.exports = {
  haversineDistanceKm,
  filterAndSortClinics,
};
