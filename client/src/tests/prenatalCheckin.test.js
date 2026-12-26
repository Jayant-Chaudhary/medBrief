import { describe, it, expect } from 'vitest';
import {
  getQuestionsForWeek,
  isRedFlagAnswer,
  shouldInterceptConcern,
  computeGestationalWeek,
} from '../utils/prenatalQuestions';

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
