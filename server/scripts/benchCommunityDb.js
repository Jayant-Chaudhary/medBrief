#!/usr/bin/env node
/**
 * Isolated PostgreSQL DB-level benchmark & restricted-role verification script.
 *
 * Uses synthetic data ONLY and spins up a disposable temporary PostgreSQL
 * cluster bound to 127.0.0.1 on an ephemeral port. Never reads .env files,
 * hosted credentials, or real patient data.
 *
 * Clearly measures DB adapter latency (direct function calls via the database
 * adapter), NOT end-to-end Express + loopback Identity HTTP + WAN TLS latency.
 */

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const REPO_ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');

const IDS = {
  doctorAuth: '10000000-0000-4000-8000-000000000099',
  doctorMember: '40000000-0000-4000-8000-000000000099',
  motherAuth: (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  motherMember: (n) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  tag: (n) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  post: (n) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  postRev: (n) => `61000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  comment: (n) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  commentRev: (n) => `71000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  caseId: (n) => `80000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  thread: (n) => `81000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
};

function parseArgs(argv) {
  const args = {
    pgBin: process.env.PG_BIN || '',
    adapter: path.join(REPO_ROOT, 'server', 'src', 'community', 'database.js'),
    label: 'current',
    iterations: 60,
    warmup: 5,
    concurrency: 10,
    concurrentOps: 60,
    output: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === '--pg-bin' && next) { args.pgBin = next; i += 1; }
    else if (flag === '--adapter' && next) { args.adapter = path.resolve(next); i += 1; }
    else if (flag === '--label' && next) { args.label = next; i += 1; }
    else if (flag === '--iterations' && next) { args.iterations = Number(next); i += 1; }
    else if (flag === '--warmup' && next) { args.warmup = Number(next); i += 1; }
    else if (flag === '--concurrency' && next) { args.concurrency = Number(next); i += 1; }
    else if (flag === '--concurrent-ops' && next) { args.concurrentOps = Number(next); i += 1; }
    else if (flag === '--output' && next) { args.output = path.resolve(next); i += 1; }
  }
  return args;
}

