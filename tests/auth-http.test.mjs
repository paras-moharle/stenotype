import test from 'node:test';
import { signInRequest } from './sign-in-request.mjs';
import assert from 'node:assert/strict';
import pg from 'pg';
import { resultRevision } from '../lib/admin/result-revision.ts';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * End-to-end auth smoke test against a running server.
 *
 * Skipped by default. Run it against a production build:
 *
 *   NODE_ENV=production pnpm build
 *   NODE_ENV=production pnpm start &
 *   SMOKE_BASE_URL=http://localhost:3000 \
 *   SMOKE_EMAIL=you@example.com \
 *   SMOKE_PASSWORD=your-password \
 *   pnpm test:smoke
 *
 * It signs in, checks the session, signs out, and asserts the session
 * is actually dead afterwards. That last assertion is the one that
 * would have caught the P2028 sign-out outage: a failed sign-out
 * leaves the session alive even though the UI redirects to /login.
 */
const base = process.env.SMOKE_BASE_URL?.replace(/\/+$/, '');
const email = process.env.SMOKE_EMAIL;
const password = process.env.SMOKE_PASSWORD;

const skip =
  !base || !email || !password
    ? 'set SMOKE_BASE_URL, SMOKE_EMAIL and SMOKE_PASSWORD to run'
    : false;

// Better Auth allows three sign-ins in a ten-second window per IP.
async function waitForSignInWindow(response) {
  if (response.status !== 429) return false;
  const seconds = Number(response.headers.get('x-retry-after') ?? NaN);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10) return false;
  await delay(seconds * 1000 + 150);
  return true;
}

const cookieHeader = (headers) =>
  headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .filter(Boolean)
    .join('; ');

// Better Auth rejects state-changing requests that arrive without an
// Origin header (CSRF protection). Browsers always send one, so the
// test must too.
const deviceCookie = headers => headers.getSetCookie().find(value => /^(?:__Host-)?stenotype\.device=/.test(value))?.split(';')[0];
let seedDeviceCookie;

const jsonHeaders = {
  'Content-Type': 'application/json',
  Origin: base,
};

