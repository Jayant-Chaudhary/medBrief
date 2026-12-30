/**
 * Local-only auto-save for unsent community composer text.
 *
 * Pure helpers (no React, no network) so the save/restore/clear behaviour is
 * unit-testable without a DOM, matching communityData.js. Draft text is
 * stored only in this browser's localStorage, under a key scoped to the
 * caller-supplied context (community user + conversation) so drafts cannot
 * leak across accounts on a shared browser. Text is never logged and never
 * sent anywhere. Storage failures (private mode, quota) fail quietly: the
 * composer keeps working, the draft simply is not kept.
 */

export const DRAFT_AUTOSAVE_DELAY_MS = 400;

const STORAGE_PREFIX = 'medbrief.community-draft.';

export function draftStorageKey(contextId) {
  return contextId ? `${STORAGE_PREFIX}${contextId}` : '';
}

export function defaultDraftStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function loadDraft(storage, contextId) {
  if (!storage || !contextId) return '';
  try {
    const value = storage.getItem(draftStorageKey(contextId));
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

/**
 * Stores the draft text. Empty or whitespace-only text removes any saved
 * draft instead. Returns true only when text was actually written.
 */
export function saveDraft(storage, contextId, text) {
  if (!storage || !contextId) return false;
  if (!text || !String(text).trim()) {
    clearDraft(storage, contextId);
    return false;
  }
  try {
    storage.setItem(draftStorageKey(contextId), String(text));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(storage, contextId) {
  if (!storage || !contextId) return false;
  try {
    storage.removeItem(draftStorageKey(contextId));
    return true;
  } catch {
    return false;
  }
}

/**
 * Debounced saver for one composer. Typing in the same context only resets
 * the timer; switching context flushes the previous draft immediately;
 * `clear` drops any pending write and removes the stored draft (call it
 * only after a successful send — a failed send leaves the draft in place).
 */
export function createDraftAutosave(storage = defaultDraftStorage(), { delayMs = DRAFT_AUTOSAVE_DELAY_MS } = {}) {
  let timer = null;
  let pending = null; // { key, text } waiting for the debounce timer

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending) {
      const { key, text } = pending;
      pending = null;
      saveDraft(storage, key, text);
    }
  }

  function schedule(key, text) {
    if (!key) return;
    if (pending && pending.key === key) {
      pending.text = text;
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
      return;
    }
    flush();
    pending = { key, text };
    timer = setTimeout(flush, delayMs);
  }

  function cancel() {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  }

  function clear(key) {
    if (pending?.key === key) cancel();
    clearDraft(storage, key);
  }

  return { schedule, flush, cancel, clear };
}
