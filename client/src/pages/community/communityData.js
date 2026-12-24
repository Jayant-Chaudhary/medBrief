/**
 * Pure orchestration for the community workspace. Kept free of React and the
 * API client so the request shapes and parallelism are testable and can be
 * benchmarked without a browser.
 */

/** Coalesces identical in-flight work, then forgets it. */
export function createRequestDeduper() {
  const inFlight = new Map();
  return function dedupe(key, task) {
    if (inFlight.has(key)) return inFlight.get(key);
    const promise = Promise.resolve().then(task).finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  };
}

const optional = (task) => Promise.resolve().then(task).catch(() => []);

/**
 * Loads the workspace shell. `/me` must resolve first because it decides
 * whether the professional panels are needed. The four professional reads are
 * independent, so they run together instead of as a serial chain.
 */
export async function loadCommunityWorkspace(api, { parallel = true } = {}) {
  const me = await api('/me');
  if (!me?.professional) return { me, cases: [], queue: [], alerts: [], reveals: [] };

  const reads = {
    cases: () => api('/professional/cases'),
    queue: () => optional(() => api('/professional/queue')),
    alerts: () => optional(() => api('/professional/alerts')),
    reveals: () => optional(() => api('/professional/reveals')),
  };

  if (!parallel) {
    const data = {};
    for (const [key, read] of Object.entries(reads)) data[key] = await read();
    return { me, ...data };
  }

  const [cases, queue, alerts, reveals] = await Promise.all(Object.values(reads).map((read) => read()));
  return { me, cases, queue, alerts, reveals };
}

/**
 * Loads a case conversation and its revision history together. One failed
 * read returns the other half instead of blanking the whole thread.
 */
export async function loadCaseThread(api, item, { parallel = true } = {}) {
  const readMessages = () => api(`/care/threads/${item.threadId}/messages`);
  const readRevisions = () => api(`/professional/cases/${item.id}/revisions`);

  if (!parallel) {
    let messages = [];
    let revisions = [];
    let failed = false;
    try { messages = await readMessages(); } catch { failed = true; }
    try { revisions = await readRevisions(); } catch { failed = true; }
    return { messages, revisions, failed };
  }

  const [messagesResult, revisionsResult] = await Promise.allSettled([readMessages(), readRevisions()]);
  return {
    messages: messagesResult.status === 'fulfilled' ? messagesResult.value : [],
    revisions: revisionsResult.status === 'fulfilled' ? revisionsResult.value : [],
    failed: messagesResult.status === 'rejected' || revisionsResult.status === 'rejected',
  };
}

/** Appends older messages without duplicating a row returned twice. */
export function mergeMessages(existing = [], older = []) {
  const seen = new Set(existing.map((message) => message.id));
  return [...existing, ...older.filter((message) => !seen.has(message.id))];
}
