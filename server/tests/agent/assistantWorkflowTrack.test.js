const continuation = require('../../src/services/assistant/continuation');
const { advanceTrackState, buildNavigatorMessages } = require('../../src/services/assistant/agent/navigator');

describe('Assistant workflow track state & continuation (#5)', () => {
  test('continuation preserves structured track state and rejects tampered tokens', () => {
    const token = continuation.issue('user-1', 'open reports and check', {
      round: 2,
      track: {
        trackId: 'track-123',
        currentStepIndex: 1,
        lastConfirmedRoute: '/reports',
        lastExecutedActionId: 'act_1',
        stepStatuses: [
          { stepId: 'step_0', status: 'done', route: '/reports' },
          { stepId: 'step_1', status: 'in_progress', route: '/checkin' },
        ],
      },
    });

    const decoded = continuation.read(token, 'user-1', 'open reports and check');
    expect(decoded).toBeTruthy();
    expect(decoded.track.trackId).toBe('track-123');
    expect(decoded.track.currentStepIndex).toBe(1);
    expect(decoded.track.stepStatuses[0].status).toBe('done');
    expect(decoded.track.lastConfirmedRoute).toBe('/reports');

    expect(continuation.read(`${token}x`, 'user-1', 'open reports and check')).toBeNull();
    expect(continuation.read(token, 'user-2', 'open reports and check')).toBeNull();
  });

  test('advanceTrackState advances cursor deterministically without regressing done steps', () => {
    const initial = advanceTrackState(null, {
      checklist: [
        { text: 'Open reports', done: true },
        { text: 'Share with visit', done: false },
      ],
      results: [{ actionId: 'a1', result: 'ok' }],
      currentRoute: '/reports',
    });

    expect(initial.currentStepIndex).toBe(1);
    expect(initial.stepStatuses[0].status).toBe('done');
    expect(initial.stepStatuses[1].status).toBe('in_progress');
    expect(initial.lastConfirmedRoute).toBe('/reports');
    expect(initial.lastExecutedActionId).toBe('a1');
  });

  test('buildNavigatorMessages includes structured Workflow Track block when provided', () => {
    const msgs = buildNavigatorMessages({
      message: 'Finish check-in',
      checklist: [
        { text: 'Open reports', done: true },
        { text: 'Confirm symptoms', done: false },
      ],
      track: {
        trackId: 'trk-9',
        currentStepIndex: 1,
        lastConfirmedRoute: '/checkin/reports',
        stepStatuses: [
          { stepId: 'step_0', status: 'done', route: '/checkin/reports' },
          { stepId: 'step_1', status: 'in_progress', route: '/checkin/symptoms' },
        ],
      },
    });

    const userContent = msgs[1].content;
    expect(userContent).toContain('Workflow Track (trk-9): currentStepIndex=1');
    expect(userContent).toContain('[0] step_0: done (/checkin/reports)');
    expect(userContent).toContain('[1] step_1: in_progress (/checkin/symptoms)');
  });
});
