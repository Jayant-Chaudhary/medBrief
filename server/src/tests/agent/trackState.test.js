const continuation = require('../../services/assistant/continuation');
const { buildNavigatorMessages, navigateRound } = require('../../services/assistant/agent/navigator');
const assistant = require('../../services/assistant/assistant.service');
const config = require('../../config/assistant.config');
const execution = require('../../services/assistant/execution');
const { planTrack } = require('../../services/assistant/agent/planner');
const { sanitizeMemory, formatMemoryForPrompt } = require('../../services/assistant/memory');

const now = 1900000000000;

describe('structured track state', () => {
  test('createTrack gives every step a stable id and starts at the first open item', () => {
    const checklist = [
      { text: 'Open schedule', done: true },
      { text: 'Open patients', done: false },
      { text: 'Write synthetic note', done: false },
    ];
    const track = continuation.createTrack(checklist, { route: '/clinician', now });
    expect(track.currentStepIndex).toBe(1);
    expect(track.stepStatuses).toEqual(['done', 'pending', 'pending']);
    expect(track.steps.map((step) => step.stepId)).toEqual(checklist.map((item) => item.id));
    expect(track.lastConfirmedRoute).toBe('/clinician');
    expect(track.updatedAt).toBe(now);
  });

  test('planTrack emits one pending step per planned checklist item', async () => {
    const provider = { complete: jest.fn(async () => JSON.stringify({ checklist: ['Open schedule', 'Finish the synthetic workflow'] })) };
    const planned = await planTrack('run the synthetic workflow and then finish the synthetic workflow', {
      provider, settings: { ...config, agentLoop: true }, route: '/clinician', now: () => now,
    });
    expect(planned.checklist.map((item) => item.text)).toEqual(['Open schedule', 'Finish the synthetic workflow']);
    expect(planned.track.stepStatuses).toEqual(['pending', 'pending']);
    expect(planned.track.steps).toHaveLength(2);
    expect(planned.track.lastConfirmedRoute).toBe('/clinician');
    expect(planned.track.currentStepIndex).toBe(0);
  });

  test('syncTrack advances from verified checklist state and records the last confirmed route', () => {
    const checklist = [
      { text: 'Open schedule', done: false },
      { text: 'Open patients', done: false },
    ];
    let track = continuation.createTrack(checklist, { now });
    track = continuation.syncTrack(track, [
      { ...checklist[0], done: true },
      checklist[1],
    ], {
      results: [{ actionId: '0:0', op: 'go', result: 'ok', path: '/clinician/schedule', itemIndex: 0 }],
      now: now + 1,
    });
    expect(track.currentStepIndex).toBe(1);
    expect(track.stepStatuses).toEqual(['done', 'in_progress']);
    expect(track.lastConfirmedRoute).toBe('/clinician/schedule');
    expect(track.steps[0].route).toBe('/clinician/schedule');
    expect(track.lastExecutedActionId).toBe('0:0');
    expect(track.updatedAt).toBe(now + 1);
  });

  test('awaiting_confirm and failed are explicit and keep the cursor on that step', () => {
    const checklist = [{ text: 'Save synthetic note', done: false }, { text: 'Open schedule', done: false }];
    let track = continuation.createTrack(checklist, { now });
    track = continuation.syncTrack(track, checklist, { awaitingConfirm: true, now });
    expect(track.stepStatuses).toEqual(['awaiting_confirm', 'pending']);
    expect(track.currentStepIndex).toBe(0);

    track = continuation.markTrackStep(track, 0, continuation.TRACK_STATUS.FAILED, { now });
    expect(track.stepStatuses).toEqual(['failed', 'pending']);
    expect(track.currentStepIndex).toBe(0);
  });

  test('a stopped checklist leaves the failed step current and keeps earlier routes', () => {
    const checklist = [
      { text: 'Open schedule', done: true },
      { text: 'Write synthetic note', done: false },
    ];
    const track = continuation.createTrack(checklist, { now });
    track.steps[0].route = '/clinician/schedule';
    const stopped = execution.stop(checklist, 'the synthetic action failed');
    const next = continuation.syncTrack(track, stopped.checklist, { now: now + 1 });
    expect(next.stepStatuses).toEqual(['done', 'failed']);
    expect(next.currentStepIndex).toBe(1);
    expect(next.steps[0].route).toBe('/clinician/schedule');
  });

  test('a timed-out request reports the failed step instead of an in-progress one', async () => {
    const result = await assistant.handleStep({
      message: 'run the synthetic workflow', role: 'clinician', userId: 'synthetic-doctor',
      currentPath: '/clinician', page: { elements: [] }, startedAt: 1,
      provider: { complete: jest.fn() }, settings: { ...config, agentLoop: true }, now: () => now,
    });
    expect(result.type).toBe('unsupported');
    expect(result.track.stepStatuses).toEqual(['failed']);
    expect(result.track.currentStepIndex).toBe(0);
  });

  test('tab memory keeps only the bounded track summary', () => {
    const [entry] = sanitizeMemory([{
      message: 'open the synthetic schedule',
      checklist: [{ text: 'Open schedule for Synthetic Person', done: true }],
      track: {
        trackId: 'track-synthetic', currentStepIndex: 1,
        stepStatuses: ['done', 'in_progress'], lastConfirmedRoute: '/clinician/schedule', updatedAt: now,
      },
      at: now,
    }], [], { now: now + 1, settings: config });
    expect(entry.track).toEqual({
      trackId: 'track-synthetic', currentStepIndex: 1,
      stepStatuses: ['done', 'in_progress'], lastConfirmedRoute: '/clinician/schedule', updatedAt: now,
    });
    const prompt = formatMemoryForPrompt([entry]);
    expect(prompt).toContain('[track: 2/2 done,in_progress]');
    expect(prompt).not.toContain('Track:');
  });

  test('a signed continuation round-trips the track and rejects another owner', () => {
    const checklist = [{ text: 'Open schedule', done: false }];
    const track = continuation.createTrack(checklist, { now });
    const token = continuation.issue('synthetic-doctor', 'open schedule', { round: 1, startedAt: now, checklist, track });
    const state = continuation.read(token, 'synthetic-doctor', 'open schedule');
    expect(state.track).toEqual(track);
    expect(continuation.read(token, 'synthetic-other', 'open schedule')).toBeNull();
    expect(continuation.read(`${token}x`, 'synthetic-doctor', 'open schedule')).toBeNull();
  });

  test('the navigator prompt uses track statuses and the tracked current step', () => {
    const checklist = [
      { text: 'Open schedule for Synthetic Person', done: true },
      { text: 'Write synthetic observation in notes', done: false },
    ];
    const track = continuation.markTrackStep(
      continuation.createTrack(checklist, { now }),
      1,
      continuation.TRACK_STATUS.AWAITING_CONFIRM,
      { now },
    );
    const messages = buildNavigatorMessages({ message: 'synthetic request', checklist, track, page: { elements: [] } });
    const prompt = messages.find((message) => message.role === 'user').content;
    expect(prompt).toContain('Track State (authoritative):');
    expect(prompt).toContain('Current step: Step 2 of 2');
    expect(prompt).toContain('Step statuses: 1. done, 2. awaiting_confirm');
    expect(prompt).toContain('Work on this item only: Write synthetic observation in notes');
  });

  test('handleStep keeps the same track and cursor across planning and acknowledgment rounds', async () => {
    const message = 'run the synthetic workflow and then finish the synthetic workflow';
    const userId = 'synthetic-doctor';
    const provider = {
      complete: jest.fn(async ({ schema, messages }) => {
        if (schema.properties.checklist) return JSON.stringify({ checklist: ['Open schedule', 'Finish the synthetic workflow'] });
        const prompt = messages.find((entry) => entry.role === 'user').content;
        const page = prompt.includes('[✓] Open schedule') ? 'patients' : 'schedule';
        return JSON.stringify({ status: 'continue', note: '', actions: [{ op: 'go', page }] });
      }),
    };
    const base = {
      message, role: 'clinician', userId, currentPath: '/clinician', page: { elements: [] },
      directory: async () => [], recordLookup: async () => null, settings: { ...config, agentLoop: true },
      provider, now: () => now,
    };
    const first = await assistant.handleStep(base);
    expect(first.type).toBe('navigate');
    expect(first.path).toBe('/clinician/schedule');
    expect(first.track.stepStatuses).toEqual(['in_progress', 'pending']);
    expect(first.track.currentStepIndex).toBe(0);
    const firstState = continuation.read(first.continuationToken, userId, message);
    expect(firstState.track).toEqual(first.track);

    const checkpoint = await assistant.handleStep({
      ...base, round: 1, mode: first.mode, continuationToken: first.continuationToken,
      acknowledgeOnly: true, results: [{ actionId: first.actionId, result: 'ok' }], currentPath: '/clinician/schedule',
    });
    expect(checkpoint.type).toBe('checkpoint');
    expect(checkpoint.checklist.map((item) => item.done)).toEqual([true, false]);
    expect(checkpoint.track.stepStatuses).toEqual(['done', 'in_progress']);
    expect(checkpoint.track.currentStepIndex).toBe(1);
    const checkpointState = continuation.read(checkpoint.continuationToken, userId, message);
    expect(checkpointState.track).toEqual(checkpoint.track);

    const next = await assistant.handleStep({
      ...base, round: 1, mode: checkpoint.mode, continuationToken: checkpoint.continuationToken,
      currentPath: '/clinician/schedule',
    });
    expect(next.type).toBe('navigate');
    expect(next.path).toBe('/clinician/patients');
    expect(next.track.stepStatuses).toEqual(['done', 'in_progress']);
    expect(next.track.currentStepIndex).toBe(1);
    const navigatorPrompt = provider.complete.mock.calls
      .map((call) => call[0].messages.find((entry) => entry.role === 'user').content)
      .find((prompt) => prompt.includes('Track State (authoritative):'));
    expect(navigatorPrompt).toContain('Current step: Step 2 of 2');
    expect(navigatorPrompt).toContain('Step statuses: 1. done, 2. in_progress');
    expect(navigatorPrompt).toContain('Work on this item only: Finish the synthetic workflow');
  });

  test('navigateRound follows the track cursor instead of an earlier unticked item', async () => {
    const checklist = [
      { text: 'Open schedule', done: false },
      { text: 'Open patients', done: false },
    ];
    const track = {
      ...continuation.createTrack(checklist, { now }),
      currentStepIndex: 1,
      stepStatuses: ['done', 'in_progress'],
    };
    const provider = { complete: jest.fn(async () => JSON.stringify({ status: 'continue', note: '', actions: [{ op: 'go', page: 'patients' }] })) };
    const outcome = await navigateRound({ message: 'open schedule then open patients', checklist, track, provider, page: { elements: [] }, settings: { ...require('../../config/assistant.config'), agentLoop: true } });
    const prompt = provider.complete.mock.calls[0][0].messages.find((message) => message.role === 'user').content;
    expect(prompt).toContain('Work on this item only: Open patients');
    expect(prompt).toContain('Current step: Step 2 of 2');
    expect(outcome.track).toBe(track);
  });
});
