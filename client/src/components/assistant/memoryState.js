/**
 * Pure helpers for tab-scoped assistant memory in AssistantDock (Slice 5).
 * Kept in React state only — never in localStorage or server storage.
 */

export const MEMORY_ITEMS = Number(import.meta.env?.VITE_ASSISTANT_MEMORY_ITEMS) || 10;
export const MEMORY_MAX_AGE_MIN = Number(import.meta.env?.VITE_ASSISTANT_MEMORY_MAX_AGE_MIN) || 120;

export function pruneMemory(entries = [], { now = Date.now(), maxItems = MEMORY_ITEMS, maxAgeMin = MEMORY_MAX_AGE_MIN } = {}) {
  if (!Array.isArray(entries)) return [];
  const maxAgeMs = maxAgeMin * 60 * 1000;
  return entries
    .filter((entry) => entry && typeof entry === 'object' && (!entry.at || now - entry.at <= maxAgeMs))
    .slice(-maxItems);
}

export function buildMemoryEntry({ message, patient = null, record = null, page = null, checklist = [], now = Date.now() }) {
  const cleanMessage = String(message || '').trim().slice(0, 600);
  if (!cleanMessage) return null;
  return {
    message: cleanMessage,
    patient: patient && (patient.id || patient.name)
      ? {
          ...(patient.id && { id: String(patient.id).slice(0, 100) }),
          ...(patient.name && { name: String(patient.name).slice(0, 120) }),
        }
      : null,
    record: record && record.kind && record.id
      ? { kind: record.kind, id: String(record.id).slice(0, 100) }
      : null,
    page: page ? String(page).slice(0, 80) : null,
    checklist: Array.isArray(checklist)
      ? checklist.slice(0, 8).map((c) => ({
          text: String(c?.text || c?.item || '').trim().slice(0, 160),
          done: Boolean(c?.done),
          ...(c?.reason && { reason: String(c.reason).trim().slice(0, 160) }),
        })).filter((c) => c.text)
      : [],
    at: now,
  };
}

export function appendMemory(entries = [], newEntry, options = {}) {
  const pruned = pruneMemory(entries, options);
  if (!newEntry) return pruned;
  return pruneMemory([...pruned, newEntry], options);
}

/** The server-resolved Q&A subject takes precedence over the page behind it. */
export function memoryEntryForReply({ reply, message, observedContext = null, page = null, now = Date.now() }) {
  if (reply?.type === 'answer' && reply.source !== 'clinical_record') return null;
  let context = observedContext;
  if (reply?.source === 'clinical_record') {
    if (reply.type !== 'answer' || !reply.memoryContext?.patient?.id) return null;
    context = reply.memoryContext;
  }
  return buildMemoryEntry({ message, patient: context?.patient || null,
    record: context?.record || null, page, checklist: reply?.checklist || [], now });
}

const TRACK_SESSION_KEY = 'medbrief_assistant_track_v1';

/**
 * Tab-scoped (sessionStorage) persistence for the active workflow cursor.
 * Stores only step IDs, statuses, and route paths — never patient names or clinical values.
 */
export function saveSessionTrack(track, storage = globalThis.sessionStorage) {
  try {
    if (!track || !Array.isArray(track.stepStatuses) || track.stepStatuses.length === 0) {
      storage?.removeItem(TRACK_SESSION_KEY);
      return;
    }
    const sanitized = {
      trackId: String(track.trackId || ''),
      currentStepIndex: Math.max(0, Number(track.currentStepIndex) || 0),
      lastConfirmedRoute: track.lastConfirmedRoute ? String(track.lastConfirmedRoute).slice(0, 120) : null,
      stepStatuses: track.stepStatuses.slice(0, 12).map((s, idx) => ({
        stepId: String(s?.stepId || `step_${idx}`),
        status: String(s?.status || 'pending'),
        ...(s?.route ? { route: String(s.route).slice(0, 120) } : {}),
        updatedAt: Number(s?.updatedAt) || Date.now(),
      })),
    };
    storage?.setItem(TRACK_SESSION_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }
}

export function loadSessionTrack(storage = globalThis.sessionStorage) {
  try {
    const raw = storage?.getItem(TRACK_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.stepStatuses) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSessionTrack(storage = globalThis.sessionStorage) {
  try {
    storage?.removeItem(TRACK_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

