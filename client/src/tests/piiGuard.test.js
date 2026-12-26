import { describe, expect, it } from 'vitest';
import { detectPii } from '../utils/piiGuard';

describe('detectPii', () => {
  it('returns no PII for clean anonymous text', () => {
    expect(detectPii('Follow-up needed for third trimester check-in.')).toEqual({
      hasPii: false,
      types: [],
    });
  });

  it('detects synthetic email addresses', () => {
    expect(detectPii('Reach out at synthetic.user@example.test for notes.')).toEqual({
      hasPii: true,
      types: ['email address'],
    });
  });

  it('detects synthetic phone numbers', () => {
    expect(detectPii('Call +91 90000 00000 after 5 PM.')).toEqual({
      hasPii: true,
      types: ['phone number'],
    });
  });

  it('detects both email and phone in the same text', () => {
    expect(detectPii('Contact test.patient@example.test or 555-019-2834.')).toEqual({
      hasPii: true,
      types: ['email address', 'phone number'],
    });
  });

  it('handles empty or non-string input safely', () => {
    expect(detectPii('')).toEqual({ hasPii: false, types: [] });
    expect(detectPii(null)).toEqual({ hasPii: false, types: [] });
  });
});