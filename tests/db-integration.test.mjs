import { measureDbAcquisition, TimedPgPool } from '../lib/db-timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.STENO_INTEGRATION_DATABASE_URL;
const enabled = Boolean(url) && process.env.STENO_DISPOSABLE_DB === 'YES';

test('database atomically replaces sessions, rolls back failed inserts and enforces shared quota', {
  skip: enabled ? false : 'requires a migrated isolated database and STENO_DISPOSABLE_DB=YES',
}, async () => {
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  const user = randomUUID();
  const key = `verification:${user}`;
  const insertSession = (id, expiry) => pool.query(
    'INSERT INTO "session" ("id", "userId", "token", "updatedAt", "expiresAt") VALUES ($1,$2,$1,now(),$3)',
    [id, user, expiry],
  );
  const sessions = async () => (await pool.query('SELECT "id" FROM "session" WHERE "userId" = $1', [user])).rows;
  try {
    assert.equal((await pool.query(
      'SELECT count(*)::int AS count FROM pg_trigger WHERE tgname = $1 AND tgenabled = $2',
      ['replace_user_session_before_insert', 'O'],
    )).rows[0].count, 1);
    await pool.query('INSERT INTO "user" ("id","name","email","updatedAt") VALUES ($1,$2,$3,now())',
      [user, 'Disposable integration test', `${user}@example.test`]);
    const expiry = new Date(Date.now() + 60_000);
    await insertSession('first-' + user, expiry);
    await assert.rejects(insertSession('invalid-' + user, null), { code: '23502' });
    assert.deepEqual(await sessions(), [{ id: 'first-' + user }]);
    await Promise.all([1, 2, 3].map((n) => insertSession(`parallel-${n}-${user}`, expiry)));
    const surviving = await sessions();
    assert.equal(surviving.length, 1);
    await pool.query('UPDATE "user" SET "banned" = true WHERE "id" = $1', [user]);
    await assert.rejects(insertSession('banned-' + user, expiry), /Session creation denied/);
    assert.deepEqual(await sessions(), surviving);

    // Distinct pooled clients compete for the same shared quota row.
    const oldUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url;
    try {
      const { takeSharedQuota } = await import('../lib/shared-rate-limit.ts');
      const allowed = await Promise.all(Array.from({ length: 8 }, () => takeSharedQuota(key, 3, 60_000)));
      assert.equal(allowed.filter(Boolean).length, 3);
      await pool.query(`UPDATE "AbuseBucket" SET "resetAt" = now() - interval '1 day' WHERE "key" = $1`, [key]);
      await pool.query(`UPDATE "session" SET "expiresAt" = now() - interval '1 day' WHERE "userId" = $1`, [user]);
      const { pruneOperationalRows } = await import('../lib/db-maintenance.ts');
      const pruned = await pruneOperationalRows(0, { force: true });
      assert.equal(pruned?.logs, 0);
      assert.equal((await pool.query('SELECT 1 FROM "AbuseBucket" WHERE "key" = $1', [key])).rowCount, 0);
      assert.deepEqual(await sessions(), []);
    } finally {
      if (oldUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = oldUrl;
    }
  } finally {
    await pool.query('DELETE FROM "AbuseBucket" WHERE "key" = $1', [key]);
    await pool.query('DELETE FROM "user" WHERE "id" = $1', [user]);
    await pool.end();
  }
});

test('legacy fixture is archived and valid history survives', {
  skip: enabled && process.env.STENO_EXPECT_LEGACY_FIXTURE === 'YES' ? false : 'requires the disposable pre-migration legacy fixture',
}, async () => {
  const pool = new pg.Pool({ connectionString: url });
  try {
    const archive = await pool.query(
      'SELECT "row" FROM "LegacyTypingAttemptArchive" WHERE "id" = $1', ['legacy-fixture-null-attempt'],
    );
    assert.equal(archive.rows.length, 1);
    assert.equal(archive.rows[0].row.dictationId, null);
    assert.equal(archive.rows[0].row.correctCharacters, 7);
    const history = await pool.query(
      'SELECT "id", "wpm", "accuracy" FROM "TypingAttempt" WHERE "studentId" = $1', ['legacy-fixture-student'],
    );
    assert.deepEqual(history.rows, [{ id: 'legacy-fixture-valid-attempt', wpm: 3, accuracy: 100 }]);
    await assert.rejects(pool.query(
      'UPDATE "TypingAttempt" SET "dictationId" = NULL WHERE id = $1', ['legacy-fixture-valid-attempt'],
    ), { code: '23502' });
    await assert.rejects(pool.query(
      'UPDATE "TypingAttempt" SET "dictationId" = $2 WHERE id = $1',
      ['legacy-fixture-valid-attempt', 'missing-test-dictation'],
    ), { code: '23503' });
  } finally {
    await pool.end();
  }
});


test('maintenance coordinates workers and expires only eligible operational data', {
  skip: enabled ? false : 'requires a migrated isolated database and STENO_DISPOSABLE_DB=YES',
}, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const nonce = randomUUID();
  const student = nonce + '-student';
  const admin = nonce + '-admin';
  const login = (suffix) => nonce + '-' + suffix;
  const temp = login('temp');
  const receipt = 'stenotype:dictation:create:' + nonce;
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url;
  try {
    await pool.query(`INSERT INTO "user" (id,name,email,role,"updatedAt") VALUES
      ($1,'Test student',$1||'@example.test','student',now()),
      ($2,'Test admin',$2||'@example.test','admin',now())`, [student, admin]);
    const dictation = nonce + '-dictation';
    await pool.query('INSERT INTO "StudentProfile" (id, "userId", "updatedAt") VALUES ($1,$1,now())', [student]);
    await pool.query(`INSERT INTO "Dictation" (id, title, category, "referenceTranscript", "createdById", "updatedAt")
      VALUES ($1,'Cleanup test','GENERAL','A cleanup fixture.',$2,now())`, [dictation, admin]);
    await pool.query(`INSERT INTO "ResultDeletionCutoff" ("studentId", "dictationId", "expiresAt")
      VALUES ($1,$2,now()-interval '1 hour')`, [student, dictation]);
    await pool.query(`INSERT INTO "LoginAttempt" (id,email,"userId",success,"createdAt") VALUES
      ($1,'test@example.test',$6,false,now()-interval '31 days'),
      ($2,'test@example.test',$6,true,now()-interval '29 days'),
      ($3,'test@example.test',$7,true,now()-interval '91 days'),
      ($4,'test@example.test',$7,false,now()-interval '31 days'),
      ($5,'test@example.test',null,false,now()-interval '2 days')`,
      [login('student-old'),login('student-new'),login('admin-old'),login('admin-new'),login('detached-new'),student,admin]);
    await pool.query(`INSERT INTO verification (id,identifier,value,"expiresAt","updatedAt") VALUES
      ($1,$1,'',now()-interval '1 minute',now()), ($2,$2,'','9999-01-01',now())`, [temp,receipt]);

    const { pruneOperationalRows } = await import('../lib/db-maintenance.ts');
    const locker = await pool.connect();
    try {
      await locker.query('BEGIN');
      await locker.query('SELECT pg_advisory_xact_lock(19237141,1)');
      assert.equal(await pruneOperationalRows(undefined, { force: true }), null);
    } finally {
      await locker.query('ROLLBACK');
      locker.release();
    }
    assert.ok(await pruneOperationalRows(undefined, { force: true }));
    assert.equal(await pruneOperationalRows(), null, 'separate workers share the durable schedule');
    const remaining = await pool.query('SELECT id FROM "LoginAttempt" WHERE id LIKE $1 ORDER BY id', [nonce+'-%']);
    assert.deepEqual(remaining.rows.map(({id})=>id), ['admin-new','detached-new','student-new'].map(login));
    const verification = await pool.query('SELECT id FROM verification WHERE id IN ($1,$2)', [temp,receipt]);
    assert.deepEqual(verification.rows, [{id:receipt}]);
    assert.equal((await pool.query('SELECT 1 FROM "ResultDeletionCutoff" WHERE "studentId" = $1', [student])).rowCount, 0);
  } finally {
    await pool.query('DELETE FROM "LoginAttempt" WHERE id LIKE $1', [nonce+'-%']);
    await pool.query('DELETE FROM verification WHERE id IN ($1,$2)', [temp,receipt]);
    await pool.query('DELETE FROM "Dictation" WHERE id = $1', [nonce + '-dictation']);
    await pool.query('DELETE FROM "user" WHERE id IN ($1,$2)', [student,admin]);
    await pool.end();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});

test('queued PostgreSQL queries are attributed to the request that acquires the client', {
  skip: enabled ? false : 'requires an isolated PostgreSQL database and STENO_DISPOSABLE_DB=YES',
}, async () => {
  const pool = new TimedPgPool({ connectionString: url, max: 1 });
  try {
    const held = await pool.connect();
    const queued = measureDbAcquisition(async timing => {
      await pool.query('SELECT 1');
      return timing;
    });
    const releasing = await measureDbAcquisition(async timing => {
      held.release();
      assert.equal((await queued).acquisitions, 1);
      return timing;
    });
    assert.equal((await queued).queryCount, 1);
    assert.equal(releasing.queryCount, 0);
  } finally {
    await pool.end();
  }
});

test('sign-in reserves concurrent account, pair and address allowances atomically', {
  skip: enabled ? false : 'requires a migrated isolated database and STENO_DISPOSABLE_DB=YES',
}, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const { admitSignIn, signInQuotaKeys } = await import('../lib/sign-in-quota.ts');
  const nonce = randomUUID();
  const first = signInQuotaKeys(nonce + '@example.test', '192.0.2.1', nonce);
  const other = signInQuotaKeys(nonce + '-other@example.test', '192.0.2.1', nonce);
  const elsewhere = signInQuotaKeys(nonce + '@example.test', '192.0.2.2', nonce);
  const keys = [...new Set([...first, ...other, ...elsewhere].map(({ key }) => key))];
  const counts = async () => Object.fromEntries((await pool.query(
    'SELECT "key", "count" FROM "AbuseBucket" WHERE "key" = ANY($1)', [keys],
  )).rows.map(({ key, count }) => [key, count]));
  try {
    const contested = await Promise.all(Array.from({ length: 12 }, () => admitSignIn(first)));
    assert.equal(contested.filter(Boolean).length, 4);
    assert.deepEqual(await counts(), Object.fromEntries(first.map(({ key }) => [key, 4])));
    assert.equal(await admitSignIn(other), true, 'an unrelated classmate has a separate pair and account budget');
    assert.equal(await admitSignIn(elsewhere), true, 'the same account can use another address within its account budget');

    await pool.query('UPDATE "AbuseBucket" SET "count" = 320 WHERE "key" = $1', [first[1].key]);
    const full = await counts();
    assert.equal(await admitSignIn(other), false, 'the aggregate address backstop still applies');
    assert.deepEqual(await counts(), full, 'a rejected address debit leaves account and pair counts unchanged');

    await pool.query('UPDATE "AbuseBucket" SET "count" = 20 WHERE "key" = $1', [first[0].key]);
    const capped = await counts();
    assert.equal(await admitSignIn(elsewhere), false, 'an address change cannot bypass the account ceiling');
    assert.deepEqual(await counts(), capped);
  } finally {
    await pool.query('DELETE FROM "AbuseBucket" WHERE "key" = ANY($1)', [keys]);
    await pool.end();
  }
});

