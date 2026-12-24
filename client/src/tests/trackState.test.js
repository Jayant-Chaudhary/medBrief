import { describe, it, expect } from 'vitest';
import { TRACK_STATUS, createTrack, normalizeTrack, updateStepStatus, trackFromReply, nextStepIndex } from '../components/assistant/trackState';

const steps = [
  { actionId: 'open-schedule', label: 'Open schedule', path: '/clinician/schedule' },
  { actionId: 'open-patients', label: 'Open patients', path: '/clinician/patients' },
];

describe('client track state', () => {
  it('creates an explicit cursor and one status per step', () => {
    const track = createTrack(steps, { now: 1000 });
    expect(track.currentStepIndex).toBe(0);
    expect(track.stepStatuses).toEqual([TRACK_STATUS.PENDING, TRACK_STATUS.PENDING]);
    expect(track.steps.map((step) => step.stepId)).toEqual(['open-schedule', 'open-patients']);
    expect(track.steps[0].route).toBe('/clinician/schedule');
  });

  it('advances the cursor when a step completes and keeps the failed step current', () => {
    let track = createTrack(steps, { now: 1000 });
    track = updateStepStatus(track, 0, TRACK_STATUS.DONE, { route: '/clinician/schedule', now: 1001 });
    expect(track.currentStepIndex).toBe(1);
    expect(nextStepIndex(track)).toBe(1);
    track = updateStepStatus(track, 1, TRACK_STATUS.FAILED, { now: 1002 });
    expect(track.currentStepIndex).toBe(1);
    expect(track.stepStatuses).toEqual([TRACK_STATUS.DONE, TRACK_STATUS.FAILED]);
  });

  it('keeps awaiting_confirm resumable instead of treating a cancel as done', () => {
    let track = createTrack(steps, { now: 1000 });
    track = updateStepStatus(track, 0, TRACK_STATUS.AWAITING_CONFIRM, { now: 1001 });
    expect(track.currentStepIndex).toBe(0);
    expect(track.stepStatuses[0]).toBe(TRACK_STATUS.AWAITING_CONFIRM);
    const resumed = normalizeTrack(track, steps, { now: 1002 });
    expect(resumed.stepStatuses[0]).toBe(TRACK_STATUS.AWAITING_CONFIRM);
    expect(resumed.currentStepIndex).toBe(0);
  });

  it('adopts the server track when the reply has one and truncates to the local plan', () => {
    const serverTrack = {
      trackId: 'server-track',
      currentStepIndex: 1,
      stepStatuses: [TRACK_STATUS.DONE, TRACK_STATUS.IN_PROGRESS, TRACK_STATUS.PENDING],
      lastConfirmedRoute: '/clinician/schedule',
      updatedAt: 900,
    };
    const track = trackFromReply({ track: serverTrack }, steps, { now: 1000 });
    expect(track.trackId).toBe('server-track');
    expect(track.stepStatuses).toEqual([TRACK_STATUS.DONE, TRACK_STATUS.IN_PROGRESS]);
    expect(track.currentStepIndex).toBe(1);
    expect(track.lastConfirmedRoute).toBe('/clinician/schedule');
  });
});
