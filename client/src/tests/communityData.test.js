import { describe, it, expect, vi } from 'vitest';
import {
  createRequestDeduper,
  loadCaseThread,
  loadCommunityWorkspace,
  mergeMessages,
} from '../pages/community/communityData.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function workspaceApi(delayMs) {
  return vi.fn(async (path) => {
    await wait(delayMs);
    if (path === '/me') return { professional: true };
    if (path === '/professional/cases') return [{ id: 'case-1' }];
    if (path === '/professional/queue') return [{ id: 'queue-1' }];
    if (path === '/professional/alerts') return [{ id: 'alert-1' }];
    if (path === '/professional/reveals') return [{ id: 'reveal-1' }];
    return [];
  });
}

describe('community data orchestration', () => {
  it('coalesces identical in-flight requests and forgets them afterwards', async () => {
    const task = vi.fn(async () => {
      await wait(5);
      return 'ok';
    });
    const dedupe = createRequestDeduper();

    const [first, second] = await Promise.all([dedupe('feed', task), dedupe('feed', task)]);
    expect(first).toBe('ok');
    expect(second).toBe('ok');
    expect(task).toHaveBeenCalledTimes(1);

    await dedupe('feed', task);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('loads the independent professional panels in parallel', async () => {
    const parallelStarted = performance.now();
    const parallel = await loadCommunityWorkspace(workspaceApi(25));
    const parallelMs = performance.now() - parallelStarted;

    const sequentialStarted = performance.now();
    const sequential = await loadCommunityWorkspace(workspaceApi(25), { parallel: false });
    const sequentialMs = performance.now() - sequentialStarted;

    expect(parallel.cases).toEqual([{ id: 'case-1' }]);
    expect(parallel.queue).toEqual([{ id: 'queue-1' }]);
    expect(parallel.alerts).toEqual([{ id: 'alert-1' }]);
    expect(parallel.reveals).toEqual([{ id: 'reveal-1' }]);
    expect(sequential.cases).toEqual(parallel.cases);
    expect(parallelMs).toBeLessThan(sequentialMs);
  });

  it('skips professional panels for a member without that role', async () => {
    const api = vi.fn(async (path) => {
      if (path === '/me') return { professional: false };
      return [];
    });

    const data = await loadCommunityWorkspace(api);
    expect(api).toHaveBeenCalledTimes(1);
    expect(data).toEqual({ me: { professional: false }, cases: [], queue: [], alerts: [], reveals: [] });
  });

  it('loads messages and revisions together and keeps the half that succeeds', async () => {
    const api = vi.fn(async (path) => {
      if (path.includes('/messages')) throw new Error('synthetic failure');
      return [{ id: 'revision-1' }];
    });

    const data = await loadCaseThread(api, { id: 'case-1', threadId: 'thread-1' });
    expect(data.messages).toEqual([]);
    expect(data.revisions).toEqual([{ id: 'revision-1' }]);
    expect(data.failed).toBe(true);
  });

  it('deduplicates older messages when paginating', () => {
    expect(mergeMessages(
      [{ id: 'm3' }, { id: 'm2' }],
      [{ id: 'm2' }, { id: 'm1' }]
    )).toEqual([{ id: 'm3' }, { id: 'm2' }, { id: 'm1' }]);
  });
});
