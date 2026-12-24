const crypto = require('crypto');

const TRACK_STATUS = Object.freeze({
  PENDING: 'pending',
  IN_PROGRESS: 'in_progress',
  AWAITING_CONFIRM: 'awaiting_confirm',
  DONE: 'done',
  FAILED: 'failed',
  SKIPPED: 'skipped',
});
const TRACK_STATUSES = Object.freeze(Object.values(TRACK_STATUS));
const MAX_TRACK_STEPS = 8;

// A missing secret must not silently change behaviour between restarts in
// development. Production keeps the previous fail-safe: a random key, so tokens
// expire on restart instead of becoming forgeable with a known development key.
const configuredSecret = process.env.ASSISTANT_CONTINUATION_SECRET;
const key = configuredSecret
  ? crypto.createHash('sha256').update(String(configuredSecret)).digest()
  : process.env.NODE_ENV === 'production'
    ? crypto.randomBytes(32)
    : crypto.createHash('sha256').update('medbrief-assistant-continuation-development-only').digest();

if (!configuredSecret && process.env.NODE_ENV !== 'test') {
  console.warn(
    process.env.NODE_ENV === 'production'
      ? '[assistant] ASSISTANT_CONTINUATION_SECRET is not set; continuation tokens will expire when the server restarts.'
      : '[assistant] ASSISTANT_CONTINUATION_SECRET is not set; using a development-only key. Set it in .env for stable continuation tokens across restarts.',
  );
}

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function stepIdFor(item, index) {
  return String(item?.stepId || item?.id || `task-${index}-${digest(item?.text || '').slice(0, 12)}`).slice(0, 80);
}

function statusForItem(item) {
  if (item?.done) return TRACK_STATUS.DONE;
  if (item?.reason) return TRACK_STATUS.FAILED;
  return TRACK_STATUS.PENDING;
}

function firstOpenIndex(statuses = []) {
  return statuses.findIndex((status) => status !== TRACK_STATUS.DONE && status !== TRACK_STATUS.SKIPPED);
}

function trackSteps(checklist = [], statuses = [], updatedAt = Date.now()) {
  return checklist.slice(0, MAX_TRACK_STEPS).map((item, index) => ({
    stepId: stepIdFor(item, index),
    status: statuses[index] || statusForItem(item),
    route: item?.route || null,
    updatedAt,
  }));
}

/**
 * Structured track state shared by the planner, navigator, continuation token
 * and the client plan runner. It deliberately holds ids, statuses and routes
 * only: never request text, patient names, transcripts or health values.
 */
function createTrack(checklist = [], { trackId = null, route = null, now = Date.now() } = {}) {
  const items = Array.isArray(checklist) ? checklist.slice(0, MAX_TRACK_STEPS) : [];
  items.forEach((item, index) => {
    item.stepId ||= stepIdFor(item, index);
    item.id ||= item.stepId;
  });
  const stepStatuses = items.map(statusForItem);
  const open = firstOpenIndex(stepStatuses);
  return {
    trackId: trackId || crypto.randomUUID(),
    currentStepIndex: open === -1 ? items.length : open,
    stepStatuses,
    steps: trackSteps(items, stepStatuses, now),
    lastConfirmedRoute: route || null,
    lastExecutedActionId: null,
    updatedAt: now,
  };
}

function normalizeTrack(track, checklist = [], { now = Date.now() } = {}) {
  const items = Array.isArray(checklist) ? checklist.slice(0, MAX_TRACK_STEPS) : [];
  items.forEach((item, index) => {
    item.stepId ||= stepIdFor(item, index);
    item.id ||= item.stepId;
  });
  const base = track && typeof track === 'object' ? track : {};
  const stepStatuses = items.map((item, index) => {
    const existing = base.stepStatuses?.[index];
    return TRACK_STATUSES.includes(existing) ? existing : statusForItem(item);
  });
  // The verified checklist is authoritative for terminal states.
  items.forEach((item, index) => {
    if (item.done) stepStatuses[index] = TRACK_STATUS.DONE;
    else if (item.reason && stepStatuses[index] !== TRACK_STATUS.DONE) stepStatuses[index] = TRACK_STATUS.FAILED;
  });
  let currentStepIndex = Number.isInteger(base.currentStepIndex) ? base.currentStepIndex : firstOpenIndex(stepStatuses);
  currentStepIndex = Math.max(0, Math.min(currentStepIndex, items.length));
  if (currentStepIndex < items.length && [TRACK_STATUS.DONE, TRACK_STATUS.SKIPPED].includes(stepStatuses[currentStepIndex])) {
    const open = firstOpenIndex(stepStatuses);
    currentStepIndex = open === -1 ? items.length : open;
  }
  const fallbackId = `track-${digest(items.map((item, index) => stepIdFor(item, index)).join('|')).slice(0, 16)}`;
  return {
    trackId: String(base.trackId || fallbackId).slice(0, 80),
    currentStepIndex,
    stepStatuses,
    steps: trackSteps(items, stepStatuses, now).map((step, index) => ({
      ...step,
      route: items[index]?.route || base.steps?.[index]?.route || step.route,
    })),
    lastConfirmedRoute: base.lastConfirmedRoute ? String(base.lastConfirmedRoute).slice(0, 160) : null,
    lastExecutedActionId: base.lastExecutedActionId ? String(base.lastExecutedActionId).slice(0, 80) : null,
    updatedAt: now,
  };
}