test('sign-out clears the cookie and kills the session', { skip }, async () => {
  const home = await fetch(base);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('vary') ?? '', /(?:^|,\s*)rsc(?:,|$)/i);
  for (const path of ['/', '/about', '/typing']) {
    const publicEntry = await fetch(base + path, { redirect: 'manual' });
    const policy = publicEntry.headers.get('cache-control') ?? '';
    assert.match(policy, /max-age=0/);
    assert.match(policy, /must-revalidate/);
    assert.doesNotMatch(policy, /stale-while-revalidate/);
    await publicEntry.arrayBuffer();
  }
  const enforced = home.headers.get('content-security-policy') ?? '';
  for (const directive of ["object-src 'none'", "frame-src 'none'", "form-action 'self'"]) {
    assert.ok(enforced.split('; ').includes(directive));
  }
  assert.doesNotMatch(enforced, /(?:default|script)-src/);
  assert.match(home.headers.get('content-security-policy-report-only') ?? '', /script-src/);
  assert.match(home.headers.get('permissions-policy') ?? '', /camera=\(\)/);
  await home.arrayBuffer();

  const loginPage = await fetch(base + '/login');
  const registration = deviceCookie(loginPage.headers);
  assert.ok(registration, 'a fresh login page establishes the browser before sign-in');
  assert.match(loginPage.headers.get('cache-control') ?? '', /no-store/);
  const revisit = await fetch(base + '/login', { headers: { cookie: registration } });
  assert.equal(deviceCookie(revisit.headers), undefined, 'login preserves an existing registration');

  // 1. Sign in.
  const signIn = await signInRequest(`${base}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ email, password }),
  });
  assert.equal(signIn.status, 200, `sign-in returned ${signIn.status}`);
  assert.match(signIn.headers.get('server-timing') ?? '', /pg_acquire;dur=[0-9.]+;desc="checkouts=[1-9][0-9]*/);

  for (const phase of ['credential_lookup', 'password_work', 'device_session']) {
    assert.ok(signIn.headers.get('server-timing')?.includes(phase + ';dur='));
  }

  const signInBody = await signIn.json();
  assert.deepEqual(Object.keys(signInBody), ['user'], 'the cookie is the only credential in the response');
  assert.equal(signInBody.user.email, email);
  const cookie = cookieHeader(signIn.headers);
  assert.match(cookie, /better-auth\.session_token=/, 'no session cookie set');

  seedDeviceCookie = deviceCookie(signIn.headers);
  assert.ok(seedDeviceCookie, 'student sign-in issues a device cookie');
  const deviceHeader = signIn.headers.getSetCookie().find(value => value.startsWith(seedDeviceCookie));
  assert.match(deviceHeader, /HttpOnly/);
  assert.match(deviceHeader, /SameSite=Lax/);
  assert.match(deviceHeader, /Max-Age=31536000/);
  const sessionOnly = cookie.split('; ').find(value => value.includes('session_token='));
  const mismatch = await fetch(base + '/api/auth/get-session', { headers: { cookie: sessionOnly } });
  assert.equal(mismatch.status, 200);
  assert.equal(await mismatch.json(), null);
  const guest = await fetch(base + '/', { headers: { cookie: seedDeviceCookie }, redirect: 'manual' });
  assert.equal(guest.status, 200);
  assert.match(guest.headers.get('cache-control') ?? '', /must-revalidate/);
  assert.match(await guest.text(), /Sign in/);

  // 2. The session is alive.
  const before = await fetch(`${base}/api/auth/get-session`, {
    headers: { cookie },
  });
  assert.equal(before.status, 200, 'get-session failed');
  const authenticated = await before.json();
  assert.ok(authenticated?.user, 'session should exist after sign-in');
  assert.deepEqual(Object.keys(authenticated.session).sort(), ['expiresAt', 'id', 'updatedAt']);
  assert.ok(authenticated.session.id);
  assert.match(before.headers.get('cache-control') ?? '', /private, no-store/);

  const database = process.env.STENO_INTEGRATION_DATABASE_URL;
  if (database && process.env.STENO_DISPOSABLE_DB === 'YES' &&
      ['localhost', '127.0.0.1'].includes(new URL(database).hostname) &&
      ['localhost', '127.0.0.1'].includes(new URL(base).hostname)) {
    const pool = new pg.Pool({ connectionString: database });
    try {
      const profile = await pool.query('SELECT status FROM "StudentProfile" WHERE "userId" = $1', [authenticated.user.id]);
      assert.equal(profile.rows[0]?.status, 'ACTIVE');
      try {
        await pool.query(`UPDATE "StudentProfile" SET status = 'INACTIVE' WHERE "userId" = $1`, [authenticated.user.id]);
        for (const path of ['/', '/student/dashboard']) {
          const deniedPage = await fetch(base + path, { headers: { cookie }, redirect: 'manual' });
          assert.equal(deniedPage.status, 307, path);
          assert.equal(new URL(deniedPage.headers.get('location'), base).pathname, '/login');
        }
        assert.equal((await fetch(base + '/api/dictations?id=unused', { headers: { cookie } })).status, 403);
      } finally {
        await pool.query('UPDATE "StudentProfile" SET status = $2 WHERE "userId" = $1', [authenticated.user.id, profile.rows[0].status]);
      }

      for (const hours of [4, 12, 24]) {
        const aged = await pool.query(`
          UPDATE "session" SET "updatedAt" = now() - ($2 * interval '1 hour'), "expiresAt" = now() + interval '7 days' - ($2 * interval '1 hour')
          WHERE "userId" = (SELECT id FROM "user" WHERE email = $1)
          RETURNING "expiresAt"
        `, [email, hours]);
        assert.equal(aged.rowCount, 1);
        const page = await fetch(`${base}/student/dashboard`, { headers: { cookie } });
        assert.equal(page.status, 200);
        assert.equal(page.headers.getSetCookie().length, 0);
        for (const [path, destination] of [['/', '/student/dashboard'], ['/about', '/student/dashboard'], ['/typing', '/student/typing'], ['/login', '/student/dashboard']]) {
          const response = await fetch(base + path, { headers: { cookie }, redirect: 'manual' });
          assert.equal(response.status, 307, path);
          assert.equal(new URL(response.headers.get('location'), base).pathname, destination);
        }
        const stored = await pool.query('SELECT "expiresAt" FROM "session" WHERE "userId" = (SELECT id FROM "user" WHERE email = $1)', [email]);
        assert.equal(+stored.rows[0].expiresAt, +aged.rows[0].expiresAt, 'render must leave renewal eligibility intact');
        const renewed = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } });
        assert.equal(renewed.status, 200);
        assert.match(renewed.headers.get('cache-control') ?? '', /private, no-store/);
        assert.match(cookieHeader(renewed.headers), /better-auth\.session_token=/);
        assert.ok(Date.parse((await renewed.json()).session.expiresAt) > +aged.rows[0].expiresAt);
      }
    } finally {
      await pool.end();
    }
  }

  // A routing preference is disposable and never establishes authorization.
  const preference = cookie + '; steno_workspace=student';
  const restored = await fetch(base, { headers: { cookie: preference }, redirect: 'manual' });
  assert.equal(restored.status, 307);
  assert.match(restored.headers.get('cache-control') ?? '', /private, no-store/);
  const restorePath = restored.headers.get('location');
  assert.equal(new URL(restorePath, base).pathname, '/student/dashboard');
  assert.equal((await fetch(new URL(restorePath, base), { headers: { cookie: preference } })).status, 200);
  const changedRole = await fetch(base, { headers: { cookie: cookie + '; steno_workspace=admin' } });
  assert.equal(new URL(changedRole.url).pathname, '/student/dashboard');
  await changedRole.arrayBuffer();
  const hintOnly = await fetch(base, { headers: { cookie: 'steno_workspace=admin' }, redirect: 'manual' });
  assert.equal(hintOnly.status, 200);
  const lostDevice = await fetch(base, { headers: { cookie: preference.replace(/(?:__Host-)?stenotype[.]device=[^;]+;?/g, '') } });
  assert.equal(new URL(lostDevice.url).pathname, '/');
  assert.match(await lostDevice.text(), /Sign in/);

  // 3. Sign out with the same session intent the browser sends.
  const trace = crypto.randomUUID();
  const logout = () => fetch(`${base}/api/auth/sign-out`, {
    method: 'POST',
    headers: { cookie, Origin: base, 'x-stenotype-session': authenticated.session.id, 'x-stenotype-logout-trace': trace },
  });
  const signOut = await logout();
  assert.equal(
    signOut.status,
    200,
    'sign-out must not return 415 (missing Content-Type) or 500 (P2028)'
  );
  assert.match(signOut.headers.get('server-timing') ?? '', /pg_acquire;dur=[0-9.]+;desc="checkouts=1 /);
  assert.match(
    signOut.headers.getSetCookie().join('\n'),
    /better-auth\.session_token=;/,
    'sign-out must send a Set-Cookie that clears the session token'
  );

  assert.equal(signOut.headers.get('x-request-id'), trace);
  assert.deepEqual(await signOut.json(), { success: true, revoked: true });
  const retried = await logout();
  assert.equal(retried.status, 200);
  assert.deepEqual(await retried.json(), { success: true, revoked: false });

  // 4. Confirm with the original cookie even when the client lost Set-Cookie.
  assert.equal(deviceCookie(signOut.headers), undefined, 'sign-out keeps the registered browser cookie');
  const after = await fetch(`${base}/api/auth/get-session?disableRefresh=true`, {
    headers: { cookie },
  });
  assert.equal(after.status, 200, 'get-session failed after sign-out');
  const revokedHome = await fetch(base, { headers: { cookie: preference } });
  assert.equal(new URL(revokedHome.url).pathname, '/');
  assert.match(await revokedHome.text(), /Sign in/);

  assert.equal(await after.json(), null, 'session survived sign-out');
});

const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;
const localSuite = !skip && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname);

test('local admin policy, provisioning and idempotent dictation history', {
  skip: !localSuite || !adminEmail || !adminPassword ? 'requires seeded loopback CI credentials' : false,
}, async () => {
  async function call(path, { method = 'GET', cookie, body, headers = {} } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      redirect: 'manual',
      headers: { ...(method === 'GET' ? {} : jsonHeaders), ...(cookie ? { cookie } : {}), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (method !== 'GET' && path.startsWith('/api/admin/')) {
      const timing = response.headers.get('server-timing') ?? '';
      assert.match(timing, /mutation;dur=[0-9.]+/);
      assert.match(timing, /pg_roundtrip;dur=[0-9.]+;desc="statements=\d+"/);
      if (process.env.STENO_REPORT_MUTATION_TIMING === '1') {
        const operation = path.split('/').filter(part => ['students', 'dictations', 'results', 'ban', 'revoke-sessions'].includes(part)).join('/');
        console.log(JSON.stringify({ method, operation, status: response.status, timing }));
      }
    }
    return response;
  }

  let browserCookie;
  const chrome = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36';
  const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0';
  async function signInResponse(email, password, device = email === process.env.SMOKE_EMAIL ? seedDeviceCookie : browserCookie, userAgent = chrome) {
    const request = () => signInRequest(`${base}/api/auth/sign-in/email`, {
      method: 'POST', headers: { ...jsonHeaders, 'User-Agent': userAgent, ...(device && { Cookie: device }) },
      body: JSON.stringify({ email, password }),
    });
    let response = await request();
    if (await waitForSignInWindow(response)) response = await request();
    return response;
  }

  async function signIn(email, password) {
    const response = await signInResponse(email, password);
    assert.equal(response.status, 200);
    if (email === process.env.SMOKE_EMAIL) seedDeviceCookie = deviceCookie(response.headers) ?? seedDeviceCookie;
    else browserCookie = deviceCookie(response.headers) ?? browserCookie;
    return cookieHeader(response.headers);
  }

  const wrongOrigin = await fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST', headers: { ...jsonHeaders, Origin: 'https://invalid.example' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(wrongOrigin.status, 403);
  assert.equal((await signInResponse(adminEmail, 'incorrect-ci-password')).status, 401);
  const admin = await signIn(adminEmail, adminPassword);
  assert.equal((await call('/admin', { cookie: admin })).status, 200);
  for (const path of ['/', '/about', '/typing', '/login', '/student/profile']) {
    const response = await call(path, { cookie: admin });
    assert.equal(response.status, 307, path);
    assert.equal(new URL(response.headers.get('location'), base).pathname, '/admin', path);
  }

  assert.equal((await call('/api/auth/admin/list-users', { cookie: admin })).status, 404);

  const adminSession = await call('/api/auth/get-session', { cookie: admin });
  const { user: adminIdentity, session: adminSessionInfo } = await adminSession.json();
  assert.equal((await call(`/api/admin/users/${adminIdentity.id}/ban`, {
    method: 'POST', cookie: admin, body: { banned: true },
  })).status, 400);

  const email = `practice-${crypto.randomUUID()}@example.test`;
  const password = 'local-only-test-password';
  const created = await call('/api/admin/students', {
    method: 'POST', cookie: admin, body: { email, password, name: 'Practice Test' },
  });
  assert.equal(created.status, 201);
  const { student } = await created.json();
  const duplicateStudent = await call('/api/admin/students', {
    method: 'POST', cookie: admin, body: { email, password, name: 'Practice Test' },
  });
  assert.equal(duplicateStudent.status, 409);
  for (const [limit, expectedLimit] of [[3, 2], [2, 3]]) {
    assert.equal((await call(`/api/admin/students/${student.id}/devices`, {
      method: 'POST', cookie: admin, body: { action: 'limit', limit, expectedLimit },
    })).status, 200);
  }
  const beforeLogin = await call('/api/admin/students?q=' + encodeURIComponent(email), { cookie: admin });
  assert.equal((await beforeLogin.json()).students[0].lastLogin, null, 'device changes do not count as sign-ins');
  const studentCookie = await signIn(email, password);
  // A tab can wait for the browser-wide lock while another account signs
  // in. The newer cookie must survive intents submitted from the old tab.
  const staleSessionHeaders = { 'x-stenotype-session': adminSessionInfo.id };
  const staleLogout = await call('/api/auth/sign-out', { method: 'POST', cookie: studentCookie, headers: staleSessionHeaders, body: {} });
  assert.equal(staleLogout.status, 409);
  assert.equal(staleLogout.headers.getSetCookie().length, 0);
  const stalePassword = await call('/api/student/password', {
    method: 'POST', cookie: studentCookie, headers: staleSessionHeaders,
    body: { currentPassword: password, newPassword: 'must-not-change-password' },
  });
  assert.equal(stalePassword.status, 409);
  assert.equal(stalePassword.headers.getSetCookie().length, 0);
  const stillCurrent = await (await call('/api/auth/get-session', { cookie: studentCookie })).json();
  assert.equal(stillCurrent.user.id, student.user.id);
  assert.equal((await call('/api/admin/students', { cookie: studentCookie })).status, 403);
  assert.equal((await call('/student/dashboard', { cookie: studentCookie })).status, 200);

  const transcript = 'Alpha beta gamma delta.';
  const published = await call('/api/admin/dictations', {
    method: 'POST',
    cookie: admin,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: { title: 'CI dictation', category: 'GENERAL', referenceTranscript: transcript, status: 'PUBLISHED', youtubeId: 'dQw4w9WgXcQ', durationSeconds: 198 },
  });
  assert.equal(published.status, 201);
  const { dictation } = await published.json();
  const metadata = await call(`/api/dictations?id=${dictation.id}`, { cookie: studentCookie });
  assert.equal(metadata.status, 200);
  const { dictation: selected, practice: ticket } = await metadata.json();
  assert.match(metadata.headers.get('cache-control'), /no-store/);
  assert.ok(ticket.practiceTicket);
  assert.equal(selected.id, dictation.id);
  assert.equal(Object.hasOwn(selected, 'referenceTranscript'), false);
  const searchUrl = '/api/dictations?q=CI+dictation';
  assert.equal((await call(searchUrl)).status, 401);
  assert.equal((await call(searchUrl, { cookie: admin })).status, 403);
  const catalogSearch = await call(searchUrl, { cookie: studentCookie });
  assert.match(catalogSearch.headers.get('cache-control') ?? '', /private, no-store/);
  const searchResult = await catalogSearch.json();
  assert.deepEqual(searchResult.items.find(item => item.id === dictation.id), selected);
  assert.equal(JSON.stringify(searchResult).includes(transcript), false);
  const catalog = await call('/student/dictations?q=CI+dictation', { cookie: studentCookie });
  assert.equal(catalog.status, 200);
  const catalogHtml = await catalog.text();
  assert.ok(catalogHtml.includes(`/student/results/dictation/${dictation.id}`));
  assert.match(catalogHtml, /youtube\.com\/watch\?v=dQw4w9WgXcQ/);
  assert.match(catalogHtml, /View dictation/);
  assert.ok(catalogHtml.includes(`/student/typing?mode=dictation&amp;dictationId=${dictation.id}`));
  assert.ok(!catalogHtml.includes(transcript));
  const practice = await call(`/student/typing?mode=dictation&dictationId=${dictation.id}`, { cookie: studentCookie });
  assert.equal(practice.status, 200);
  const practiceHtml = await practice.text();
  // The browser suite checks the selected title after client hydration.
  assert.ok(!practiceHtml.includes(transcript));
  const studyPath = `/api/dictations/${dictation.id}/study`;
  assert.equal((await call(studyPath)).status, 401);
  const study = await call(studyPath, { cookie: studentCookie });
  assert.equal(study.status, 200);
  assert.match(study.headers.get('cache-control'), /no-store/);
  const studyData = await study.json();
  assert.equal(studyData.transcript, transcript);
  assert.deepEqual(studyData.dictation, selected);

  // Edit before any attempt exists. The previous revision must come from
  // the admin edit transaction, not from an already persisted result.
  const transcriptEdit = await call(`/api/admin/dictations/${dictation.id}`, {
    method: 'PUT', cookie: admin, body: { referenceTranscript: 'An updated practice passage.' },
  });
  assert.equal(transcriptEdit.status, 200);
  const body = { ...ticket, passageId: dictation.id, typed: transcript, elapsedMs: 60_000 };
  const posts = await Promise.all([1, 2].map(() =>
    call('/api/attempts', { method: 'POST', cookie: studentCookie, body })
  ));
  assert.deepEqual(posts.map((response) => response.status), [200, 200]);
  const [result, duplicate] = await Promise.all(posts.map((response) => response.json()));
  assert.equal(result.attemptId, duplicate.attemptId);
  assert.equal(result.scoreVersion, 3);
  assert.equal(duplicate.scoreVersion, 3);
  assert.equal(result.score.accuracy, 100);
  assert.equal(result.reference, transcript);

  const editorRead = await call(`/api/admin/dictations/${dictation.id}`, { cookie: admin });
  const editorVersion = (await editorRead.json()).dictation.updatedAt;
  const recordingTicket = (await (await call(`/api/dictations?id=${dictation.id}`, { cookie: studentCookie })).json()).practice;
  const edit = await call(`/api/admin/dictations/${dictation.id}`, {
    method: 'PUT', cookie: admin, body: { youtubeId: 'abcdefghijk' },
  });
  assert.equal(edit.status, 200);
  assert.equal((await edit.json()).dictation.durationSeconds, null);
  const stale = await call(`/api/admin/dictations/${dictation.id}`, {
    method: 'PUT', cookie: admin, body: { title: 'Stale draft', expectedUpdatedAt: editorVersion },
  });
  assert.equal(stale.status, 409);
  const supersededRecording = await call('/api/attempts', {
    method: 'POST', cookie: studentCookie, body: { ...body, ...recordingTicket },
  });
  assert.equal(supersededRecording.status, 409);
  assert.equal((await supersededRecording.json()).code, 'PRACTICE_UNAVAILABLE');
  for (const status of ['ARCHIVED', 'PUBLISHED']) {
    assert.equal((await call(`/api/admin/dictations/${dictation.id}`, {
      method: 'PUT', cookie: admin, body: { status },
    })).status, 200);
  }
  const retry = await call('/api/attempts', { method: 'POST', cookie: studentCookie, body });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).reference, transcript, 'saved results survive archiving and republishing');
  // Two commits/replays, one recovery, and one rejected recording used
  // four slots. Saturate the remaining per-process budget.
  for (let index = 0; index < 26; index++) {
    const replay = await call('/api/attempts', { method: 'POST', cookie: studentCookie, body });
    assert.equal(replay.status, 200);
  }
  const limited = await call('/api/attempts', {
    method: 'POST', cookie: studentCookie, body: { ...body, submissionKey: crypto.randomUUID() },
  });
  assert.equal(limited.status, 429);
  for (let index = 0; index < 3; index++) {
    const recovered = await call('/api/attempts', { method: 'POST', cookie: studentCookie, body });
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).attemptId, result.attemptId);
  }
  assert.equal((await call('/api/attempts', { method: 'POST', cookie: studentCookie, body })).status, 429);

  const otherStudent = await signIn(process.env.SMOKE_EMAIL, process.env.SMOKE_PASSWORD);
  const otherHistory = await call(`/api/student/attempts?dictationId=${dictation.id}`, { cookie: otherStudent });
  assert.deepEqual((await otherHistory.json()).attempts, []);
  const otherDetail = await call(`/student/results/${result.attemptId}`, { cookie: otherStudent });
  if (otherDetail.status === 200) {
    // Next.js can stream the not-found boundary after sending HTTP 200.
    assert.match(await otherDetail.text(), /Page not found/);
  } else {
    assert.equal(otherDetail.status, 404);
  }

  const history = await call(`/api/student/attempts?dictationId=${dictation.id}`, { cookie: studentCookie });
  assert.equal((await history.json()).attempts.length, 1);

  const post = (input) => call('/api/attempts', { method: 'POST', cookie: otherStudent, body: input });
  assert.equal((await post(body)).status, 409, 'another student cannot use the signed ticket');
  const fresh = (await (await call(`/api/dictations?id=${dictation.id}`, { cookie: otherStudent })).json()).practice;
  const unsaved = { ...body, ...fresh };
  assert.equal((await post({ ...unsaved, practiceTicket: fresh.practiceTicket + 'x' })).status, 409);
  assert.equal((await post({ ...unsaved, submissionKey: crypto.randomUUID() })).status, 409);
  assert.equal((await post({ ...unsaved, passageId: 'different-dictation' })).status, 409);

  const unpublish = await call(`/api/admin/dictations/${dictation.id}`, {
    method: 'PUT', cookie: admin, body: { status: 'DRAFT' },
  });
  assert.equal(unpublish.status, 200);
  assert.equal((await call(studyPath, { cookie: studentCookie })).status, 404);
  assert.equal((await call(`/api/dictations?id=${dictation.id}`, { cookie: studentCookie })).status, 404);

  assert.equal((await post(unsaved)).status, 409);
  assert.equal((await call(`/api/admin/dictations/${dictation.id}`, {
    method: 'PUT', cookie: admin, body: { status: 'PUBLISHED' },
  })).status, 200);
  assert.equal((await post(unsaved)).status, 409, 'a prior publication cannot be reused after republishing');

  const disappearing = await call('/api/admin/dictations', {
    method: 'POST', cookie: admin, headers: { 'Idempotency-Key': crypto.randomUUID() }, body: { title: 'Disposable deletion test', category: 'LEGAL', referenceTranscript: transcript, status: 'PUBLISHED' },
  });
  assert.equal(disappearing.status, 201);
  const disappearingId = (await disappearing.json()).dictation.id;
  const loadDisappearing = async () =>
    (await (await call(`/api/dictations?id=${disappearingId}`, { cookie: otherStudent })).json()).practice;
  const beforeArchive = await loadDisappearing();
  const changeStatus = (status) => call(`/api/admin/dictations/${disappearingId}`, { method: 'PUT', cookie: admin, body: { status } });
  assert.equal((await changeStatus('ARCHIVED')).status, 200);
  assert.equal((await post({ ...body, ...beforeArchive, passageId: disappearingId })).status, 409);
  assert.equal((await changeStatus('PUBLISHED')).status, 200);
  assert.equal((await post({ ...body, ...beforeArchive, passageId: disappearingId })).status, 409);
  const beforeDelete = await loadDisappearing();
  assert.equal((await call(`/api/admin/dictations/${disappearingId}`, { method: 'DELETE', cookie: admin })).status, 200);
  assert.equal((await post({ ...body, ...beforeDelete, passageId: disappearingId })).status, 409);
  const emptyHistory = await call('/api/student/attempts', { cookie: otherStudent });
  assert.deepEqual((await emptyHistory.json()).attempts, []);

  const issue = async () => {
    const response = await call(`/api/dictations?id=${dictation.id}`, { cookie: otherStudent });
    assert.equal(response.status, 200);
    return { ...body, ...(await response.json()).practice, typed: 'An updated practice passage.' };
  };
  const first = await issue();
  const initialResult = await post(first);
  assert.equal(initialResult.status, 200);
  const savedId = (await initialResult.json()).attemptId;
  const older = await issue();
  const newer = await issue();
  const replacementAttempt = { ...newer, typed: 'An updated practice passage!' };
  const [oldWrite, newWrite] = await Promise.all([post(older), post(replacementAttempt)]);
  assert.ok([200, 409].includes(oldWrite.status));
  assert.equal(newWrite.status, 200);
  assert.equal((await newWrite.json()).attemptId, savedId);
  assert.equal((await post(first)).status, 409, 'an accepted older submission cannot replace the new result');
  assert.equal((await post(older)).status, 409, 'an older ticket cannot replace the current result');
  const retryReplacement = await post(replacementAttempt);
  assert.equal(retryReplacement.status, 200);
  assert.equal((await retryReplacement.json()).attemptId, savedId);
  const rejected = await issue();
  assert.equal((await post({ ...rejected, typed: '' })).status, 400);
  assert.equal((await post(replacementAttempt)).status, 200, 'failed replacementAttempt did not change the accepted result');
  const currentResults = await call(`/api/student/attempts?dictationId=${dictation.id}`, { cookie: otherStudent });
  assert.deepEqual((await currentResults.json()).attempts.map(result => result.id), [savedId]);
  const detail = await call(`/student/results/dictation/${dictation.id}`, { cookie: otherStudent });
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /Transcription review/);


  const studentAccount = `/api/admin/users/${student.user.id}`;
  const status = await call(`/api/admin/students/${student.id}`, {
    method: 'PUT', cookie: admin, body: { status: 'INACTIVE', expected: { status: 'ACTIVE' } },
  });
  assert.equal(status.status, 200);
  assert.equal((await call('/api/dictations', { cookie: studentCookie })).status, 401);
  assert.equal((await call('/api/student/attempts', { cookie: studentCookie })).status, 401);
  assert.equal((await signInResponse(email, password)).status, 403);

  const activation = await call(`/api/admin/students/${student.id}`, {
    method: 'PUT', cookie: admin, body: { status: 'ACTIVE', expected: { status: 'INACTIVE' } },
  });
  assert.equal(activation.status, 200);
  const activatedCookie = await signIn(email, password);
  assert.equal((await call('/api/student/attempts', { cookie: activatedCookie })).status, 200);

  const revoked = await call(`${studentAccount}/revoke-sessions`, { method: 'POST', cookie: admin });
  assert.equal(revoked.status, 200);
  assert.equal((await revoked.json()).revoked, 1);
  assert.equal((await call('/api/dictations', { cookie: activatedCookie })).status, 401);

  const newCookie = await signIn(email, password);
  const ban = await call(`${studentAccount}/ban`, { method: 'POST', cookie: admin, body: { banned: true } });
  assert.equal(ban.status, 200);
  assert.equal((await call('/api/dictations', { cookie: newCookie })).status, 401);
  const blockedSignIn = await signInResponse(email, password);
  assert.equal(blockedSignIn.status, 403);
  const unban = await call(`${studentAccount}/ban`, { method: 'POST', cookie: admin, body: { banned: false } });
  assert.equal(unban.status, 200);
  const restoredCookie = await signIn(email, password);
  const studentPath = `/api/admin/students/${student.id}`;
  const changeStudent = (body) => call(studentPath, { method: 'PUT', cookie: admin, body });
  assert.equal((await changeStudent({ name: 'Newer Name', expected: { name: student.user.name } })).status, 200);
  const phoneEdit = await changeStudent({ phone: '12345', expected: { phone: null } });
  assert.equal((await phoneEdit.json()).student.user.name, 'Newer Name');
  assert.equal((await changeStudent({ name: 'Old tab', expected: { name: student.user.name } })).status, 409);
  assert.equal((await changeStudent({ email: process.env.SMOKE_EMAIL, expected: { email } })).status, 409);
  const nextEmail = `changed-${crypto.randomUUID()}@example.test`;
  assert.equal((await changeStudent({ email: nextEmail.toUpperCase(), expected: { email } })).status, 200);
  assert.equal((await call('/api/student/attempts', { cookie: restoredCookie })).status, 401);
  assert.equal((await signInResponse(email, password)).status, 401);
  const updatedLogin = await signIn(nextEmail, password);

  const listResult = await call(`/api/admin/students?q=${encodeURIComponent(nextEmail)}`, { cookie: admin });
  const managed = (await listResult.json()).students[0];
  assert.equal(managed.user.email, nextEmail);
  const reset = { action: 'reset-password', expectedCredentialRevision: managed.user.updatedAt };
  const resetCalls = await Promise.all([1, 2].map(() => call(studentPath, { method: 'POST', cookie: admin, body: reset })));
  assert.deepEqual(resetCalls.map(value => value.status).sort(), [200, 409]);
  const resetResponse = resetCalls.find(value => value.status === 200);
  assert.match(resetResponse.headers.get('cache-control'), /no-store/);
  const { password: replacement, credentialRevision } = await resetResponse.json();
  assert.equal(typeof replacement, 'string');
  assert.ok(Date.parse(credentialRevision) > Date.parse(managed.user.updatedAt));
  const unchangedAccess = await call(studentPath, { method: 'POST', cookie: admin, body: {
    action: 'set-access', enabled: true, expectedCredentialRevision: credentialRevision,
  } });
  assert.equal(unchangedAccess.status, 200, 'the password reset response supplies the next usable account revision');
  assert.equal((await call('/api/student/attempts', { cookie: updatedLogin })).status, 401);
  assert.equal((await signInResponse(nextEmail, password)).status, 401);
  const replacementCookie = await signIn(nextEmail, replacement);
  const finalPassword = 'different-local-password';
  const changedPassword = await call('/api/student/password', {
    method: 'POST', cookie: replacementCookie, body: { currentPassword: replacement, newPassword: finalPassword },
  });
  assert.equal(changedPassword.status, 200);
  assert.ok(changedPassword.headers.getSetCookie().some(cookie => /session_token=;.*Max-Age=0/i.test(cookie)));
  assert.equal(deviceCookie(changedPassword.headers), undefined, 'password change preserves the registered browser');
  assert.equal((await call('/api/student/attempts', { cookie: replacementCookie })).status, 401);
  assert.equal((await signInResponse(nextEmail, replacement)).status, 401);
  const finalCookie = await signIn(nextEmail, finalPassword);

  const key = crypto.randomUUID();
  const content = { title: 'Idempotency test', category: 'LEGAL', referenceTranscript: 'A swifter witness reached the bench.', status: 'PUBLISHED' };
  const upload = (body = content) => call('/api/admin/dictations', {
    method: 'POST', cookie: admin, headers: { 'Idempotency-Key': key }, body,
  });
  const concurrentCreate = await Promise.all([upload(), upload()]);
  assert.deepEqual(concurrentCreate.map(value => value.status), [201, 201]);
  const receipts = await Promise.all(concurrentCreate.map(value => value.json()));
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal((await upload({ ...content, title: 'Different content' })).status, 409);
  const purgeId = receipts[0].dictation.id;
  const practiceTicket = (await (await call(`/api/dictations?id=${purgeId}`, { cookie: otherStudent })).json()).practice;
  const purgeAttempt = { ...practiceTicket, passageId: purgeId, typed: content.referenceTranscript, elapsedMs: 60_000 };
  const saveForPurge = () => call('/api/attempts', { method: 'POST', cookie: otherStudent, body: purgeAttempt });
  const localDb = process.env.STENO_INTEGRATION_DATABASE_URL;
  if (localDb && process.env.STENO_DISPOSABLE_DB === 'YES' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(localDb).hostname)) {
    // Hold publication after eligibility. A session deletion needs an exclusive
    // row lock and must not overtake a save that already passed authorization.
    const blocker = new pg.Client({ connectionString: localDb });
    await blocker.connect();
    let saving;
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM "Dictation" WHERE id=$1 FOR UPDATE', [purgeId]);
      saving = saveForPurge();
      let waiting = false;
      for (let i = 0; i < 60 && !waiting; i++) {
        await blocker.query('SELECT pg_stat_clear_snapshot()');
        waiting = (await blocker.query('SELECT FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [blocker.processID])).rowCount > 0;
        if (!waiting) await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.ok(waiting, 'save reached publication lock');
      await assert.rejects(blocker.query(`
        SELECT s.id FROM "session" s JOIN "user" u ON u.id=s."userId"
        WHERE u.email=$1 FOR UPDATE OF s NOWAIT
      `, [process.env.SMOKE_EMAIL]), { code: '55P03' });
    } finally {
      await blocker.query('ROLLBACK');
      await blocker.end();
    }
    assert.equal((await saving).status, 200);
  } else {
    assert.equal((await saveForPurge()).status, 200);
  }
  const historyForPurge = async () => (await (await call(`/api/student/attempts?dictationId=${purgeId}`, { cookie: otherStudent })).json()).attempts;
  const [saved] = await historyForPurge();
  const revision = resultRevision({ ...saved, createdAt: new Date(saved.createdAt), submissionKey: practiceTicket.submissionKey });
  const deleteResult = (cookie, version = revision) => call(`/api/admin/results/${saved.id}`, {
    method: 'DELETE', cookie, headers: { 'If-Match': `"${version}"` },
  });
  assert.equal((await deleteResult(otherStudent)).status, 403);
  assert.equal((await deleteResult(admin, '0'.repeat(64))).status, 409);
  const heldTicket = (await (await call(`/api/dictations?id=${purgeId}`, { cookie: otherStudent })).json()).practice;
  const heldAttempt = { ...purgeAttempt, ...heldTicket };
  const [deleted, concurrent] = await Promise.all([deleteResult(admin), call('/api/attempts', {
    method: 'POST', cookie: otherStudent, body: heldAttempt,
  })]);
  if (deleted.status === 409) {
    assert.equal(concurrent.status, 200, 'a replacement can win, but stale confirmation must then fail');
    const [replacement] = await historyForPurge();
    assert.equal((await deleteResult(admin, resultRevision({ ...replacement, createdAt: new Date(replacement.createdAt), submissionKey: heldTicket.submissionKey }))).status, 204);
  } else {
    assert.equal(deleted.status, 204);
    assert.equal(concurrent.status, 409, 'a deletion which wins fences a concurrent old ticket');
  }
  assert.deepEqual(await historyForPurge(), []);
  assert.equal((await deleteResult(admin)).status, 204);
  assert.equal((await call('/api/attempts', { method: 'POST', cookie: otherStudent, body: purgeAttempt })).status, 409);
  assert.equal((await call('/api/attempts', { method: 'POST', cookie: otherStudent, body: heldAttempt })).status, 409);
  const afterCutoff = (await (await call(`/api/dictations?id=${purgeId}`, { cookie: otherStudent })).json()).practice;
  const newSave = await call('/api/attempts', { method: 'POST', cookie: otherStudent, body: { ...purgeAttempt, ...afterCutoff } });
  assert.equal(newSave.status, 200);
  assert.equal((await newSave.json()).reference, content.referenceTranscript);
  const purgeDictation = (expectedResults) => call(`/api/admin/dictations/${purgeId}`, {
    method: 'POST', cookie: admin, body: { confirmTitle: content.title, expectedResults },
  });
  assert.equal((await purgeDictation(0)).status, 409);
  assert.equal((await purgeDictation(1)).status, 200);
  assert.equal((await call('/api/attempts', { method: 'POST', cookie: otherStudent, body: purgeAttempt })).status, 409);
  assert.deepEqual(await (await upload()).json(), receipts[0]);
  assert.equal((await call(`/api/admin/dictations/${purgeId}`, { cookie: admin })).status, 404);

  const registryPath = studentPath + '/devices';
  const registry = async () => {
    const response = await call(registryPath, { cookie: admin });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.ok(data.devices.every(device => !Object.hasOwn(device, 'digest')));
    return data;
  };
  const manageDevices = (body) => call(registryPath, { method: 'POST', cookie: admin, body });
  assert.equal((await call(registryPath, { cookie: finalCookie })).status, 403);
  assert.equal((await call(registryPath, {
    method: 'POST', cookie: admin, headers: { Origin: 'https://invalid.example' }, body: { action: 'reset' },
  })).status, 403);
  const initialRegistry = await registry();
  assert.equal(initialRegistry.limit, 2);
  assert.equal(initialRegistry.devices.length, 1, 'repeated password sign-ins reused the same browser registration');
  assert.equal(initialRegistry.devices[0].active, true);

  assert.equal(initialRegistry.devices[0].browser, 'Chrome');
  assert.equal(initialRegistry.devices[0].operatingSystem, 'Windows');
  const database = process.env.STENO_INTEGRATION_DATABASE_URL;
  if (database && process.env.STENO_DISPOSABLE_DB === 'YES' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname)) {
    const fixture = new pg.Client({ connectionString: database });
    await fixture.connect();
    try {
      // Existing rows are preserved. A new bound session fails after the
      // registration insert and the session replacement trigger have run.
      await fixture.query('ALTER TABLE "session" ADD CONSTRAINT "fixture_fail_bound_session" CHECK ("deviceDigest" IS NULL) NOT VALID');
      try {
        const failed = await signInResponse(nextEmail, finalPassword, '', firefox);
        assert.ok(failed.status >= 500, 'the injected session insert failed');
        assert.equal(deviceCookie(failed.headers), undefined);
        assert.deepEqual(await registry(), initialRegistry, 'the transaction rolled back the new registration');
        assert.equal((await call('/api/student/attempts', { cookie: finalCookie })).status, 200, 'the previous session survived the failed replacement');
      } finally {
        await fixture.query('ALTER TABLE "session" DROP CONSTRAINT "fixture_fail_bound_session"');
      }
    } finally {
      await fixture.end();
    }
  }

  // Simultaneous new browsers compete for the one remaining slot.
  const newLogins = await Promise.all([
    signInResponse(nextEmail, finalPassword, '', firefox),
    signInResponse(nextEmail, finalPassword, '', firefox),
  ]);
  assert.deepEqual(newLogins.map(response => response.status).sort(), [200, 403]);
  const denied = newLogins.find(response => response.status === 403);
  assert.equal((await denied.json()).code, 'DEVICE_LIMIT_REACHED');
  assert.equal(deviceCookie(denied.headers), undefined);
  const accepted = newLogins.find(response => response.status === 200);
  const secondBrowser = cookieHeader(accepted.headers);
  assert.equal((await call('/api/student/attempts', { cookie: finalCookie })).status, 401);
  assert.equal((await call('/api/student/attempts', { cookie: secondBrowser })).status, 200);
  const refusedAgain = await signInResponse(nextEmail, finalPassword, '');
  assert.equal(refusedAgain.status, 403);
  assert.equal((await refusedAgain.json()).code, 'DEVICE_LIMIT_REACHED');
  assert.equal((await call('/api/student/attempts', { cookie: secondBrowser })).status, 200, 'rejecting an unregistered browser preserves the active session');
  const wrongBrowser = secondBrowser.split('; ').find(value => value.includes('session_token=')) + '; ' + browserCookie;
  assert.equal((await call('/api/student/attempts', { cookie: wrongBrowser })).status, 401);
  const registered = await registry();
  assert.equal(registered.devices.length, 2);
  assert.equal(registered.devices.filter(device => device.active).length, 1);
  assert.equal((await manageDevices({ action: 'limit', limit: 1, expectedLimit: 2 })).status, 409);
  const activeDevice = registered.devices.find(device => device.active);
  assert.equal(activeDevice.browser, 'Firefox');
  assert.equal(activeDevice.operatingSystem, 'Linux');
  assert.equal((await manageDevices({ action: 'remove', deviceId: activeDevice.id })).status, 200);
  assert.equal((await call('/api/student/attempts', { cookie: secondBrowser })).status, 401);
  const competing = await Promise.all([3, 4].map(limit =>
    manageDevices({ action: 'limit', limit, expectedLimit: 2 })));
  assert.deepEqual(competing.map(response => response.status).sort(), [200, 409]);
  const winner = competing[0].ok ? 3 : 4;
  assert.equal((await registry()).limit, winner);
  assert.equal((await manageDevices({ action: 'limit', limit: 1, expectedLimit: winner })).status, 200);
  assert.equal((await manageDevices({ action: 'limit', limit: 3, expectedLimit: 2 })).status, 409);
  const known = await signInResponse(nextEmail, finalPassword, browserCookie, firefox);
  assert.equal(known.status, 200);
  assert.equal(deviceCookie(known.headers), browserCookie, 'recognition renews the same browser cookie');
  assert.ok(known.headers.getSetCookie().some(value => value.startsWith(browserCookie) && value.includes('Max-Age=31536000')));
  assert.equal((await registry()).devices[0].browser, 'Firefox', 'user-agent changes only update labels');

  assert.equal((await manageDevices({ action: 'limit', limit: null, expectedLimit: 1 })).status, 200);
  assert.equal((await signInResponse(nextEmail, finalPassword, '')).status, 200);
  const third = await signInResponse(nextEmail, finalPassword, '');
  assert.equal(third.status, 200);
  assert.equal((await registry()).limit, null);
  assert.equal((await registry()).devices.length, 3);
  assert.equal((await manageDevices({ action: 'limit', limit: 2, expectedLimit: null })).status, 409);
  const thirdBrowser = cookieHeader(third.headers);
  assert.equal((await manageDevices({ action: 'reset' })).status, 200);
  assert.equal((await call('/api/student/attempts', { cookie: thirdBrowser })).status, 401);
  assert.deepEqual(await registry(), { limit: null, devices: [] });

  const audits = await call(`/api/admin/login-history?student=${student.user.id}&success=changes`, { cookie: admin });
  assert.equal(audits.status, 200);
  const changes = (await audits.json()).attempts;
  assert.ok(changes.every(event => event.actorId === adminIdentity.id));
  assert.ok(changes.some(event => event.reason === 'DEVICE_ADMIN_LIMIT' && event.details === '1 → Unlimited'));
  assert.ok(changes.some(event => event.reason === 'DEVICE_ADMIN_REMOVE' && event.deviceId === activeDevice.id));
  assert.ok(changes.some(event => event.reason === 'DEVICE_ADMIN_RESET' && event.details === 'Removed registrations: 3'));
  const loginPage = await call(`/admin/login-history?student=${student.user.id}`, { cookie: admin });
  const historyHtml = await loginPage.text();
  for (const label of ['Frequent sign-ins', 'Repeated blocked attempts', 'Switched browser', 'Replaced an active session']) {
    assert.ok(historyHtml.includes(label), 'login history shows ' + label);
  }

  const purgeStudent = (expectedResults) => call(studentPath, {
    method: 'POST', cookie: admin, body: { action: 'purge', confirmName: 'Newer Name', expectedResults },
  });
  assert.equal((await purgeStudent(0)).status, 409);
  assert.equal((await purgeStudent(1)).status, 200);
  assert.equal((await call('/api/student/attempts', { cookie: finalCookie })).status, 401);
  const loginAudit = await call(`/api/admin/login-history?student=${student.user.id}`, { cookie: admin });
  assert.deepEqual((await loginAudit.json()).attempts, [], "purge removes the student's linked audit events");
});

test('concurrent local sign-ins leave one usable session', { skip: !localSuite ? 'requires a loopback URL and seeded student credentials' : false }, async () => {
  const unregistered = await Promise.all([1, 2].map(() => fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ email, password }),
  })));
  assert.deepEqual(unregistered.map(response => response.status), [428, 428]);
  assert.ok(unregistered.every(response => !cookieHeader(response.headers).includes('session_token=')));
  const requestPair = () => Promise.all([1, 2].map(() => fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { ...jsonHeaders, ...(seedDeviceCookie && { Cookie: seedDeviceCookie }) },
    body: JSON.stringify({ email, password }),
  })));
  let attempts = await requestPair();
  const limited = attempts.find(response => response.status === 429);
  if (limited && await waitForSignInWindow(limited)) {
    attempts = await requestPair();
  }
  const cookies = attempts.filter((response) => response.ok).map((response) => cookieHeader(response.headers));
  assert.equal(cookies.length, 2);
  const sessions = await Promise.all(cookies.map(async (cookie) => {
    const response = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } });
    assert.equal(response.status, 200);
    return (await response.json())?.user;
  }));
  assert.equal(sessions.filter(Boolean).length, 1);
});

test('a queued device policy change rolls back after the administrator session is revoked', {
  skip: !localSuite || !adminEmail || !adminPassword || process.env.STENO_DISPOSABLE_DB !== 'YES' ||
    !process.env.STENO_INTEGRATION_DATABASE_URL ? 'requires loopback app, administrator and disposable database' : false,
}, async () => {
  const database = new URL(process.env.STENO_INTEGRATION_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname));
  const admin = await signInRequest(`${base}/api/auth/sign-in/email`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(admin.status, 200);
  const cookie = cookieHeader(admin.headers);
  const fixture = new pg.Client({ connectionString: database.href });
  await fixture.connect();
  try {
    const { rows: [student] } = await fixture.query(`
      SELECT p.id,p."userId",p."deviceLimit" FROM "StudentProfile" p JOIN "user" u ON u.id=p."userId"
      WHERE u.email=$1
    `, [email]);
    assert.ok(student);
    await fixture.query('BEGIN');
    await fixture.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [student.userId]);
    const mutation = fetch(`${base}/api/admin/students/${student.id}/devices`, {
      method: 'POST', headers: { ...jsonHeaders, cookie },
      body: JSON.stringify({ action: 'limit', limit: student.deviceLimit === 3 ? 4 : 3, expectedLimit: student.deviceLimit }),
    });
    try {
      let waiting = false;
      for (let attempt = 0; attempt < 60 && !waiting; attempt++) {
        await fixture.query('SELECT pg_stat_clear_snapshot()');
        const result = await fixture.query(`SELECT EXISTS (
          SELECT FROM pg_stat_activity WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))
        ) AS waiting`, [fixture.processID]);
        waiting = result.rows[0].waiting;
        if (!waiting) await delay(25);
      }
      assert.ok(waiting, 'request passed its initial authorization and waited on the target account');
      const logout = await fetch(`${base}/api/auth/sign-out`, { method: 'POST', headers: { ...jsonHeaders, cookie }, body: '{}' });
      assert.equal(logout.status, 200);
    } finally {
      await fixture.query('ROLLBACK');
    }
    assert.equal((await mutation).status, 401);
    const { rows: [after] } = await fixture.query('SELECT "deviceLimit" FROM "StudentProfile" WHERE id=$1', [student.id]);
    assert.equal(after.deviceLimit, student.deviceLimit, 'revoked request left device policy unchanged');
  } finally {
    await fixture.end();
  }
});
