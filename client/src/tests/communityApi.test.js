import { describe, it, expect, vi } from 'vitest';
import { createCommunityApi } from '../pages/community/communityApi.js';

vi.mock('../services/apiClient', () => ({ request: vi.fn() }));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('community API client', () => {
  it('deduplicates reads and writes and keeps one request key per write', async () => {
    const requestFn = vi.fn(async (path, options) => {
      await wait(5);
      return { path, options };
    });
    const api = createCommunityApi(requestFn);

    const [first, second] = await Promise.all([
      api('/posts', { title: 'Synthetic', body: 'Synthetic text' }),
      api('/posts', { title: 'Synthetic', body: 'Synthetic text' }),
    ]);
    expect(requestFn).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    expect(first.options.body.requestKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.options.body.title).toBe('Synthetic');

    await Promise.all([api('/me'), api('/me')]);
    expect(requestFn).toHaveBeenCalledTimes(2);
  });

  it('can bypass read coalescing when a mutation needs fresh data', async () => {
    const requestFn = vi.fn(async () => {
      await wait(5);
      return [];
    });
    const api = createCommunityApi(requestFn);

    await Promise.all([
      api('/professional/cases'),
      api('/professional/cases'),
      api('/professional/cases', undefined, { fresh: true }),
    ]);
    expect(requestFn).toHaveBeenCalledTimes(2);
  });

  it('does not let a caller replace the generated idempotency key', async () => {
    const requestFn = vi.fn(async (path, options) => options);
    const api = createCommunityApi(requestFn);
    const result = await api('/posts', { body: 'Synthetic text', requestKey: 'caller-supplied' });
    expect(result.body.requestKey).not.toBe('caller-supplied');
    expect(result.body.requestKey).toMatch(/^[0-9a-f-]{36}$/);
  });
});
