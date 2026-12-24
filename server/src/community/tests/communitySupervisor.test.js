const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const supervisor = require('../communitySupervisor');

describe('Community Supervisor (In-Process Hosting)', () => {
  let tmpRulesFile;

  beforeAll(() => {
    // Create a temporary valid rules file
    tmpRulesFile = path.join(os.tmpdir(), `test-rules-${Date.now()}.json`);
    fs.writeFileSync(tmpRulesFile, JSON.stringify([
      { code: 'test_code', phrase: 'concerning symptoms', tier: 'soon' },
    ]));
  });

  afterAll(() => {
    try {
      if (fs.existsSync(tmpRulesFile)) fs.unlinkSync(tmpRulesFile);
    } catch (_) {}
  });

  afterEach(async () => {
    await supervisor.stop();
  });

  test('isConfigured returns false when essential database URLs or keys are missing', () => {
    expect(supervisor.isConfigured({})).toBe(false);

    expect(supervisor.isConfigured({
      identityDatabaseUrl: 'postgres://localhost/test',
      // missing workerDatabaseUrl, keys, rulesFile
    })).toBe(false);

    expect(supervisor.isConfigured({
      identityDatabaseUrl: 'postgres://localhost/test',
      workerDatabaseUrl: 'postgres://localhost/test',
      identityServiceKey: 'a'.repeat(32),
      safetyServiceKey: 'b'.repeat(32),
      rulesFile: '/non/existent/path/rules.json',
    })).toBe(false);
  });

  test('start returns false when autoStartServices is disabled', () => {
    const started = supervisor.start({
      autoStartServices: false,
      forceStart: true,
    });
    expect(started).toBe(false);
    expect(supervisor.getStatus().running).toBe(false);
  });

  test('start returns false in test environment unless forceStart is explicitly set', () => {
    const started = supervisor.start({
      autoStartServices: true,
      forceStart: false,
    });
    expect(started).toBe(false);
    expect(supervisor.getStatus().running).toBe(false);
  });

  test('start returns false cleanly without throwing when unconfigured', () => {
    const started = supervisor.start({
      autoStartServices: true,
      forceStart: true,
      identityDatabaseUrl: '',
      workerDatabaseUrl: '',
    });
    expect(started).toBe(false);
    expect(supervisor.getStatus().running).toBe(false);
  });

  test('stop is safe to call when supervisor is not running', () => {
    expect(() => supervisor.stop()).not.toThrow();
    expect(supervisor.getStatus().running).toBe(false);
  });

  test('start and stop lifecycle when properly configured', async () => {
    const originalUrl = process.env.SUPABASE_URL;
    const originalAnon = process.env.SUPABASE_ANON_KEY;
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'test-anon-key';

    const testOpts = {
      autoStartServices: true,
      forceStart: true,
      identityPort: 49101,
      safetyPort: 49102,
      identityHost: '127.0.0.1',
      safetyHost: '127.0.0.1',
      identityDatabaseUrl: 'postgresql://medbrief_identity_login:testpass@localhost:5432/postgres',
      workerDatabaseUrl: 'postgresql://medbrief_safety_login:testpass@localhost:5432/postgres',
      identityServiceKey: 'x'.repeat(32),
      safetyServiceKey: 'y'.repeat(32),
      rulesFile: tmpRulesFile,
      llmBypass: true,
      sweeperPollMs: 60000,
    };

    expect(supervisor.isConfigured(testOpts)).toBe(true);

    const started = supervisor.start(testOpts);
    expect(started).toBe(true);

    const status = supervisor.getStatus();
    expect(status.running).toBe(true);
    expect(status.identityActive).toBe(true);
    expect(status.safetyActive).toBe(true);
    expect(status.sweeperActive).toBe(true);

    // Stop cleanly and await scoped server + pool closures
    await supervisor.stop();
    const stoppedStatus = supervisor.getStatus();
    expect(stoppedStatus.running).toBe(false);
    expect(stoppedStatus.identityActive).toBe(false);
    expect(stoppedStatus.safetyActive).toBe(false);
    expect(stoppedStatus.sweeperActive).toBe(false);

    process.env.SUPABASE_URL = originalUrl;
    process.env.SUPABASE_ANON_KEY = originalAnon;
  });

  test('stop closes HTTP servers before draining pools and awaits all scoped closures', async () => {
    const events = [];
    let releaseIdentityClose;
    let releaseWorkerClose;
    let stopResolved = false;

    const makeMockServer = (name, holdCloseDb) => {
      const listeners = {};
      return {
        on: (ev, cb) => { listeners[ev] = cb; },
        closeIdleConnections: () => events.push(`${name}:closeIdle`),
        closeAllConnections: () => events.push(`${name}:closeAll`),
        close: (cb) => {
          events.push(`${name}:httpCloseStart`);
          setTimeout(() => {
            events.push(`${name}:httpCloseDone`);
            cb();
          }, 10);
        },
        closeDb: () => {
          events.push(`${name}:dbCloseStart`);
          if (!holdCloseDb) {
            events.push(`${name}:dbCloseDone`);
            return Promise.resolve();
          }
          return new Promise((resolve) => {
            releaseIdentityClose = () => {
              events.push(`${name}:dbCloseDone`);
              resolve();
            };
          });
        },
      };
    };

    const originalUrl = process.env.SUPABASE_URL;
    const originalAnon = process.env.SUPABASE_ANON_KEY;
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'test-anon-key';

    try {
      // Spy BEFORE requiring communitySupervisor because it destructures exports at load time.
      jest.resetModules();
      const freshId = require('../identity-service');
      const freshSafety = require('../safety-service');
      const freshDb = require('../database');
      jest.spyOn(freshId, 'startIdentityServer').mockImplementation(() => makeMockServer('identity', true));
      jest.spyOn(freshSafety, 'startSafetyServer').mockImplementation(() => makeMockServer('safety', false));
      jest.spyOn(freshDb, 'createDatabase').mockImplementation(() => {
        const fn = async () => [];
        fn.close = () => {
          events.push('jobs:dbCloseStart');
          return new Promise((resolve) => {
            releaseWorkerClose = () => {
              events.push('jobs:dbCloseDone');
              resolve();
            };
          });
        };
        return fn;
      });
      const freshSupervisor = require('../communitySupervisor');

      expect(freshSupervisor.start({
        autoStartServices: true,
        forceStart: true,
        identityPort: 49103,
        safetyPort: 49104,
        identityDatabaseUrl: 'postgresql://medbrief_identity_login:pw@127.0.0.1:5432/postgres',
        workerDatabaseUrl: 'postgresql://medbrief_safety_login:pw@127.0.0.1:5432/postgres',
        identityServiceKey: 'x'.repeat(32),
        safetyServiceKey: 'y'.repeat(32),
        rulesFile: tmpRulesFile,
        llmBypass: true,
        sweeperPollMs: 60000,
      })).toBe(true);

      const stopPromise = freshSupervisor.stop({ timeoutMs: 2000 }).then(() => {
        stopResolved = true;
      });

      // Status updates synchronously before async draining completes.
      expect(freshSupervisor.getStatus().running).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 35));

      // HTTP listeners closed before any pool draining started.
      expect(events.indexOf('identity:httpCloseDone')).toBeGreaterThanOrEqual(0);
      expect(events.indexOf('identity:httpCloseDone')).toBeLessThan(events.indexOf('identity:dbCloseStart'));
      expect(events.indexOf('safety:httpCloseDone')).toBeLessThan(events.indexOf('safety:dbCloseStart'));
      expect(events.indexOf('safety:httpCloseDone')).toBeLessThan(events.indexOf('jobs:dbCloseStart'));

      // stop() must wait for both held DB pool closures.
      expect(stopResolved).toBe(false);
      releaseIdentityClose();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(stopResolved).toBe(false);
      releaseWorkerClose();
      await stopPromise;
      expect(stopResolved).toBe(true);
    } finally {
      jest.restoreAllMocks();
      process.env.SUPABASE_URL = originalUrl;
      process.env.SUPABASE_ANON_KEY = originalAnon;
    }
  });

  test('stop enforces bounded shutdown deadline when server or pool close stalls', async () => {
    const originalUrl = process.env.SUPABASE_URL;
    const originalAnon = process.env.SUPABASE_ANON_KEY;
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'test-anon-key';
    let closeAllCalled = false;

    try {
      // Spy BEFORE requiring communitySupervisor because it destructures exports at load time.
      jest.resetModules();
      const freshId = require('../identity-service');
      const freshSafety = require('../safety-service');
      const freshDb = require('../database');

      jest.spyOn(freshId, 'startIdentityServer').mockReturnValue({
        on: () => {},
        closeIdleConnections: () => {},
        closeAllConnections: () => { closeAllCalled = true; },
        close: () => {}, // intentionally never calls callback
        closeDb: () => new Promise(() => {}), // intentionally never resolves
      });
      jest.spyOn(freshSafety, 'startSafetyServer').mockReturnValue({
        on: () => {},
        closeIdleConnections: () => {},
        closeAllConnections: () => {},
        close: (cb) => cb(),
        closeDb: () => Promise.resolve(),
      });
      jest.spyOn(freshDb, 'createDatabase').mockImplementation(() => {
        const fn = async () => [];
        fn.close = () => new Promise(() => {});
        return fn;
      });
      const freshSupervisor = require('../communitySupervisor');

      expect(freshSupervisor.start({
        autoStartServices: true,
        forceStart: true,
        identityPort: 49105,
        safetyPort: 49106,
        identityDatabaseUrl: 'postgresql://medbrief_identity_login:pw@127.0.0.1:5432/postgres',
        workerDatabaseUrl: 'postgresql://medbrief_safety_login:pw@127.0.0.1:5432/postgres',
        identityServiceKey: 'x'.repeat(32),
        safetyServiceKey: 'y'.repeat(32),
        rulesFile: tmpRulesFile,
        llmBypass: true,
        sweeperPollMs: 60000,
      })).toBe(true);

      const startedAt = Date.now();
      await freshSupervisor.stop({ timeoutMs: 80 });
      const elapsed = Date.now() - startedAt;

      expect(closeAllCalled).toBe(true);
      expect(elapsed).toBeLessThan(1000);
      expect(freshSupervisor.getStatus().running).toBe(false);
    } finally {
      jest.restoreAllMocks();
      process.env.SUPABASE_URL = originalUrl;
      process.env.SUPABASE_ANON_KEY = originalAnon;
    }
  });
});
