import { describe, it, expect, vi } from 'vitest';

vi.mock('../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

import { validateCommunityUsername } from '../services/communityService';
import {
  getQuestionsForWeek,
  isRedFlagAnswer,
  shouldInterceptConcern,
  computeGestationalWeek,
} from '../utils/prenatalQuestions';
import { getPregnancyMilestone } from '../components/home/PregnancyMilestoneCard';
import { joinConsultSession } from '../services/consultAudio/consultClient.service';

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

describe('3-Tier Prenatal Check-In rules', () => {
  it('filters questions by gestational week', () => {
    const early = getQuestionsForWeek(10);
    const late = getQuestionsForWeek(30);
    expect(early.some((q) => q.key === 'fetal_movement')).toBe(false);
    expect(late.some((q) => q.key === 'fetal_movement')).toBe(true);
  });

  it('flags red-flag answers accurately without diagnosing', () => {
    const late = getQuestionsForWeek(30);
    const movementQ = late.find((q) => q.key === 'fetal_movement');
    const bleedingQ = late.find((q) => q.key === 'bleeding_fluid_leak');
    expect(isRedFlagAnswer(movementQ, false)).toBe(true);
    expect(isRedFlagAnswer(movementQ, true)).toBe(false);
    expect(isRedFlagAnswer(bleedingQ, true)).toBe(true);
    expect(isRedFlagAnswer(bleedingQ, false)).toBe(false);
  });

  it('intercepts severe or emergency-keyword ad-hoc concerns', () => {
    expect(shouldInterceptConcern({ severity: 'severe', description: 'cramping' })).toBe(true);
    expect(shouldInterceptConcern({ severity: 'mild', description: 'sudden bleeding today' })).toBe(true);
    expect(shouldInterceptConcern({ severity: 'mild', description: 'mild lower back soreness' })).toBe(false);
  });

  it('computes gestational week from due date', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    const edd = '2026-08-10T00:00:00Z'; // 70 days (10 weeks) remaining -> week 30
    expect(computeGestationalWeek(edd, now)).toBe(30);
    expect(computeGestationalWeek(null, now)).toBeNull();
  });
});

describe('Pregnancy Milestone Card helper', () => {
  it('returns week-appropriate fruit milestones', () => {
    expect(getPregnancyMilestone(5).fruit).toBe('Poppy seed');
    expect(getPregnancyMilestone(20).fruit).toBe('Banana');
    expect(getPregnancyMilestone(40).fruit).toBe('Watermelon');
  });
});

describe('Patient Consultation Audio join validation', () => {
  it('rejects non-6-digit room codes before making network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(joinConsultSession('123')).rejects.toThrow(/6-digit/);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
