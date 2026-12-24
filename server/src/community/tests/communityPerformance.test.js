const express = require('express');
const request = require('supertest');
const { createCommunityRouter } = require('../router');

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

describe('community router caching and latency', () => {
  test('caches /resolve per token within TTL and invalidates on /enrol', async () => {
    const db = jest.fn().mockResolvedValue([]);
    const identity = jest.fn().mockResolvedValue({ proof: 'internal-only' });
    const safety = jest.fn().mockResolvedValue({ received: true });

    const app = express();
    app.use(express.json(), createCommunityRouter({ db, identity, safety, resolveCacheTtlMs: 30000 }));

    await request(app).get('/posts').set('Authorization', 'Bearer synthetic-tok');
    await request(app).get('/me').set('Authorization', 'Bearer synthetic-tok');
    await request(app).get('/care/threads').set('Authorization', 'Bearer synthetic-tok');

    // Only 1 /resolve call for 3 requests with the same token
    expect(identity).toHaveBeenCalledTimes(1);

    // Enrolment invalidates the cached capability
    await request(app)
      .post('/enrol')
      .set('Authorization', 'Bearer synthetic-tok')
      .send({ noticeVersion: 'v1' });
    await request(app).get('/me').set('Authorization', 'Bearer synthetic-tok');

    expect(identity).toHaveBeenCalledTimes(3);
  });

  test('caches /tags within TTL and invalidates on moderator tag update', async () => {
    const db = jest.fn().mockResolvedValue([{ id: '1', name: 'Support' }]);
    const identity = jest.fn().mockResolvedValue({ proof: 'internal-only' });
    const safety = jest.fn().mockResolvedValue({ text: 'Cleaned tag' });

    const app = express();
    app.use(express.json(), createCommunityRouter({ db, identity, safety, tagsCacheTtlMs: 15000 }));

    await request(app).get('/tags').set('Authorization', 'Bearer synthetic-tok');
    await request(app).get('/tags').set('Authorization', 'Bearer synthetic-tok');
    expect(db).toHaveBeenCalledTimes(1);

    await request(app)
      .post('/moderator/tags')
      .set('Authorization', 'Bearer synthetic-tok')
      .send({ slug: 'support', name: 'Support', active: true });
    await request(app).get('/tags').set('Authorization', 'Bearer synthetic-tok');

    // 1 initial /tags + 1 manage_tags + 1 refreshed /tags = 3
    expect(db).toHaveBeenCalledTimes(3);
  });

  test('synthetic benchmark shows latency reduction with caching enabled', async () => {
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));
    const makeApp = (opts) => {
      const db = jest.fn(async () => {
        await delay(10);
        return [];
      });
      const identity = jest.fn(async () => {
        await delay(15);
        return { proof: 'internal-only' };
      });
      const safety = jest.fn().mockResolvedValue({ received: true });
      const app = express();
      app.use(express.json(), createCommunityRouter({ db, identity, safety, ...opts }));
      return app;
    };

    const uncached = makeApp({ resolveCacheTtlMs: 0, tagsCacheTtlMs: 0 });
    const cached = makeApp({ resolveCacheTtlMs: 30000, tagsCacheTtlMs: 15000 });

    const measure = async (app, path) => {
      const times = [];
      for (let i = 0; i < 10; i++) {
        const t0 = performance.now();
        await request(app).get(path).set('Authorization', 'Bearer synthetic-bench');
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return { p50: percentile(times, 50), p95: percentile(times, 95) };
    };

    const before = await measure(uncached, '/tags');
    const after = await measure(cached, '/tags');

    expect(after.p50).toBeLessThan(before.p50);
  });
});