/**
 * Advances the cursor from verified checklist state and action results.
 * `awaitingConfirm` marks the current step while a Save/Send card is open.
 */
function syncTrack(track, checklist = [], { results = [], awaitingConfirm = false, route = null, now = Date.now() } = {}) {
  const next = normalizeTrack(track, checklist, { now });
  const open = firstOpenIndex(next.stepStatuses);
  if (open !== -1) {
    if (awaitingConfirm) next.stepStatuses[open] = TRACK_STATUS.AWAITING_CONFIRM;
    else if (next.stepStatuses[open] === TRACK_STATUS.PENDING) next.stepStatuses[open] = TRACK_STATUS.IN_PROGRESS;
  }
  const lastNav = [...results].reverse().find((result) =>
    result?.result === 'ok' && ['go', 'open_record', 'return_record'].includes(result.op) && (result.path || result.pageId));
  const lastNavRoute = lastNav ? String(lastNav.path || lastNav.pageId).slice(0, 160) : null;
  const lastNavIndex = Number.isInteger(lastNav?.itemIndex) ? lastNav.itemIndex : null;
  const routeStep = route ? String(route).slice(0, 160) : null;
  if (lastNav) next.lastConfirmedRoute = String(lastNav.path || lastNav.pageId).slice(0, 160);
  if (route) next.lastConfirmedRoute = String(route).slice(0, 160);
  const lastAction = [...results].reverse().find((result) => result?.actionId);
  if (lastAction) next.lastExecutedActionId = String(lastAction.actionId).slice(0, 80);
  next.currentStepIndex = firstOpenIndex(next.stepStatuses);
  if (next.currentStepIndex === -1) next.currentStepIndex = next.stepStatuses.length;
  next.steps = trackSteps(checklist, next.stepStatuses, now).map((step, index) => ({
    ...step,
    route: checklist[index]?.route
      || (index === lastNavIndex && lastNavRoute)
      || (index === open && routeStep)
      || next.steps[index]?.route
      || step.route,
  }));
  next.updatedAt = now;
  return next;
}

function markTrackStep(track, index, status, { route = null, actionId = null, now = Date.now() } = {}) {
  const synthetic = (track?.steps || []).map((step) => ({
    stepId: step.stepId,
    done: step.status === TRACK_STATUS.DONE,
    reason: step.status === TRACK_STATUS.FAILED ? 'failed' : null,
    route: step.route,
  }));
  const next = normalizeTrack(track, synthetic, { now });
  if (Number.isInteger(index) && index >= 0 && index < next.stepStatuses.length && TRACK_STATUSES.includes(status)) {
    next.stepStatuses[index] = status;
    next.steps[index] = { ...next.steps[index], status, ...(route && { route }), updatedAt: now };
  }
  if (route) next.lastConfirmedRoute = String(route).slice(0, 160);
  if (actionId) next.lastExecutedActionId = String(actionId).slice(0, 80);
  next.currentStepIndex = firstOpenIndex(next.stepStatuses);
  if (next.currentStepIndex === -1) next.currentStepIndex = next.stepStatuses.length;
  next.updatedAt = now;
  return next;
}

function formatTrackForPrompt(track, checklist = []) {
  if (!track?.stepStatuses?.length) return '';
  const current = track.currentStepIndex < checklist.length
    ? `Step ${track.currentStepIndex + 1} of ${checklist.length}`
    : 'All steps complete';
  return [
    `Track: ${track.trackId}`,
    `Current step: ${current}`,
    `Step statuses: ${track.stepStatuses.map((status, index) => `${index + 1}. ${status}`).join(', ')}`,
    `Last confirmed route: ${track.lastConfirmedRoute || '(none)'}`,
    `Last executed action: ${track.lastExecutedActionId || '(none)'}`,
  ].join('\n');
}

function issue(userId, message, state) {
  const body = Buffer.from(JSON.stringify({ ...state, owner: digest(userId), request: digest(message) })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', key).update(body).digest('base64url')}`;
}

function read(token, userId, message) {
  try {
    const [body, mac] = String(token || '').split('.');
    const expected = crypto.createHmac('sha256', key).update(body).digest();
    const supplied = Buffer.from(mac || '', 'base64url');
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
    const state = JSON.parse(Buffer.from(body, 'base64url').toString());
    return state.owner === digest(userId) && state.request === digest(message) ? state : null;
  } catch { return null; }
}

module.exports = {
  issue,
  read,
  digest,
  TRACK_STATUS,
  TRACK_STATUSES,
  MAX_TRACK_STEPS,
  createTrack,
  normalizeTrack,
  syncTrack,
  markTrackStep,
  formatTrackForPrompt,
};
