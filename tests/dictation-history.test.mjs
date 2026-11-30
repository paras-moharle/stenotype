import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('legacy-compatible readers filter null dictations and migrated admin reads rely on the constraint', () => {
  for (const page of [
    'app/student/dashboard/page.tsx',
    'app/student/results/page.tsx',
    'app/api/student/attempts/route.ts',
  ]) {
    assert.match(source(page), /where:\s*(?:attemptWhere|\{[^}]*dictationAttemptsWhere)/, page);
  }
  const migration = source('prisma/migrations/20261125184500_drop_legacy_attempt_columns/migration.sql');
  assert.match(migration, /ALTER COLUMN "dictationId" SET NOT NULL/);
  assert.match(migration, /FOREIGN KEY \("dictationId"\) REFERENCES "Dictation"\("id"\) ON DELETE RESTRICT/);
  for (const page of ['app/admin/page.tsx', 'app/admin/results/page.tsx']) {
    assert.doesNotMatch(source(page), /dictationAttemptsWhere/, page);
  }
  assert.match(source('lib/dictation-history.ts'), /dictation:\s*\{\s*is:\s*\{\s*status:/);
});
