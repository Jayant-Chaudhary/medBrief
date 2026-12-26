const { z } = require('zod');

const nullableText = z.string().trim().max(200).nullish();

/** Fields any signed-in user may change about themselves. */
const baseProfileSchema = {
  fullName: z.string().trim().min(1).max(200).optional(),
  phone: nullableText,
};

const patientProfileSchema = z.object({
  ...baseProfileSchema,
  dateOfBirth: z.string().date().nullish(),
  dueDate: z.string().date().nullish(),
  bloodType: z.string().trim().max(10).nullish(),
  address: z.string().trim().max(500).nullish(),
  emergencyContactName: nullableText,
  emergencyContactPhone: nullableText,
});

const clinicianProfileSchema = z.object({
  ...baseProfileSchema,
  specialty: nullableText,
  licenseNumber: nullableText,
  stateMedicalCouncil: nullableText,
  clinicName: nullableText,
  clinicAddress: z.string().trim().max(500).nullish(),
  city: z.string().trim().max(120).nullish(),
  postalCode: z.string().trim().max(30).nullish(),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
  acceptingPatients: z.boolean().optional(),
});

/**
 * Verification status is granted by an administrator, never self-declared, so
 * `is_verified` is deliberately absent from the clinician schema above.
 */
module.exports = { patientProfileSchema, clinicianProfileSchema };