function binPath(pgBin, tool) {
  const name = process.platform === 'win32' ? `${tool}.exe` : tool;
  return pgBin ? path.join(pgBin, name) : name;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function randomPassword() {
  return crypto.randomBytes(18).toString('hex');
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarize(samplesMs, totalMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const elapsed = totalMs ?? sum;
  return {
    count: sorted.length,
    minMs: Number((sorted[0] ?? 0).toFixed(2)),
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
    meanMs: Number((sum / (sorted.length || 1)).toFixed(2)),
    totalMs: Number(elapsed.toFixed(2)),
    throughputRps: Number(((sorted.length / (elapsed || 1)) * 1000).toFixed(1)),
  };
}

function runPsql(psqlBin, port, adminPassword, sqlOrFile, { isFile = false } = {}) {
  const args = ['-X', '-q', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  if (isFile) {
    args.push('-f', sqlOrFile);
    return execFileSync(psqlBin, args, {
      env: { ...process.env, PGPASSWORD: adminPassword },
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
  }
  return execFileSync(psqlBin, args, {
    env: { ...process.env, PGPASSWORD: adminPassword },
    input: sqlOrFile,
    stdio: ['pipe', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
}

function buildSyntheticSeedSql(rolePasswords) {
  const lines = [
    'BEGIN;',
    // 4 least-privilege login roles mirroring supabase/tests/run-community-workflows.sh
    // (INHERIT is required because the database adapter executes directly without SET ROLE;
    // note supabase/community_roles_setup.sql specifies NOINHERIT — reported as a finding).
    `CREATE ROLE medbrief_api_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${rolePasswords.api}';`,
    `CREATE ROLE medbrief_identity_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${rolePasswords.identity}';`,
    `CREATE ROLE medbrief_safety_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${rolePasswords.safety}';`,
    `CREATE ROLE medbrief_jobs_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${rolePasswords.jobs}';`,
    'GRANT medbrief_community_runtime TO medbrief_api_login;',
    'GRANT medbrief_reveal_service TO medbrief_identity_login;',
    'GRANT medbrief_community_worker TO medbrief_safety_login;',
    'GRANT medbrief_community_worker TO medbrief_jobs_login;',
    "ALTER ROLE medbrief_api_login SET log_statement = 'none';",
    "ALTER ROLE medbrief_api_login SET log_min_error_statement = 'panic';",
    "ALTER ROLE medbrief_identity_login SET log_statement = 'none';",
    "ALTER ROLE medbrief_identity_login SET log_min_error_statement = 'panic';",
    "ALTER ROLE medbrief_safety_login SET log_statement = 'none';",
    "ALTER ROLE medbrief_safety_login SET log_min_error_statement = 'panic';",
    "ALTER ROLE medbrief_jobs_login SET log_statement = 'none';",
    "ALTER ROLE medbrief_jobs_login SET log_min_error_statement = 'panic';",

    // Synthetic doctor + settings
    `INSERT INTO auth.users VALUES ('${IDS.doctorAuth}');`,
    `INSERT INTO community.members(community_id, username) VALUES ('${IDS.doctorMember}', 'synthetic_doc');`,
    `INSERT INTO identity_private.community_links(auth_user_id, community_id) VALUES ('${IDS.doctorAuth}', '${IDS.doctorMember}');`,
    `INSERT INTO community_private.role_grants(community_id, role, verification_status, granted_by, display_name) VALUES ('${IDS.doctorMember}', 'doctor', 'verified', '${IDS.doctorMember}', 'Synthetic Clinician');`,
    `INSERT INTO community_private.consent_records(community_id, notice_version, purpose, decision) VALUES ('${IDS.doctorMember}', 'bench-v1', 'community_participation', 'granted');`,
    `INSERT INTO community_private.settings(key, value) VALUES
      ('enabled', 'true'::jsonb),
      ('consent_version', '"bench-v1"'::jsonb),
      ('outreach_text', '"Synthetic outreach message"'::jsonb),
      ('tier_hours', '{"urgent":1,"soon":2,"normal":3}'::jsonb),
      ('reporter_threshold', '2'::jsonb),
      ('minimum_account_age_hours', '0'::jsonb),
      ('on_call', '["${IDS.doctorMember}"]'::jsonb),
      ('retention_policy', '"synthetic only"'::jsonb),
      ('reveal_minutes', '1'::jsonb),
      ('emergency_protocol', '"synthetic only"'::jsonb),
      ('publication_delay_seconds', '{"min":0,"max":0}'::jsonb),
      ('timestamp_bucket_seconds', '3600'::jsonb),
      ('single_approver_allowed', 'true'::jsonb);`,

    // 4 synthetic tags
    `INSERT INTO community.tags(id, slug, name, active) VALUES
      ('${IDS.tag(1)}', 'bench-first', 'First pregnancy', true),
      ('${IDS.tag(2)}', 'bench-sleep', 'Rest and sleep', true),
      ('${IDS.tag(3)}', 'bench-postpartum', 'After delivery', true),
      ('${IDS.tag(4)}', 'bench-support', 'Peer support', true);`,
  ];

  // 10 synthetic mothers
  for (let m = 1; m <= 10; m += 1) {
    lines.push(
      `INSERT INTO auth.users VALUES ('${IDS.motherAuth(m)}');`,
      `INSERT INTO community.members(community_id, username) VALUES ('${IDS.motherMember(m)}', 'synth_mother_${m}');`,
      `INSERT INTO identity_private.community_links(auth_user_id, community_id) VALUES ('${IDS.motherAuth(m)}', '${IDS.motherMember(m)}');`,
      `INSERT INTO community_private.consent_records(community_id, notice_version, purpose, decision) VALUES ('${IDS.motherMember(m)}', 'bench-v1', 'community_participation', 'granted');`,
    );
  }

  // 60 synthetic published posts + revisions + tags (deterministic timestamps)
  for (let p = 1; p <= 60; p += 1) {
    const author = IDS.motherMember(((p - 1) % 10) + 1);
    const ts = new Date(Date.UTC(2026, 10, 1, 0, p, 0)).toISOString();
    const tagId = IDS.tag(((p - 1) % 4) + 1);
    lines.push(
      `INSERT INTO community.posts(id, author_id, state, published_at, created_at) VALUES ('${IDS.post(p)}', '${author}', 'published', '${ts}', '${ts}');`,
      `INSERT INTO community_private.revisions(id, post_id, title, body, tags, state, tier, created_at) VALUES ('${IDS.postRev(p)}', '${IDS.post(p)}', 'Synthetic Post ${p}', 'Synthetic peer support note number ${p} for benchmark measurement.', ARRAY['${tagId}']::uuid[], 'published', 'normal', '${ts}');`,
      `UPDATE community.posts SET published_revision_id = '${IDS.postRev(p)}' WHERE id = '${IDS.post(p)}';`,
      `INSERT INTO community.post_tags(post_id, tag_id) VALUES ('${IDS.post(p)}', '${tagId}');`,
    );
  }

  // 120 synthetic comments (posts 1..60, including 25 top-level + replies on post 60)
  let c = 1;
  for (let i = 1; i <= 25; i += 1) {
    const author = IDS.motherMember(((i - 1) % 10) + 1);
    const ts = new Date(Date.UTC(2026, 10, 2, 0, i, 0)).toISOString();
    lines.push(
      `INSERT INTO community.comments(id, post_id, author_id, state, published_at, created_at) VALUES ('${IDS.comment(c)}', '${IDS.post(60)}', '${author}', 'published', '${ts}', '${ts}');`,
      `INSERT INTO community_private.revisions(id, comment_id, body, state, tier, created_at) VALUES ('${IDS.commentRev(c)}', '${IDS.comment(c)}', 'Synthetic reply ${c} on post 60.', 'published', 'normal', '${ts}');`,
      `UPDATE community.comments SET published_revision_id = '${IDS.commentRev(c)}' WHERE id = '${IDS.comment(c)}';`,
    );
    c += 1;
  }
  while (c <= 120) {
    const postIdx = ((c - 26) % 59) + 1;
    const author = IDS.motherMember(((c - 1) % 10) + 1);
    const ts = new Date(Date.UTC(2026, 10, 2, 1, c - 26, 0)).toISOString();
    lines.push(
      `INSERT INTO community.comments(id, post_id, author_id, state, published_at, created_at) VALUES ('${IDS.comment(c)}', '${IDS.post(postIdx)}', '${author}', 'published', '${ts}', '${ts}');`,
      `INSERT INTO community_private.revisions(id, comment_id, body, state, tier, created_at) VALUES ('${IDS.commentRev(c)}', '${IDS.comment(c)}', 'Synthetic reply ${c}.', 'published', 'normal', '${ts}');`,
      `UPDATE community.comments SET published_revision_id = '${IDS.commentRev(c)}' WHERE id = '${IDS.comment(c)}';`,
    );
    c += 1;
  }

  // 15 synthetic care cases + threads + 5 messages per thread (75 messages)
  for (let k = 1; k <= 15; k += 1) {
    const subject = IDS.motherMember(((k - 1) % 10) + 1);
    const ts = new Date(Date.UTC(2026, 10, 3, 0, k, 0)).toISOString();
    lines.push(
      `INSERT INTO community_private.cases(id, subject_id, post_id, tier, reason, status, assigned_id, response_due, created_at) VALUES ('${IDS.caseId(k)}', '${subject}', '${IDS.post(k)}', 'soon', 'synthetic_benchmark', 'outreach', '${IDS.doctorMember}', '${new Date(Date.UTC(2026, 10, 4, 0, k, 0)).toISOString()}', '${ts}');`,
      `INSERT INTO community_private.care_threads(id, case_id, subject_id) VALUES ('${IDS.thread(k)}', '${IDS.caseId(k)}', '${subject}');`,
      `INSERT INTO community_private.care_participants(thread_id, professional_id) VALUES ('${IDS.thread(k)}', '${IDS.doctorMember}');`,
    );
    for (let j = 1; j <= 5; j += 1) {
      const mts = new Date(Date.UTC(2026, 10, 3, 1, k * 5 + j, 0)).toISOString();
      const senderType = j === 1 ? 'system' : (j % 2 === 0 ? 'mother' : 'professional');
      const senderId = senderType === 'system' ? 'NULL' : `'${senderType === 'mother' ? subject : IDS.doctorMember}'`;
      lines.push(
        `INSERT INTO community_private.messages(thread_id, sender_id, sender_type, body, created_at) VALUES ('${IDS.thread(k)}', ${senderId}, '${senderType}', 'Synthetic message ${k}.${j}.', '${mts}');`,
      );
    }
  }

  lines.push('COMMIT;');
  return lines.join('\n');
}

async function benchSequential(fn, iterations, warmup) {
  for (let i = 0; i < warmup; i += 1) {
    await fn();
  }
  const samples = [];
  const startAll = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  return summarize(samples, performance.now() - startAll);
}

async function benchConcurrent(taskFactory, totalOps, concurrency) {
  const samples = [];
  let cursor = 0;
  const startAll = performance.now();
  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= totalOps) break;
      const t0 = performance.now();
      await taskFactory(idx);
      samples.push(performance.now() - t0);
    }
  });
  await Promise.all(workers);
  return summarize(samples, performance.now() - startAll);
}

async function runVerification(dbs, proofs, psqlBin, port, adminPassword) {
  const notice = await dbs.identity('community_private.notice_api');
  assert.equal(notice.enabled, true, 'notice_api should report enabled=true');
  assert.equal(notice.version, 'bench-v1');

  await assert.rejects(
    dbs.api('community_private.read_api', ['forged', 'me', {}]),
    (err) => err.status === 403,
    'forged proof should return 403',
  );
  await assert.rejects(
    dbs.identity('identity_private.issue_capability', ['invalid-uuid', null]),
    (err) => err.status === 400,
    'invalid uuid should return 400',
  );

  // Genuine DB role isolation checks across the 4 separate login credentials
  await assert.rejects(
    dbs.api('identity_private.issue_capability', [IDS.motherAuth(1), null]),
    (err) => err.status === 403,
    'api login must not execute identity_private.issue_capability',
  );
  await assert.rejects(
    dbs.api('community_private.submit_screened', [proofs.mother, 'create_post', {}]),
    (err) => err.status === 403,
    'api login must not execute submit_screened',
  );
  await assert.rejects(
    dbs.api('community_private.worker_tick', []),
    (err) => err.status === 403,
    'api login must not execute worker_tick',
  );
  await assert.rejects(
    dbs.identity('community_private.read_api', [proofs.mother, 'me', {}]),
    (err) => err.status === 403,
    'identity login must not execute read_api',
  );
  await assert.rejects(
    dbs.safety('community_private.professional_action', [proofs.doctor, 'close_case', {}]),
    (err) => err.status === 403,
    'safety login must not execute professional_action',
  );
  await assert.rejects(
    dbs.jobs('community_private.read_api', [proofs.mother, 'me', {}]),
    (err) => err.status === 403,
    'jobs login must not execute read_api',
  );
  await assert.rejects(
    dbs.api('select 1', []),
    (err) => err.status === 503,
    'non-allowlisted SQL must be rejected with 503',
  );

  // Confirm payload shapes on every benchmarked operation
  const tags = await dbs.api('community_private.read_api', [proofs.mother, 'tags', {}]);
  assert.equal(tags.length, 4);
  const feed = await dbs.api('community_private.read_api', [proofs.mother, 'feed', {}]);
  assert.equal(feed.length, 20);
  const post = await dbs.api('community_private.read_api', [proofs.mother, 'post', { id: IDS.post(60) }]);
  assert.equal(post.length, 1);
  const comments = await dbs.api('community_private.read_api', [proofs.mother, 'comments', { postId: IDS.post(60) }]);
  assert.equal(comments.length, 20);
  const threads = await dbs.api('community_private.read_api', [proofs.doctor, 'threads', {}]);
  assert.equal(threads.length, 15);
  const messages = await dbs.api('community_private.read_api', [proofs.doctor, 'messages', { id: IDS.thread(1) }]);
  assert.equal(messages.length, 5);

  // Unsafe logging guard verification using a disposable restricted role
  runPsql(psqlBin, port, adminPassword, `
    CREATE ROLE community_unsafe_log_test LOGIN INHERIT PASSWORD 'unsafe_test_pw_only';
    GRANT medbrief_reveal_service TO community_unsafe_log_test;
    ALTER ROLE community_unsafe_log_test RESET log_min_error_statement;
  `);
  const unsafeUrl = `postgresql://community_unsafe_log_test:unsafe_test_pw_only@127.0.0.1:${port}/postgres?sslmode=disable`;
  const unsafeAdapter = require(dbs.adapterPath).createDatabase(unsafeUrl, dbs.isBaseline ? binPath(dbs.pgBin, 'psql') : { role: 'identity' });
  try {
    await assert.rejects(
      unsafeAdapter('community_private.notice_api'),
      (err) => err.status === 503,
      'unsafe log_min_error_statement must be refused with 503',
    );
  } finally {
    if (typeof unsafeAdapter.close === 'function') await unsafeAdapter.close();
    runPsql(psqlBin, port, adminPassword, 'DROP ROLE community_unsafe_log_test;');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const initdbBin = binPath(args.pgBin, 'initdb');
  const pgCtlBin = binPath(args.pgBin, 'pg_ctl');
  const psqlBin = binPath(args.pgBin, 'psql');

  const pgVersion = execFileSync(psqlBin, ['--version'], { encoding: 'utf8' }).trim();
  const port = await getFreePort();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'medbrief-pg-bench-'));
  const dataDir = path.join(tmpRoot, 'data');
  const logFile = path.join(tmpRoot, 'postgres.log');
  const pwFile = path.join(tmpRoot, 'admin.pw');
  const adminPassword = randomPassword();
  const rolePasswords = {
    api: randomPassword(),
    identity: randomPassword(),
    safety: randomPassword(),
    jobs: randomPassword(),
  };

  let started = false;
  const openDbs = [];
  const log = (msg) => process.stderr.write(`[bench] ${msg}\n`);
  try {
    log(`initializing temporary cluster (${pgVersion}) on 127.0.0.1:${port}`);
    fs.writeFileSync(pwFile, `${adminPassword}\n`, { mode: 0o600 });
    execFileSync(initdbBin, ['-D', dataDir, '-U', 'postgres', '--auth=scram-sha-256', '--pwfile', pwFile, '--no-locale', '-E', 'UTF8'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    fs.unlinkSync(pwFile);

    log('starting postgres');
    execFileSync(pgCtlBin, [
      '-D', dataDir,
      '-l', logFile,
      '-o', `-h 127.0.0.1 -p ${port} -c max_connections=100 -c shared_buffers=64MB`,
      '-w', 'start',
    ], { stdio: 'ignore' });
    started = true;

    log('applying migrations and synthetic seed');

    // Minimal Supabase-compatible prerequisites matching supabase/tests/run-community-workflows.sh
    runPsql(psqlBin, port, adminPassword, `
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users, full_name text, phone text);
      ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    `);

    const identityMigration = path.join(MIGRATIONS_DIR, '20261027000000_community_identity.sql');
    runPsql(psqlBin, port, adminPassword, identityMigration, { isFile: true });
    const communityMigrations = fs.readdirSync(MIGRATIONS_DIR)
      .filter((name) => name.startsWith('20261028') && name.includes('_community_') && name.endsWith('.sql'))
      .sort();
    for (const file of communityMigrations) {
      runPsql(psqlBin, port, adminPassword, path.join(MIGRATIONS_DIR, file), { isFile: true });
    }

    runPsql(psqlBin, port, adminPassword, buildSyntheticSeedSql(rolePasswords));

    const adapterMod = require(args.adapter);
    const isBaseline = adapterMod.closeAllPools === undefined;
    const makeDb = (role, user) => {
      const url = `postgresql://${user}:${rolePasswords[role]}@127.0.0.1:${port}/postgres?sslmode=disable`;
      const db = isBaseline
        ? adapterMod.createDatabase(url, psqlBin)
        : adapterMod.createDatabase(url, { role });
      openDbs.push(db);
      return db;
    };

    const dbs = {
      api: makeDb('api', 'medbrief_api_login'),
      identity: makeDb('identity', 'medbrief_identity_login'),
      safety: makeDb('safety', 'medbrief_safety_login'),
      jobs: makeDb('jobs', 'medbrief_jobs_login'),
      adapterPath: args.adapter,
      isBaseline,
      pgBin: args.pgBin,
    };

    // Issue fresh capability proofs through the isolated identity login role
    const refreshProofs = async () => ({
      mother: await dbs.identity('identity_private.issue_capability', [IDS.motherAuth(1), null]),
      doctor: await dbs.identity('identity_private.issue_capability', [IDS.doctorAuth, null]),
    });
    let proofs = await refreshProofs();

    log('running security and role-isolation checks');
    await runVerification(dbs, proofs, psqlBin, port, adminPassword);

    // Refresh proofs right before benchmarking so 60s TTL does not expire mid-run
    proofs = await refreshProofs();
    log('running benchmarks');

    const results = {
      label: args.label,
      scope: 'db_adapter_only',
      note: 'Isolated local PostgreSQL 16 over 127.0.0.1 TCP (sslmode=disable). Measures DB adapter layer only, not end-to-end Express + loopback Identity HTTP + WAN TLS latency.',
      fixtureLimitation: 'Benchmark login roles use INHERIT (mirroring supabase/tests/run-community-workflows.sh) because neither commit 3714a91 nor the pooled adapter issues SET ROLE. supabase/community_roles_setup.sql specifies NOINHERIT, which returns 403 on both adapters.',
      postgresVersion: pgVersion,
      nodeVersion: process.version,
      platform: `${process.platform}-${process.arch}`,
      dataset: { mothers: 10, doctors: 1, tags: 4, posts: 60, comments: 120, cases: 15, messages: 75 },
      config: {
        iterations: args.iterations,
        warmup: args.warmup,
        concurrency: args.concurrency,
        concurrentOps: args.concurrentOps,
        poolMax: isBaseline ? null : require(path.join(REPO_ROOT, 'server', 'src', 'config', 'community.config.js')).dbPoolMax,
      },
      checksPassed: true,
      sequential: {},
      concurrent: {},
    };

    results.sequential.tags = await benchSequential(
      () => dbs.api('community_private.read_api', [proofs.mother, 'tags', {}]),
      args.iterations, args.warmup,
    );
    log(`tags: p50=${results.sequential.tags.p50Ms}ms p95=${results.sequential.tags.p95Ms}ms rps=${results.sequential.tags.throughputRps}`);

    proofs = await refreshProofs();
    results.sequential.feed = await benchSequential(
      () => dbs.api('community_private.read_api', [proofs.mother, 'feed', {}]),
      args.iterations, args.warmup,
    );
    log(`feed: p50=${results.sequential.feed.p50Ms}ms p95=${results.sequential.feed.p95Ms}ms rps=${results.sequential.feed.throughputRps}`);

    proofs = await refreshProofs();
    results.sequential.post = await benchSequential(
      () => dbs.api('community_private.read_api', [proofs.mother, 'post', { id: IDS.post(60) }]),
      args.iterations, args.warmup,
    );
    log(`post: p50=${results.sequential.post.p50Ms}ms p95=${results.sequential.post.p95Ms}ms rps=${results.sequential.post.throughputRps}`);

    proofs = await refreshProofs();
    results.sequential.comments = await benchSequential(
      () => dbs.api('community_private.read_api', [proofs.mother, 'comments', { postId: IDS.post(60) }]),
      args.iterations, args.warmup,
    );
    log(`comments: p50=${results.sequential.comments.p50Ms}ms p95=${results.sequential.comments.p95Ms}ms rps=${results.sequential.comments.throughputRps}`);

    proofs = await refreshProofs();
    results.sequential.care_threads = await benchSequential(
      () => dbs.api('community_private.read_api', [proofs.doctor, 'threads', {}]),
      args.iterations, args.warmup,
    );
    log(`care_threads: p50=${results.sequential.care_threads.p50Ms}ms p95=${results.sequential.care_threads.p95Ms}ms rps=${results.sequential.care_threads.throughputRps}`);

    proofs = await refreshProofs();
    results.sequential.care_messages = await benchSequential(
      () => dbs.api('community_private.read_api', [proofs.doctor, 'messages', { id: IDS.thread(1) }]),
      args.iterations, args.warmup,
    );
    log(`care_messages: p50=${results.sequential.care_messages.p50Ms}ms p95=${results.sequential.care_messages.p95Ms}ms rps=${results.sequential.care_messages.throughputRps}`);

    proofs = await refreshProofs();
    const ops = [
      () => dbs.api('community_private.read_api', [proofs.mother, 'feed', {}]),
      () => dbs.api('community_private.read_api', [proofs.mother, 'post', { id: IDS.post(60) }]),
      () => dbs.api('community_private.read_api', [proofs.mother, 'comments', { postId: IDS.post(60) }]),
      () => dbs.api('community_private.read_api', [proofs.mother, 'tags', {}]),
      () => dbs.api('community_private.read_api', [proofs.doctor, 'threads', {}]),
      () => dbs.api('community_private.read_api', [proofs.doctor, 'messages', { id: IDS.thread(1) }]),
    ];

    results.concurrent.feed = await benchConcurrent(
      () => dbs.api('community_private.read_api', [proofs.mother, 'feed', {}]),
      args.concurrentOps, args.concurrency,
    );
    log(`concurrent_feed: p50=${results.concurrent.feed.p50Ms}ms p95=${results.concurrent.feed.p95Ms}ms rps=${results.concurrent.feed.throughputRps}`);

    proofs = await refreshProofs();
    results.concurrent.mixed = await benchConcurrent(
      (idx) => ops[idx % ops.length](),
      args.concurrentOps, args.concurrency,
    );
    log(`concurrent_mixed: p50=${results.concurrent.mixed.p50Ms}ms p95=${results.concurrent.mixed.p95Ms}ms rps=${results.concurrent.mixed.throughputRps}`);

    if (!isBaseline && typeof adapterMod.getPoolStats === 'function') {
      results.poolStatsAfter = adapterMod.getPoolStats();
    }

    const json = JSON.stringify(results, null, 2);
    if (args.output) {
      fs.mkdirSync(path.dirname(args.output), { recursive: true });
      fs.writeFileSync(args.output, json);
    }
    process.stdout.write(`${json}\n`);
  } finally {
    for (const db of openDbs) {
      if (typeof db.close === 'function') {
        try { await db.close(); } catch (_) {}
      }
    }
    if (started) {
      try {
        execFileSync(pgCtlBin, ['-D', dataDir, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
      } catch (_) {}
    }
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch (_) {}
  }
}

main().catch((err) => {
  process.stderr.write(`Benchmark failed: ${err && err.stack ? err.stack : String(err)}\n`);
  process.exitCode = 1;
});
