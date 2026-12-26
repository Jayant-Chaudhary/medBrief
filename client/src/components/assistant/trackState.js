/**
 * Structured, resumable workflow state shared by the assistant planner,
 * navigator and plan runner.
 *
 * Only ids, statuses and routes live here. Request text, patient names,
 * transcripts and health values never do, and nothing is written to
 * localStorage or sessionStorage.
 */

export const TRACK_STATUS = Object.freeze({
  PENDING: 'pending',
  IN_PROGRESS: 'in_progress',
  AWAITING_CONFIRM: 'awaiting_confirm',
  DONE: 'done',
  FAILED: 'failed',
  SKIPPED: 'skipped',
});

export const TRACK_STATUSES = Object.freeze(Object.values(TRACK_STATUS));
const MAX_STEPS = 20;

const randomId = () => globalThis.crypto?.randomUUID?.() || `track-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function stepIdFor(step, index) {
  return String(step?.stepId || step?.actionId || step?.id || `step-${index}`).slice(0, 80);
}

function routeFor(step) {
  const route = step?.route || step?.path || null;
  return route ? String(route).slice(0, 160) : null;
}

function firstOpenIndex(statuses = []) {
  return statuses.findIndex((status) => status !== TRACK_STATUS.DONE && status !== TRACK_STATUS.SKIPPED);
}

function buildSteps(items, statuses, updatedAt) {
  return items.map((step, index) => ({
    stepId: stepIdFor(step, index),
    status: statuses[index] || TRACK_STATUS.PENDING,
    route: routeFor(step),
    updatedAt,
  }));
}

export function createTrack(steps = [], { trackId = null, now = Date.now() } = {}) {
  const items = Array.isArray(steps) ? steps.slice(0, MAX_STEPS) : [];
  const stepStatuses = items.map(() => TRACK_STATUS.PENDING);
  return {
    trackId: trackId || randomId(),
    currentStepIndex: 0,
    stepStatuses,
    steps: buildSteps(items, stepStatuses, now),
    lastConfirmedRoute: null,
    lastExecutedActionId: null,
    updatedAt: now,
  };
}

export function normalizeTrack(track, steps = [], { now = Date.now() } = {}) {
  const items = Array.isArray(steps) ? steps.slice(0, MAX_STEPS) : [];
  const base = track && typeof track === 'object' ? track : {};
  const stepStatuses = items.map((_, index) => {
    const existing = base.stepStatuses?.[index];
    return TRACK_STATUSES.includes(existing) ? existing : TRACK_STATUS.PENDING;
  });
  let currentStepIndex = Number.isInteger(base.currentStepIndex) ? base.currentStepIndex : firstOpenIndex(stepStatuses);
  currentStepIndex = Math.max(0, Math.min(currentStepIndex, items.length));
  if (currentStepIndex < items.length && [TRACK_STATUS.DONE, TRACK_STATUS.SKIPPED].includes(stepStatuses[currentStepIndex])) {
    const open = firstOpenIndex(stepStatuses);
    currentStepIndex = open === -1 ? items.length : open;
  }
  return {
    trackId: String(base.trackId || randomId()).slice(0, 80),
    currentStepIndex,
    stepStatuses,
    steps: buildSteps(items, stepStatuses, now),
    lastConfirmedRoute: base.lastConfirmedRoute ? String(base.lastConfirmedRoute).slice(0, 160) : null,
    lastExecutedActionId: base.lastExecutedActionId ? String(base.lastExecutedActionId).slice(0, 80) : null,
    updatedAt: now,
  };
}

export function updateStepStatus(track, index, status, { route = null, actionId = null, now = Date.now() } = {}) {
  const base = normalizeTrack(track, track?.steps || [], { now });
  if (Number.isInteger(index) && index >= 0 && index < base.stepStatuses.length && TRACK_STATUSES.includes(status)) {
    base.stepStatuses[index] = status;
    base.steps[index] = {
      ...base.steps[index],
      status,
      ...(route && { route: String(route).slice(0, 160) }),
      updatedAt: now,
    };
  }
  if (route) base.lastConfirmedRoute = String(route).slice(0, 160);
  if (actionId) base.lastExecutedActionId = String(actionId).slice(0, 80);
  const open = firstOpenIndex(base.stepStatuses);
  base.currentStepIndex = open === -1 ? base.stepStatuses.length : open;
  base.updatedAt = now;
  return base;
}

export function trackFromReply(reply, steps = [], { now = Date.now() } = {}) {
  const items = Array.isArray(steps) ? steps : [];
  if (reply?.track && Array.isArray(reply.track.stepStatuses)) {
    return normalizeTrack(reply.track, items, { now });
  }
  return normalizeTrack(createTrack(items, { now }), items, { now });
}

export function nextStepIndex(track) {
  return Number.isInteger(track?.currentStepIndex) ? track.currentStepIndex : 0;
}

export function isTrackPaused(track) {
  return (track?.stepStatuses || []).some((status) =>
    status === TRACK_STATUS.AWAITING_CONFIRM || status === TRACK_STATUS.FAILED || status === TRACK_STATUS.IN_PROGRESS);
}
