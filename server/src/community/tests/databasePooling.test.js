const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createDatabase,
  CommunityError,
  getPoolStats,
  closeAllPools,
} = require('../database');

const PRIVACY_OK = { rows: [{ privacy_logging_ok: true }] };
const PRIVACY_BAD = { rows: [{ privacy_logging_ok: false }] };

function makeFakePoolClass(handler) {
  const instances = [];

  class FakePool extends EventEmitter {
    constructor(config) {
      super();
      this.config = config;
      this.ended = false;
      this.endCalls = 0;
      this.totalCount = 0;
      this.idleCount = 0;
      this.waitingCount = 0;
      this.clients = [];
      this.connectCalls = 0;
      this.inFlight = 0;
      this.maxObservedInFlight = 0;
      this.queue = [];
      instances.push(this);
    }

    async connect() {
      this.connectCalls += 1;
      if (this.inFlight >= this.config.max) {
        this.waitingCount += 1;
        await new Promise((resolve) => this.queue.push(resolve));
        this.waitingCount -= 1;
      }
      this.inFlight += 1;
      this.totalCount = Math.max(this.totalCount, this.inFlight);
      if (this.inFlight > this.maxObservedInFlight) {
        this.maxObservedInFlight = this.inFlight;
      }

      const pool = this;
      const client = {
        queries: [],
        releaseCalls: [],
        release(destroy = false) {
          this.releaseCalls.push(destroy);
          pool.inFlight -= 1;
          if (destroy && pool.totalCount > 0) pool.totalCount -= 1;
          const next = pool.queue.shift();
          if (next) next();
        },
        async query(sqlOrObj) {
          const text = typeof sqlOrObj === 'string' ? sqlOrObj : sqlOrObj.text;
          const values = typeof sqlOrObj === 'string' ? [] : (sqlOrObj.values || []);
          this.queries.push({ text, values });
          return handler({ text, values, client, pool });
        },
      };
      this.clients.push(client);
      return client;
    }

    async end() {
      this.ended = true;
      this.endCalls += 1;
    }
  }

  return { FakePool, instances };
}

