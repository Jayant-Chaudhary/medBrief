import { describe, it, expect } from 'vitest';
import {
  clearDraft,
  createDraftAutosave,
  draftStorageKey,
  loadDraft,
  saveDraft,
} from '../pages/community/draftAutosave.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Map-backed stand-in for window.localStorage (the test runner has no DOM).
function fakeStorage() {
  const entries = new Map();
  const writes = { set: 0, remove: 0 };
  return {
    entries,
    writes,
    getItem: (key) => (entries.has(key) ? entries.get(key) : null),
    setItem: (key, value) => { writes.set += 1; entries.set(key, String(value)); },
    removeItem: (key) => { writes.remove += 1; entries.delete(key); },
  };
}

describe('community draft auto-save (local only)', () => {
  it('restores a saved draft after a remount (new saver, same storage)', async () => {
    const storage = fakeStorage();
    const firstMount = createDraftAutosave(storage, { delayMs: 10 });
    firstMount.schedule('alice|thread-1', 'Synthetic unsent words');
    firstMount.flush();

    const remount = createDraftAutosave(storage, { delayMs: 10 });
    expect(loadDraft(storage, 'alice|thread-1')).toBe('Synthetic unsent words');
    expect(remount).toBeTruthy();
  });

  it('writes after the debounce delay without an explicit flush', async () => {
    const storage = fakeStorage();
    const autosave = createDraftAutosave(storage, { delayMs: 30 });
    autosave.schedule('alice|thread-1', 'Synthetic debounced draft');
    expect(loadDraft(storage, 'alice|thread-1')).toBe('');
    await wait(70);
    expect(loadDraft(storage, 'alice|thread-1')).toBe('Synthetic debounced draft');
  });

  it('coalesces rapid typing for one context into a single write', async () => {
    const storage = fakeStorage();
    const autosave = createDraftAutosave(storage, { delayMs: 30 });
    autosave.schedule('alice|thread-1', 'S');
    autosave.schedule('alice|thread-1', 'Synthetic');
    autosave.schedule('alice|thread-1', 'Synthetic typing');
    await wait(70);
    expect(loadDraft(storage, 'alice|thread-1')).toBe('Synthetic typing');
    expect(storage.writes.set).toBe(1);
  });

  it('flushes the previous context immediately when the composer switches context', () => {
    const storage = fakeStorage();
    const autosave = createDraftAutosave(storage, { delayMs: 1000 });
    autosave.schedule('alice|thread-1', 'Draft for thread one');
    autosave.schedule('alice|thread-2', 'Draft for thread two');
    expect(loadDraft(storage, 'alice|thread-1')).toBe('Draft for thread one');
    autosave.flush();
    expect(loadDraft(storage, 'alice|thread-2')).toBe('Draft for thread two');
  });

  it('cancel discards a pending write', async () => {
    const storage = fakeStorage();
    const autosave = createDraftAutosave(storage, { delayMs: 20 });
    autosave.schedule('alice|thread-1', 'Never saved');
    autosave.cancel();
    await wait(50);
    expect(loadDraft(storage, 'alice|thread-1')).toBe('');
  });

  it('clears the saved draft only after a successful publish', async () => {
    const storage = fakeStorage();
    const autosave = createDraftAutosave(storage, { delayMs: 10 });
    autosave.schedule('alice|thread-1', 'Synthetic ready text');
    autosave.flush();

    // Mirrors the composer's send path: clear is called only once the send resolves.
    const send = async () => ({ ok: true });
    await send();
    autosave.clear('alice|thread-1');
    expect(loadDraft(storage, 'alice|thread-1')).toBe('');
    expect(storage.getItem(draftStorageKey('alice|thread-1'))).toBeNull();
  });

  it('keeps the saved draft when publishing fails', async () => {
    const storage = fakeStorage();
    const autosave = createDraftAutosave(storage, { delayMs: 10 });
    autosave.schedule('alice|thread-1', 'Synthetic unsent words');
    autosave.flush();

    const failingSend = async () => { throw new Error('synthetic send failure'); };
    await expect(failingSend()).rejects.toThrow('synthetic send failure');
    // No clear() on the failure path, so the draft must still be restorable.
    expect(loadDraft(storage, 'alice|thread-1')).toBe('Synthetic unsent words');
  });

  it('overwrites an older draft and clears the key when the text is emptied', () => {
    const storage = fakeStorage();
    expect(saveDraft(storage, 'alice|thread-1', 'First version')).toBe(true);
    expect(saveDraft(storage, 'alice|thread-1', 'Second version')).toBe(true);
    expect(loadDraft(storage, 'alice|thread-1')).toBe('Second version');

    expect(saveDraft(storage, 'alice|thread-1', '')).toBe(false);
    expect(loadDraft(storage, 'alice|thread-1')).toBe('');
    expect(storage.getItem(draftStorageKey('alice|thread-1'))).toBeNull();

    saveDraft(storage, 'alice|thread-1', 'To be cleared');
    expect(clearDraft(storage, 'alice|thread-1')).toBe(true);
    expect(loadDraft(storage, 'alice|thread-1')).toBe('');
  });

  it('keeps drafts isolated per user and per conversation', () => {
    const storage = fakeStorage();
    saveDraft(storage, 'alice|thread-1', 'Alice thread one');
    saveDraft(storage, 'bob|thread-1', 'Bob thread one');
    saveDraft(storage, 'alice|thread-2', 'Alice thread two');

    expect(loadDraft(storage, 'alice|thread-1')).toBe('Alice thread one');
    expect(loadDraft(storage, 'bob|thread-1')).toBe('Bob thread one');
    expect(loadDraft(storage, 'alice|thread-2')).toBe('Alice thread two');

    clearDraft(storage, 'alice|thread-1');
    expect(loadDraft(storage, 'alice|thread-1')).toBe('');
    expect(loadDraft(storage, 'bob|thread-1')).toBe('Bob thread one');
    expect(loadDraft(storage, 'alice|thread-2')).toBe('Alice thread two');
  });

  it('is a safe no-op without a context or with storage unavailable', () => {
    const storage = fakeStorage();
    expect(saveDraft(storage, '', 'Synthetic')).toBe(false);
    expect(loadDraft(storage, '')).toBe('');
    expect(loadDraft(storage, null)).toBe('');
    expect(clearDraft(storage, '')).toBe(false);
    expect(storage.entries.size).toBe(0);

    expect(saveDraft(null, 'alice|thread-1', 'Synthetic')).toBe(false);
    expect(loadDraft(null, 'alice|thread-1')).toBe('');
    expect(clearDraft(null, 'alice|thread-1')).toBe(false);
  });

  it('never throws when storage itself fails', () => {
    const broken = {
      getItem: () => { throw new Error('synthetic storage failure'); },
      setItem: () => { throw new Error('synthetic quota failure'); },
      removeItem: () => { throw new Error('synthetic storage failure'); },
    };
    expect(saveDraft(broken, 'alice|thread-1', 'Synthetic')).toBe(false);
    expect(loadDraft(broken, 'alice|thread-1')).toBe('');
    expect(clearDraft(broken, 'alice|thread-1')).toBe(false);
    const autosave = createDraftAutosave(broken, { delayMs: 5 });
    expect(() => { autosave.schedule('alice|thread-1', 'Synthetic'); autosave.flush(); }).not.toThrow();
  });
});
