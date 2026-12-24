const crypto = require('crypto');

// Only a signing key is retained, never request content.
// In production, ASSISTANT_CONTINUATION_SECRET should be configured; in local dev,
// fall back to a stable derived key if unset so hot-restarts don't drop active tracks.
function resolveKey() {
  if (process.env.ASSISTANT_CONTINUATION_SECRET) {
    return process.env.ASSISTANT_CONTINUATION_SECRET;
  }
  if (process.env.NODE_ENV !== 'production') {
    const seed = process.env.SUPABASE_JWT_SECRET || 'medbrief-dev-continuation-fallback';
    return crypto.createHash('sha256').update(seed).digest();
  }
  return crypto.randomBytes(32);
}

const key = resolveKey();
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function normalizeTrack(track) {
  if (!track || typeof track !== 'object') return undefined;
  const stepStatuses = Array.isArray(track.stepStatuses)
    ? track.stepStatuses.map((s, idx) => ({
        stepId: String(s?.stepId || `step_${idx}`),
        status: ['pending', 'in_progress', 'awaiting_confirm', 'done', 'failed', 'skipped'].includes(s?.status)
          ? s.status
          : 'pending',
        ...(s?.route ? { route: String(s.route).slice(0, 120) } : {}),
        updatedAt: Number(s?.updatedAt) || Date.now(),
      }))
    : [];
  return {
    trackId: String(track.trackId || crypto.randomUUID()),
    currentStepIndex: Math.max(0, Number(track.currentStepIndex) || 0),
    stepStatuses,
    ...(track.lastConfirmedRoute ? { lastConfirmedRoute: String(track.lastConfirmedRoute).slice(0, 120) } : {}),
    ...(track.lastExecutedActionId ? { lastExecutedActionId: String(track.lastExecutedActionId).slice(0, 120) } : {}),
  };
}

function issue(userId, message, state = {}) {
  const normalizedTrack = normalizeTrack(state.track);
  const payload = {
    ...state,
    ...(normalizedTrack ? { track: normalizedTrack } : {}),
    owner: digest(userId),
    request: digest(message),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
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

module.exports = { issue, read, digest, normalizeTrack };
