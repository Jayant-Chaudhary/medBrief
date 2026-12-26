import { describe, it, expect, vi } from 'vitest';

vi.mock('../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

import { validateCommunityUsername } from '../services/communityService';

describe('Patient Community username validation', () => {
  it('accepts valid anonymous usernames', () => {
    expect(validateCommunityUsername('sunny_mama_24')).toBeNull();
    expect(validateCommunityUsername('  calm_leaf  ')).toBeNull();
  });

  it('rejects reserved prefixes', () => {
    expect(validateCommunityUsername('doctor_jane')).not.toBeNull();
    expect(validateCommunityUsername('dr_smith')).not.toBeNull();
    expect(validateCommunityUsername('admin_user')).not.toBeNull();
    expect(validateCommunityUsername('medbrief_help')).not.toBeNull();
  });

  it('rejects 7 or more consecutive digits to protect phone numbers', () => {
    expect(validateCommunityUsername('mama1234567')).not.toBeNull();
  });

  it('rejects invalid characters or short names', () => {
    expect(validateCommunityUsername('ab')).not.toBeNull();
    expect(validateCommunityUsername('1starts_with_num')).not.toBeNull();
  });
});