test('expired counter pruning has a shared claim and preserves active and locked rows', {
  skip: enabled ? false : 'requires a migrated isolated database and STENO_DISPOSABLE_DB=YES',
}, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const { pruneExpiredAbuseBuckets } = await import('../lib/db-maintenance.ts');
  const nonce = randomUUID();
  const locker = await pool.connect();
  try {
    await pool.query(`INSERT INTO "AbuseBucket" ("key", "count", "resetAt")
      SELECT $1 || '-' || i, 1, now() - interval '1 day'
      FROM generate_series(1, 501) AS i`, [nonce]);
    await pool.query(`INSERT INTO "AbuseBucket" ("key", "count", "resetAt")
      VALUES ($1, 1, now() + interval '1 day')`, [nonce + '-active']);
    await locker.query('BEGIN');
    await locker.query('SELECT pg_advisory_xact_lock(19237141, 2)');
    assert.equal(await pruneExpiredAbuseBuckets({ force: true }), null);
    await locker.query('ROLLBACK');

    await locker.query('BEGIN');
    await locker.query('SELECT "key" FROM "AbuseBucket" WHERE "key" = $1 FOR UPDATE', [nonce + '-1']);
    assert.equal(await pruneExpiredAbuseBuckets({ force: true }), 500);
    assert.equal(await pruneExpiredAbuseBuckets(), null);
    const remaining = async () => (await pool.query(
      'SELECT "key" FROM "AbuseBucket" WHERE "key" LIKE $1 ORDER BY "key"', [nonce + '-%'],
    )).rows.map(row => row.key);
    assert.deepEqual(await remaining(), [nonce + '-1', nonce + '-active']);
    await locker.query('ROLLBACK');
    assert.equal(await pruneExpiredAbuseBuckets({ force: true }), 1);
    assert.deepEqual(await remaining(), [nonce + '-active']);
  } finally {
    await locker.query('ROLLBACK');
    locker.release();
    await pool.query('DELETE FROM "AbuseBucket" WHERE "key" LIKE $1', [nonce + '-%']);
    await pool.end();
  }
});
