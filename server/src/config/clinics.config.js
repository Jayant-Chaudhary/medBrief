module.exports = {
  defaultRadiusKm: Number(process.env.CLINICS_DEFAULT_RADIUS_KM) || 25,
  maxRadiusKm: Number(process.env.CLINICS_MAX_RADIUS_KM) || 200,
};
