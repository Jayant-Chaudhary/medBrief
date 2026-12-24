const fs = require('node:fs');
const { Pool: PgPool } = require('pg');
const communityConfig = require('../config/community.config');
const logger = require('../utils/logger');

const ALLOWED_FUNCTIONS = new Set([
  'identity_private.issue_capability', 'identity_private.reveal_api',
  'community_private.read_api', 'community_private.action_api',
  'community_private.professional_action', 'community_private.submit_screened',
  'community_private.message_screened', 'community_private.worker_tick',
  'community_private.finish_push', 'community_private.read_alerts',
  'community_private.notice_api', 'community_private.manage_tags', 'community_private.own_posts',
  'community_private.choose_username',
  'community_private.username_status',
]);

const FUNCTION_TYPES = {
  'identity_private.issue_capability': ['uuid', 'text'],
  'community_private.finish_push': ['uuid', 'boolean'],
};

const PRIVACY_GUARD_SQL = `SELECT current_setting('log_statement') = 'none' AND current_setting('log_min_error_statement') = 'panic' AS privacy_logging_ok`;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const FATAL_ERROR_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', '57P01', '57P02', '57P03']);
const SAFE_CODE_PATTERN = /^[A-Z0-9_]{2,32}$/i;

const activePools = new Set();

class CommunityError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function positiveInt(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

function sanitizeRole(role) {
  if (typeof role === 'string' && /^[a-z0-9_-]{1,32}$/i.test(role)) return role.toLowerCase();
  return 'api';
}

function sanitizeErrorCode(err) {
  const code = err && typeof err.code === 'string' ? err.code : '';
  return SAFE_CODE_PATTERN.test(code) ? code : 'ERR_COMMUNITY_DB';
}

function resolveSslConfig(url, host) {
  const rawMode = (url.searchParams.get('sslmode') || '').toLowerCase();
  const isLocal = host.startsWith('/') || LOOPBACK_HOSTS.has(host.toLowerCase());

  if (rawMode === 'disable') return false;
  if (!rawMode) {
    return isLocal ? false : { rejectUnauthorized: true };
  }
  if (!['require', 'verify-ca', 'verify-full', 'prefer', 'allow'].includes(rawMode)) {
    throw new Error('Unsupported sslmode');
  }

  // Always verify server certificates unless sslmode=disable was explicitly set.
  const ssl = { rejectUnauthorized: true };
  const rootCertPath = url.searchParams.get('sslrootcert') || process.env.PGSSLROOTCERT || '';
  if (rootCertPath) {
    ssl.ca = fs.readFileSync(rootCertPath, 'utf8');
  }
  return ssl;
}

function parsePoolConfig(databaseUrl, settings, role) {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Unsupported protocol');
  }
  const host = url.searchParams.get('host') || url.hostname;
  const port = Number(url.port || '5432');
  const database = decodeURIComponent(url.pathname.slice(1));
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);

  if (!host || !database || !user || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Incomplete database URL');
  }

  return {
    host,
    port,
    database,
    user,
    password,
    ssl: resolveSslConfig(url, host),
    max: positiveInt(settings.dbPoolMax, 5),
    idleTimeoutMillis: positiveInt(settings.dbPoolIdleTimeoutMs, 30000),
    connectionTimeoutMillis: positiveInt(settings.dbConnectTimeoutMs, 5000),
    statement_timeout: positiveInt(settings.dbStatementTimeoutMs, 15000),
    query_timeout: positiveInt(settings.dbQueryTimeoutMs, 20000),
    maxLifetimeSeconds: positiveInt(settings.dbMaxLifetimeSeconds, 300),
    application_name: `medbrief-community-${role}`,
    allowExitOnIdle: true,
  };
}

function mapPgErrorToCommunityError(err) {
  if (err instanceof CommunityError) return err;
  const code = err && typeof err.code === 'string' ? err.code : '';
  const status = code === '42501' ? 403
    : code === 'P0002' ? 404
      : code === '23505' ? 409
        : (code === '22023' || code === '22P02' || code === '23503') ? 400
          : 503;
  // Never return or log PostgreSQL errors, statements, details or submitted values.
  return new CommunityError(status, status === 403 ? 'community_access_denied' : 'community_request_failed');
}

function isFatalClientError(err) {
  if (!err || typeof err !== 'object') return false;
  const code = typeof err.code === 'string' ? err.code : '';
  return FATAL_ERROR_CODES.has(code) || code.startsWith('08');
}

function normalizeQueryArgs(name, values) {
  const params = values.map((value) => {
    if (value === null || value === undefined) return null;
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  });
  const casts = FUNCTION_TYPES[name] || values.map((value) => (
    typeof value === 'object' && value !== null ? 'jsonb' : 'text'
  ));
  const placeholders = params.map((_, index) => `$${index + 1}::${casts[index]}`).join(', ');
  return {
    sql: `SELECT ${name}(${placeholders}) AS result`,
    params,
  };
}

function checkResponseSize(value, maxResponseBytes) {
  if (value === null || value === undefined) return;
  const size = typeof value === 'string'
    ? Buffer.byteLength(value, 'utf8')
    : Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (size > maxResponseBytes) {
    const err = new CommunityError(503, 'community_request_failed');
    err.destroyClient = true;
    throw err;
  }
}

