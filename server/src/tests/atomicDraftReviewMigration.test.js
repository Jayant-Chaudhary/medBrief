const fs = require('fs');
const path = require('path');

describe('review_consult_draft_atomic security migration (#20)', () => {
  const migrationPath = path.resolve(
    __dirname,
    '../../../supabase/migrations/20261106000000_secure_atomic_draft_review.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  test('sets explicit search_path on SECURITY DEFINER function', () => {
    expect(sql).toMatch(/security definer/i);
    expect(sql).toMatch(/set search_path\s*=\s*public,\s*pg_temp/i);
  });

  test('requires p_doctor_id to be non-null and match attending doctor', () => {
    expect(sql).toMatch(/if\s+p_doctor_id\s+is\s+null\s+or\s+v_session\.doctor_id\s*<>\s*p_doctor_id/i);
  });

  test('revokes execute from public, anon, and authenticated and grants only to service_role', () => {
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.review_consult_draft_atomic\([^)]+\)\s+from\s+public,\s*anon,\s*authenticated/i
    );
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.review_consult_draft_atomic\([^)]+\)\s+to\s+service_role/i
    );
  });
});