describe('community pooled database adapter', () => {
  afterEach(async () => {
    await closeAllPools();
  });

  test('rejects missing URL, malformed URL, unsupported protocol, and non-allowlisted functions', async () => {
    const { FakePool, instances } = makeFakePoolClass(() => PRIVACY_OK);
    const empty = createDatabase('', { Pool: FakePool });
    await expect(empty('community_private.notice_api')).rejects.toMatchObject({ status: 503, code: 'community_unavailable' });

    const badUrl = createDatabase('http://not-postgres.invalid/db', { Pool: FakePool });
    await expect(badUrl('community_private.notice_api')).rejects.toMatchObject({ status: 503, code: 'community_unavailable' });

    const badSql = createDatabase('postgresql://api_user:secret@127.0.0.1:5432/postgres', { Pool: FakePool });
    await expect(badSql('select 1', [])).rejects.toMatchObject({ status: 503, code: 'community_unavailable' });
    await expect(badSql('community_private.read_api; DROP TABLE community.posts', [])).rejects.toMatchObject({ status: 503, code: 'community_unavailable' });

    expect(instances).toHaveLength(0);
  });

  test('enforces strict TLS verification by default for remote hosts and explicit sslmode values', async () => {
    const { FakePool, instances } = makeFakePoolClass(({ text }) => (
      text.includes('privacy_logging_ok') ? PRIVACY_OK : { rows: [{ result: { ok: true } }] }
    ));

    const remoteDefault = createDatabase('postgresql://u:p@db.example.invalid:5432/postgres', { Pool: FakePool });
    await remoteDefault('community_private.notice_api');
    expect(instances[0].config.ssl).toEqual({ rejectUnauthorized: true });

    const sslRequire = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=require', { Pool: FakePool });
    await sslRequire('community_private.notice_api');
    expect(instances[1].config.ssl).toEqual({ rejectUnauthorized: true });

    const sslVerifyFull = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=verify-full', { Pool: FakePool });
    await sslVerifyFull('community_private.notice_api');
    expect(instances[2].config.ssl).toEqual({ rejectUnauthorized: true });

    const sslDisable = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=disable', { Pool: FakePool });
    await sslDisable('community_private.notice_api');
    expect(instances[3].config.ssl).toBe(false);

    const localDefault = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres', { Pool: FakePool });
    await localDefault('community_private.notice_api');
    expect(instances[4].config.ssl).toBe(false);

    const badMode = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=invalid', { Pool: FakePool });
    await expect(badMode('community_private.notice_api')).rejects.toMatchObject({ status: 503, code: 'community_unavailable' });

    const caFile = path.join(os.tmpdir(), `medbrief-ca-${Date.now()}.pem`);
    fs.writeFileSync(caFile, 'SYNTHETIC-CA-CERT');
    try {
      const withCa = createDatabase(
        `postgresql://u:p@db.example.invalid:5432/postgres?sslmode=verify-full&sslrootcert=${encodeURIComponent(caFile)}`,
        { Pool: FakePool },
      );
      await withCa('community_private.notice_api');
      expect(instances[5].config.ssl).toEqual({ rejectUnauthorized: true, ca: 'SYNTHETIC-CA-CERT' });
    } finally {
      fs.unlinkSync(caFile);
    }

    const missingCa = createDatabase(
      'postgresql://u:p@db.example.invalid:5432/postgres?sslmode=verify-full&sslrootcert=/does/not/exist/ca.pem',
      { Pool: FakePool },
    );
    await expect(missingCa('community_private.notice_api')).rejects.toMatchObject({ status: 503, code: 'community_unavailable' });
  });

  test('runs parameterless privacy guard BEFORE sending function call and destroys client on unsafe logging', async () => {
    const { FakePool, instances } = makeFakePoolClass(() => PRIVACY_BAD);
    const db = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=disable', { Pool: FakePool, role: 'api' });

    await expect(db('community_private.read_api', ['secret-proof', 'me', { sensitive: 'value' }]))
      .rejects.toMatchObject({ status: 503, code: 'community_unavailable' });

    const client = instances[0].clients[0];
    expect(client.queries).toHaveLength(1);
    expect(client.queries[0].values).toEqual([]);
    expect(client.queries[0].text).toContain('log_statement');
    expect(client.queries[0].text).toContain('log_min_error_statement');
    expect(client.queries[0].text).not.toContain('secret-proof');
    expect(client.releaseCalls).toEqual([true]);
  });

  test('binds parameters with explicit casts and never interpolates values into SQL', async () => {
    const { FakePool, instances } = makeFakePoolClass(({ text }) => (
      text.includes('privacy_logging_ok') ? PRIVACY_OK : { rows: [{ result: { ok: true } }] }
    ));
    const db = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=disable', { Pool: FakePool });

    await db('identity_private.issue_capability', ['10000000-0000-4000-8000-000000000001', null]);
    await db('community_private.finish_push', ['10000000-0000-4000-8000-000000000001', true]);
    await db('community_private.read_api', ["proof'; DROP TABLE x;--", 'feed', { tag: 'abc' }]);

    const q1 = instances[0].clients[0].queries[1];
    expect(q1.text).toBe('SELECT identity_private.issue_capability($1::uuid, $2::text) AS result');
    expect(q1.values).toEqual(['10000000-0000-4000-8000-000000000001', null]);

    const q2 = instances[0].clients[1].queries[1];
    expect(q2.text).toBe('SELECT community_private.finish_push($1::uuid, $2::boolean) AS result');
    expect(q2.values).toEqual(['10000000-0000-4000-8000-000000000001', 'true']);

    const q3 = instances[0].clients[2].queries[1];
    expect(q3.text).toBe('SELECT community_private.read_api($1::text, $2::text, $3::jsonb) AS result');
    expect(q3.values).toEqual(["proof'; DROP TABLE x;--", 'feed', '{"tag":"abc"}']);
    expect(q3.text).not.toContain('DROP TABLE');

    for (const c of instances[0].clients) {
      expect(c.releaseCalls).toEqual([false]);
    }
  });

  test('maps SQLSTATE codes without leaking raw PostgreSQL messages or details and releases once', async () => {
    const cases = [
      ['42501', 403, 'community_access_denied', false],
      ['P0002', 404, 'community_request_failed', false],
      ['23505', 409, 'community_request_failed', false],
      ['22023', 400, 'community_request_failed', false],
      ['22P02', 400, 'community_request_failed', false],
      ['23503', 400, 'community_request_failed', false],
      ['55000', 503, 'community_request_failed', false],
      ['08006', 503, 'community_request_failed', true],
      ['57P01', 503, 'community_request_failed', true],
    ];

    for (const [sqlstate, status, code, shouldDestroy] of cases) {
      const { FakePool, instances } = makeFakePoolClass(({ text }) => {
        if (text.includes('privacy_logging_ok')) return PRIVACY_OK;
        const err = new Error('PRIVATE_SENTINEL_NAME secret_phone_9999999999');
        err.code = sqlstate;
        err.detail = 'SECRET_DETAIL';
        throw err;
      });
      const db = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=disable', { Pool: FakePool });
      let caught;
      try {
        await db('community_private.read_api', ['proof', 'me', {}]);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(CommunityError);
      expect(caught.status).toBe(status);
      expect(caught.code).toBe(code);
      expect(caught.cause).toBeUndefined();
      expect(caught.message).not.toMatch(/PRIVATE_SENTINEL|9999999999|SECRET_DETAIL/);
      expect(instances[0].clients[0].releaseCalls).toEqual([shouldDestroy]);
    }
  });

  test('destroys client on oversized response and releases exactly once', async () => {
    const oversized = makeFakePoolClass(({ text }) => (
      text.includes('privacy_logging_ok') ? PRIVACY_OK : { rows: [{ result: 'x'.repeat(200) }] }
    ));
    const dbSmallCap = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=disable', {
      Pool: oversized.FakePool,
      maxResponseBytes: 100,
    });
    await expect(dbSmallCap('community_private.notice_api'))
      .rejects.toMatchObject({ status: 503, code: 'community_request_failed' });
    expect(oversized.instances[0].clients[0].releaseCalls).toEqual([true]);
  });

  test('uses one authoritative client-side timeout, keeps statement_timeout, and destroys timed-out client once', async () => {
    let rejectLateQuery;
    const slow = makeFakePoolClass(({ text }) => {
      if (text.includes('privacy_logging_ok')) return PRIVACY_OK;
      return new Promise((_, reject) => {
        rejectLateQuery = reject;
      });
    });
    const dbFastTimeout = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres?sslmode=disable', {
      Pool: slow.FakePool,
      statementTimeoutMs: 12345,
      queryTimeoutMs: 25,
    });
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      await expect(dbFastTimeout('community_private.notice_api'))
        .rejects.toMatchObject({ status: 503, code: 'community_request_failed' });

      // No competing pg driver query_timeout; server-side statement_timeout is kept.
      expect(slow.instances[0].config.query_timeout).toBeUndefined();
      expect(slow.instances[0].config.statement_timeout).toBe(12345);
      expect(slow.instances[0].clients[0].releaseCalls).toEqual([true]);

      // Simulate the losing driver promise rejecting after timeout.
      rejectLateQuery(new Error('Query read timeout'));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(slow.instances[0].clients[0].releaseCalls).toEqual([true]);
      expect(unhandled).toHaveLength(0);
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
    }
  });

  test('keeps four strictly separate pools with distinct credentials per role', async () => {
    const { FakePool, instances } = makeFakePoolClass(({ text }) => (
      text.includes('privacy_logging_ok') ? PRIVACY_OK : { rows: [{ result: [] }] }
    ));

    const apiDb = createDatabase('postgresql://medbrief_api_login:pw1@127.0.0.1:5432/postgres', { Pool: FakePool, role: 'api', max: 4 });
    const identityDb = createDatabase('postgresql://medbrief_identity_login:pw2@127.0.0.1:5432/postgres', { Pool: FakePool, role: 'identity', max: 3 });
    const safetyDb = createDatabase('postgresql://medbrief_safety_login:pw3@127.0.0.1:5432/postgres', { Pool: FakePool, role: 'safety', max: 2 });
    const jobsDb = createDatabase('postgresql://medbrief_jobs_login:pw4@127.0.0.1:5432/postgres', { Pool: FakePool, role: 'jobs', max: 2 });

    await Promise.all([
      apiDb('community_private.read_api', ['p', 'tags', {}]),
      identityDb('community_private.notice_api'),
      safetyDb('community_private.submit_screened', ['p', 'create_post', {}]),
      jobsDb('community_private.worker_tick'),
    ]);

    expect(instances).toHaveLength(4);
    expect(instances.map((p) => p.config.user)).toEqual([
      'medbrief_api_login',
      'medbrief_identity_login',
      'medbrief_safety_login',
      'medbrief_jobs_login',
    ]);
    expect(instances.map((p) => p.config.application_name)).toEqual([
      'medbrief-community-api',
      'medbrief-community-identity',
      'medbrief-community-safety',
      'medbrief-community-jobs',
    ]);

    const stats = getPoolStats();
    expect(stats).toHaveLength(4);
    expect(JSON.stringify(stats)).not.toMatch(/pw1|pw2|pw3|pw4|127\.0\.0\.1|login/);

    await closeAllPools();
    expect(instances.every((p) => p.ended && p.endCalls === 1)).toBe(true);
    expect(getPoolStats()).toHaveLength(0);

    await expect(apiDb('community_private.notice_api'))
      .rejects.toMatchObject({ status: 503, code: 'community_unavailable' });
  });

  test('enforces bounded pool concurrency and releases every client exactly once under burst load', async () => {
    const { FakePool, instances } = makeFakePoolClass(async ({ text }) => {
      if (text.includes('privacy_logging_ok')) return PRIVACY_OK;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { rows: [{ result: [{ id: '1' }] }] };
    });

    const db = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres', {
      Pool: FakePool,
      role: 'api',
      max: 3,
    });

    const results = await Promise.all(
      Array.from({ length: 15 }, () => db('community_private.read_api', ['p', 'feed', {}])),
    );

    expect(results).toHaveLength(15);
    expect(instances).toHaveLength(1);
    expect(instances[0].maxObservedInFlight).toBeLessThanOrEqual(3);
    expect(instances[0].clients).toHaveLength(15);
    for (const c of instances[0].clients) {
      expect(c.releaseCalls).toEqual([false]);
    }

    await db.close();
    await db.close(); // idempotent
    expect(instances[0].endCalls).toBe(1);
  });

  test('normalizes void finish_push result to null', async () => {
    const { FakePool } = makeFakePoolClass(({ text }) => (
      text.includes('privacy_logging_ok') ? PRIVACY_OK : { rows: [{ result: '' }] }
    ));
    const db = createDatabase('postgresql://u:p@127.0.0.1:5432/postgres', { Pool: FakePool, role: 'jobs' });
    const out = await db('community_private.finish_push', ['10000000-0000-4000-8000-000000000001', true]);
    expect(out).toBeNull();
  });
});
