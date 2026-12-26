const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\d{5}[\s.-]?\d{5})\b/;

/**
 * Scans client-side text for accidental personal identifying information
 * (email addresses or phone numbers) before submission.
 *
 * @param {string} text
 * @returns {{ hasPii: boolean, types: string[] }}
 */
export function detectPii(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return { hasPii: false, types: [] };
  }

  const types = [];
  if (EMAIL_PATTERN.test(text)) types.push('email address');
  if (PHONE_PATTERN.test(text)) types.push('phone number');

  return { hasPii: types.length > 0, types };
}