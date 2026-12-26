import { describe, it, expect, vi } from 'vitest';

vi.mock('../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

import { joinConsultSession } from '../services/consultAudio/consultClient.service';

describe('Patient Consultation Audio join validation', () => {
  it('rejects non-6-digit room codes before making network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(joinConsultSession('123')).rejects.toThrow(/6-digit/);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