function runWithTimeout(promise, timeoutMs) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('query_timeout');
      err.code = 'ERR_QUERY_TIMEOUT';
      reject(err);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
  // Swallow late settlement on the losing query promise after timeout so Node
  // never emits an unhandledRejection when the socket is destroyed.
  promise.catch(() => {});
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Bounded PostgreSQL connection pool per createDatabase instance (never shared
// across capability roles or credentials). Deliberately limited to allowlisted
// function calls with parameter binding and a per-query fail-closed logging guard.
function createDatabase(databaseUrl, options = {}) {
  const opts = typeof options === 'object' && options !== null ? options : {};
  const role = sanitizeRole(opts.role);
  const PoolClass = opts.Pool || PgPool;
  const settings = {
    dbPoolMax: opts.max ?? communityConfig.dbPoolMax,
    dbPoolIdleTimeoutMs: opts.idleTimeoutMillis ?? communityConfig.dbPoolIdleTimeoutMs,
    dbConnectTimeoutMs: opts.connectionTimeoutMillis ?? communityConfig.dbConnectTimeoutMs,
    dbStatementTimeoutMs: opts.statementTimeoutMs ?? communityConfig.dbStatementTimeoutMs,
    dbQueryTimeoutMs: opts.queryTimeoutMs ?? communityConfig.dbQueryTimeoutMs,
    dbMaxLifetimeSeconds: opts.maxLifetimeSeconds ?? communityConfig.dbMaxLifetimeSeconds,
    dbMaxResponseBytes: opts.maxResponseBytes ?? communityConfig.dbMaxResponseBytes,
  };

  let pool = null;
  let closed = false;
  let closePromise = null;
  let maxPoolSize = positiveInt(settings.dbPoolMax, 5);

  const entry = {
    role,
    getStats() {
      return {
        role,
        active: Boolean(pool && !closed),
        max: maxPoolSize,
        totalCount: pool ? pool.totalCount : 0,
        idleCount: pool ? pool.idleCount : 0,
        waitingCount: pool ? pool.waitingCount : 0,
      };
    },
    close() {
      if (closePromise) return closePromise;
      closed = true;
      activePools.delete(entry);
      const current = pool;
      pool = null;
      if (!current) {
        closePromise = Promise.resolve();
        return closePromise;
      }
      closePromise = Promise.resolve()
        .then(() => current.end())
        .catch(() => {});
      return closePromise;
    },
  };

  function getPool() {
    if (closed) throw new CommunityError(503, 'community_unavailable');
    if (pool) return pool;
    let poolConfig;
    try {
      poolConfig = parsePoolConfig(databaseUrl, settings, role);
    } catch {
      throw new CommunityError(503, 'community_unavailable');
    }
    maxPoolSize = poolConfig.max;
    const created = new PoolClass(poolConfig);
    created.on('error', (err) => {
      // Log only safe identifiers/codes; never raw PG messages or values.
      logger.error('Community database idle client error', {
        scope: 'community-db',
        role,
        code: sanitizeErrorCode(err),
      });
    });
    pool = created;
    activePools.add(entry);
    return pool;
  }

  const queryTimeoutMs = positiveInt(settings.dbQueryTimeoutMs, 20000);
  const maxResponseBytes = positiveInt(settings.dbMaxResponseBytes, 2000000);

  const db = async (name, values = []) => {
    if (!databaseUrl || !ALLOWED_FUNCTIONS.has(name) || closed) {
      throw new CommunityError(503, 'community_unavailable');
    }
    const activePool = getPool();
    let client;
    try {
      client = await activePool.connect();
    } catch {
      throw new CommunityError(503, 'community_unavailable');
    }

    let released = false;
    let destroyClient = false;
    const release = (destroy = false) => {
      if (released) return;
      released = true;
      client.release(destroy);
    };

    try {
      // Fail-closed privacy guard runs BEFORE sending function call or parameters.
      const guard = await runWithTimeout(client.query(PRIVACY_GUARD_SQL), queryTimeoutMs);
      if (guard?.rows?.[0]?.privacy_logging_ok !== true) {
        destroyClient = true;
        throw new CommunityError(503, 'community_unavailable');
      }

      const { sql, params } = normalizeQueryArgs(name, values);
      const result = await runWithTimeout(
        client.query({ text: sql, values: params }),
        queryTimeoutMs,
      );
      if (!result || !Array.isArray(result.rows) || result.rows.length === 0) {
        return null;
      }
      const value = result.rows[0].result;
      if (value === null || value === undefined || value === '') {
        return value === '' && name !== 'community_private.finish_push' ? '' : null;
      }
      checkResponseSize(value, maxResponseBytes);
      return value;
    } catch (err) {
      if (err?.code === 'ERR_QUERY_TIMEOUT' || err?.destroyClient || isFatalClientError(err)) {
        destroyClient = true;
      }
      throw mapPgErrorToCommunityError(err);
    } finally {
      release(destroyClient);
    }
  };

  db.close = () => entry.close();
  db.getPoolStats = () => entry.getStats();
  return db;
}

function getPoolStats() {
  return [...activePools].map((entry) => entry.getStats());
}

async function closeAllPools() {
  const entries = [...activePools];
  activePools.clear();
  await Promise.allSettled(entries.map((entry) => entry.close()));
}

module.exports = {
  createDatabase,
  CommunityError,
  getPoolStats,
  closeAllPools,
};
