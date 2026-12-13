import assert from 'node:assert/strict';
import { signInRequest } from '../sign-in-request.mjs';
import { URL_UNDER_TEST, skip, sleep, localStudent, test, connect, waitForTyping, openBrowser } from './browser.mjs';

test('authenticated catalog actions load the exact dictation, leaving the active workspace blind', {
  skip: skip || (!localStudent || process.env.STENO_DISPOSABLE_DB !== 'YES'
    || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD ? 'requires seeded loopback service and disposable test data' : false),
}, async (t) => {
  const origin = new URL(URL_UNDER_TEST).origin;
  const headers = { Origin: origin, 'Content-Type': 'application/json' };
  const signIn = async (email, password) => {
    const response = await signInRequest(`${origin}/api/auth/sign-in/email`, {
      method: 'POST', headers, body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.getSetCookie().find(line => line.includes('better-auth.session_token='));
    assert.ok(cookie, 'session cookie was issued');
    return cookie.split(';')[0];
  };
  const admin = await signIn(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  const title = `Chromium practice ${crypto.randomUUID()}`;
  const transcript = 'Read this private practice sentence only in the study view.';
  const created = await fetch(`${origin}/api/admin/dictations`, {
    method: 'POST',
    headers: { ...headers, Cookie: admin, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ title, referenceTranscript: transcript, category: 'GENERAL', status: 'PUBLISHED', youtubeId: 'dQw4w9WgXcQ' }),
  });
  assert.equal(created.status, 201);
  const { dictation } = await created.json();
  let saved = false;
  t.after(async () => {
    await fetch(`${origin}/api/admin/dictations/${dictation.id}`, {
      method: 'POST', headers: { ...headers, Cookie: admin },
      body: JSON.stringify({ confirmTitle: title, expectedResults: saved ? 1 : 0 }),
    });
  });

  const { browser: cdp, page } = await openBrowser(t);
  await cdp.send('Network.enable');
  await cdp.send('Page.navigate', { url: origin + '/login' });
  await cdp.waitFor("location.pathname === '/login'");
  const authDebugger = new URL(page.webSocketDebuggerUrl.replace(/^ws:/, 'http:')).origin;
  await cdp.send('Runtime.evaluate', { expression: "window.open('/', '_blank')", userGesture: true });
  let guestTab;
  for (let attempt = 0; attempt < 40 && !guestTab; attempt++) {
    const tabs = await fetch(authDebugger + '/json/list').then(response => response.json());
    guestTab = tabs.find(tab => tab.type === 'page' && tab.id !== page.id && tab.url === origin + '/');
    if (!guestTab) await sleep(50);
  }
  assert.ok(guestTab, 'sign-in page opened a same-profile guest tab');
  const guest = connect(guestTab.webSocketDebuggerUrl, {});
  t.after(() => guest.ws.close());
  await guest.ready;
  await guest.send('Page.enable');
  await waitForTyping(guest, '/');
  const guestDraft = 'An unfinished guest draft.';
  await guest.focus("document.querySelector('[data-typing-input]')");
  await guest.send('Input.insertText', { text: guestDraft });
  await guest.waitFor(`document.querySelector('[data-typing-input]').value === ${JSON.stringify(guestDraft)}`);
  await cdp.focus("document.querySelector('#email')");
  await cdp.send('Input.insertText', { text: process.env.SMOKE_EMAIL });
  await cdp.focus("document.querySelector('#password')");
  await cdp.send('Input.insertText', { text: process.env.SMOKE_PASSWORD });
  await cdp.click("document.querySelector('form button[type=submit]')");
  await cdp.waitFor("location.pathname === '/student/dashboard' && !!document.querySelector('h1')");
  await guest.waitFor("document.body.textContent.includes('You signed in in another tab')");
  await guest.evaluate('window.confirm = () => false');
  await guest.click("Array.from(document.querySelectorAll('a')).find(link => link.textContent.trim() === 'Open workspace')");
  assert.equal(await guest.evaluate('location.pathname'), '/');
  assert.equal(await guest.evaluate("document.querySelector('[data-typing-input]').value"), guestDraft);
  await guest.evaluate('window.confirm = () => true');
  await guest.click("Array.from(document.querySelectorAll('a')).find(link => link.textContent.trim() === 'Open workspace')");
  await guest.waitFor("location.pathname === '/student/dashboard'");
  await cdp.send('Page.bringToFront');
  const catalog = `${origin}/student/dictations?q=${encodeURIComponent(title)}`;
  await cdp.send('Page.navigate', { url: catalog });
  const row = `Array.from(document.querySelectorAll('li')).find(item => item.querySelector('h2')?.textContent === ${JSON.stringify(title)})`;
  await cdp.waitFor(`document.readyState === 'complete' && !!(${row})`);
  const results = `(${row}).querySelector('a[href^="/student/results/dictation/"]')`;
  const practice = `(${row}).querySelector('a[href^="/student/typing?"]')`;
  const youtube = `(${row}).querySelector('a[target="_blank"]')`;
  assert.equal(await cdp.evaluate(`new URL((${results}).href).pathname`), '/student/results/dictation/' + dictation.id);
  assert.equal(await cdp.evaluate(`(${youtube}).href`), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const study = `Array.from((${row}).querySelectorAll('button')).find(button => button.textContent.trim() === 'View dictation')`;
  await cdp.click(`(${study})`);
  await cdp.waitFor(`document.querySelector('dialog[open]')?.textContent.includes(${JSON.stringify(transcript)})`);
  await cdp.click("Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent.trim() === 'Close')");
  await cdp.waitFor("!document.querySelector('dialog[open]')");
  // A pending sidebar destination must win over a search whose debounce
  // would otherwise fire while the old catalog is still mounted.
  await cdp.evaluate(`window.filterRequests = [];
    window.previousFetch = window.fetch;
    window.fetch = (request, options) => {
      const url = new URL(request instanceof Request ? request.url : request, location.href);
      if (url.pathname === '/student/dictations' && url.searchParams.get('q') === 'Obsolete search') window.filterRequests.push(url.pathname);
      if (url.pathname === '/student/profile') return new Promise(resolve => setTimeout(() => resolve(window.previousFetch(request, options)), 700));
      return window.previousFetch(request, options);
    }; true`);
  await cdp.focus("document.querySelector('input[type=search]')");
  await cdp.evaluate("document.querySelector('input[type=search]').select()");
  await cdp.send('Input.insertText', { text: 'Obsolete search' });
  await cdp.click(`document.querySelector('nav a[href="/student/profile"]')`);
  await cdp.waitFor("location.pathname === '/student/profile' && document.querySelector('main h1')?.textContent === 'My profile'");
  assert.deepEqual(await cdp.evaluate('window.filterRequests'), []);
  await cdp.evaluate('window.fetch = window.previousFetch');
  await cdp.send('Page.navigate', { url: catalog });
  await cdp.waitFor(`!!(${row})`);
  await cdp.click(`(${practice})`);
  await cdp.waitFor(`location.pathname === '/student/typing' && document.querySelector('[aria-label="Selected dictation"] h2')?.textContent === ${JSON.stringify(title)}`);
  assert.equal(await cdp.evaluate("new URL(location.href).searchParams.get('dictationId')"), dictation.id);
  assert.equal(await cdp.evaluate(`document.body.textContent.includes(${JSON.stringify(transcript)})`), false);
  assert.equal(await cdp.evaluate("!!document.querySelector('[data-typing-input]')"), true);
  const practiceUrl = await cdp.evaluate('location.href');
  const comparison = "document.querySelector('[aria-label=\"Passage coloured by result\"]')";
  const finish = "Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Finish and evaluate')";
  const saveResult = async (text) => {
    await cdp.focus("document.querySelector('[data-typing-input]')");
    await cdp.send('Input.insertText', { text });
    await cdp.waitFor("Number(document.querySelector('[data-typing-clock]')?.textContent.split(':').at(-1)) >= 3");
    await cdp.click(finish);
    await cdp.waitFor(`!!(${comparison})`);
    saved = true;
    const history = await cdp.evaluate(`fetch('/api/student/attempts?dictationId=${dictation.id}').then(response => response.json())`);
    assert.equal(history.attempts.length, 1);
    return history.attempts[0];
  };
  await cdp.focus("document.querySelector('[data-typing-input]')");
  await cdp.send('Input.insertText', { text: transcript.slice(0, 3) });
  const attemptRequests = "performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/api/attempts').length";
  const priorRequests = await cdp.evaluate(attemptRequests);
  await cdp.click(finish);
  await cdp.waitFor("document.body.textContent.includes('Type for at least 3 seconds and 10 characters')");
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), transcript.slice(0, 3));
  assert.equal(await cdp.evaluate(attemptRequests), priorRequests, 'early Finish should stay local');
  await cdp.evaluate("document.querySelector('[data-typing-input]').select()");
  const first = await saveResult(transcript);
  assert.equal(first.accuracy, 100);
  const practiceReady = async () => {
    await cdp.send('Page.navigate', { url: practiceUrl });
    await cdp.waitFor("location.pathname === '/student/typing' && !!document.querySelector('[data-typing-input]')");
  };
  await cdp.click("document.querySelector('button[aria-label=Free]')");
  await cdp.waitFor("document.querySelector('button[aria-label=Free]')?.getAttribute('aria-pressed') === 'true'");
  await cdp.click("document.querySelector('button[aria-label=Dictation]')");
  await cdp.waitFor(`document.querySelector('[aria-label="Selected dictation"] h2')?.textContent === ${JSON.stringify(title)} && !!document.querySelector('[data-typing-input]')`);
  const replacementText = transcript.replace('this private', 'this  public');
  const replacement = await saveResult(replacementText);
  assert.equal(await cdp.evaluate(`(${comparison}).textContent`), replacementText);
  assert.equal(await cdp.evaluate(`(${comparison}).parentElement.querySelector('details:last-child p').textContent`), transcript);
  assert.equal(replacement.id, first.id);
  assert.ok(replacement.accuracy < first.accuracy);
  await cdp.send('Page.navigate', { url: catalog });
  await cdp.waitFor(`!!(${row})`);
  await cdp.click(results);
  await cdp.waitFor(`location.pathname === '/student/results/dictation/${dictation.id}' && !!(${comparison})`);
  await cdp.waitFor("performance.getEntriesByName('stenotype:result-ready').length === 1");
  assert.equal(await cdp.evaluate(`performance.getEntriesByName('stenotype:result-ready')[0].detail.trace
    === document.querySelector('[data-result-request]').dataset.resultRequest`), true);
  assert.equal(await cdp.evaluate("document.querySelector('nav a[href=\"/student/results\"]').getAttribute('aria-current')"), 'page');
  assert.equal(await cdp.evaluate(`(${comparison}).textContent`), replacementText);

  await cdp.send('Page.navigate', { url: origin + '/student/typing?mode=dictation' });
  await cdp.waitFor("document.querySelector('[aria-label=\"Selected dictation\"] h2')?.textContent === 'Choose a dictation'");
  await cdp.evaluate("window.pickerStarted = performance.now()");
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Select dictation')");
  await cdp.waitFor("document.activeElement?.getAttribute('role') === 'combobox'");
  await cdp.send('Input.insertText', { text: title });
  const pickerOption = `Array.from(document.querySelectorAll('[role=option]')).find(item => item.textContent.includes(${JSON.stringify(title)}))`;
  await cdp.waitFor(`!!(${pickerOption})`);
  assert.equal(await cdp.evaluate(`document.body.textContent.includes(${JSON.stringify(transcript)})`), false);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp.waitFor(`document.querySelector('[aria-label="Selected dictation"] h2')?.textContent === ${JSON.stringify(title)}`);
  assert.equal(await cdp.evaluate("new URL(location.href).searchParams.get('dictationId')"), dictation.id);
  assert.equal(await cdp.evaluate("performance.getEntriesByType('navigation').length"), 1);
  t.diagnostic(`Dictation selector click-to-typing-ready ${Math.round(await cdp.evaluate("performance.now() - window.pickerStarted"))} ms`);
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Change dictation')");
  await cdp.waitFor(`(${pickerOption})?.getAttribute('aria-selected') === 'true'`);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.waitFor("!document.querySelector('dialog[open]')");

  await practiceReady();
  const typed = 'Keep this unsaved transcription.';
  await cdp.focus("document.querySelector('[data-typing-input]')");
  await cdp.send('Input.insertText', { text: typed });
  const revoked = await fetch(`${origin}/api/admin/dictations/${dictation.id}`, {
    method: 'PUT', headers: { ...headers, Cookie: admin }, body: JSON.stringify({ status: 'DRAFT' }),
  });
  assert.equal(revoked.status, 200);
  // Exercise the server-side revision guard with a valid timing sample.
  await cdp.waitFor("Number(document.querySelector('[data-typing-clock]')?.textContent.split(':').at(-1)) >= 3");
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Finish and evaluate')");
  await cdp.waitFor("document.body.textContent.includes('This dictation revision is unavailable')");
  await cdp.click("Array.from(document.querySelectorAll('summary')).find(item => item.textContent === 'Copy your transcription')");
  assert.equal(await cdp.evaluate("document.querySelector('textarea[aria-label=\"Your unsaved transcription\"]').value"), typed);
  assert.equal(await cdp.evaluate("document.body.textContent.includes('Retry evaluation')"), false);
  assert.equal(await cdp.evaluate(`document.body.textContent.includes(${JSON.stringify(transcript)})`), false);

  const profileLink = "document.querySelector('nav a[href=\"/student/profile\"]')";
  await cdp.evaluate('window.confirm = () => false');
  await cdp.click(profileLink);
  assert.equal(await cdp.evaluate('location.pathname'), '/student/typing');
  assert.equal(await cdp.evaluate("document.querySelector('textarea[aria-label=\"Your unsaved transcription\"]').value"), typed);
  await cdp.evaluate('window.confirm = () => true');
  await cdp.click(profileLink);
  await cdp.waitFor("location.pathname === '/student/profile' && document.querySelector('main h1')?.textContent === 'My profile'");

  await cdp.click("document.querySelector('nav a[href=\"/student/typing\"]')");
  await cdp.waitFor("location.pathname === '/student/typing' && !!document.querySelector('[data-typing-input]')");
  await cdp.focus("document.querySelector('[data-typing-input]')");
  await cdp.send('Input.insertText', { text: typed });
  await cdp.waitFor(`document.querySelector('[data-typing-input]').value === ${JSON.stringify(typed)}`);
  // The HTTP suite exercises actual revocation; make the session endpoint
  // report expiry here so browser recovery uses the same draft and login.
  await cdp.evaluate(`window.confirm = () => { window.unexpectedPrompt = true; return false; };
    window.originalFetch = window.fetch;
    window.realNow = Date.now.bind(Date);
    window.fetch = (request, options) => request === '/api/auth/get-session'
      ? Promise.resolve(Response.json(null)) : window.originalFetch(request, options);
    Date.now = () => window.realNow() + 5 * 3600000;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' })); true`);
  await cdp.waitFor("document.querySelector('[role=alert]')?.textContent.includes('Your session ended')");
  assert.equal(await cdp.evaluate('Boolean(window.unexpectedPrompt)'), false);
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), typed);
  assert.equal(await cdp.evaluate(`document.querySelector('textarea[aria-label="Your unsaved transcription"]').value`), typed);
  await cdp.evaluate('window.fetch = window.originalFetch; Date.now = window.realNow');
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Check session')");
  await cdp.waitFor("document.body.textContent.includes('Your session is active again.')");
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), typed);

  const signOut = "document.querySelector('button[aria-label=\"Sign out\"]')";
  const clickLogoutAction = label => cdp.click(`Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === ${JSON.stringify(label)})`);
  await cdp.evaluate('window.confirm = () => false');
  await cdp.click(signOut);
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), typed);
  await cdp.evaluate(`window.confirm = () => true;
    window.realLogoutFetch = window.fetch;
    window.logoutPosts = 0;
    window.fetch = (request, options) => {
      if (request !== '/api/auth/sign-out') return window.realLogoutFetch(request, options);
      window.logoutPosts++;
      return Promise.reject(new TypeError('Request never sent'));
    };
    void navigator.locks.request('stenotype:session-cookie', () =>
      new Promise(resolve => { window.releaseIncidentLock = resolve; }));
    true`);
  await cdp.waitFor('typeof window.releaseIncidentLock === "function"');
  await cdp.click(signOut);
  await cdp.waitFor("document.body.textContent.includes('Stop waiting')");
  assert.equal(await cdp.evaluate('window.logoutPosts'), 0, 'logout is still waiting for the cookie lock');
  await clickLogoutAction('Stop waiting');
  await cdp.waitFor("document.body.textContent.includes('Check sign-out status')");
  // Hold the lock for a second attempt to exercise the automatic cutoff too.
  await clickLogoutAction('Retry sign-out');
  await cdp.waitFor("document.body.textContent.includes('This request was not sent.')");
  assert.equal(await cdp.evaluate('window.logoutPosts'), 0, 'the queue deadline prevents a late POST');
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), typed);
  await cdp.evaluate('window.releaseIncidentLock()');
  assert.equal(await cdp.evaluate('window.logoutPosts'), 0, 'stopping a queued operation cancels its pending POST');
  await clickLogoutAction('Retry sign-out');
  await cdp.waitFor('window.logoutPosts === 1');
  await cdp.waitFor("document.body.textContent.includes('Check sign-out status')");
  await clickLogoutAction('Check sign-out status');
  await cdp.waitFor("document.body.textContent.includes('This session is still active')");
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), typed);

  // Revoke on the real server with a test browser's cookie, but drop the
  // response entirely so the browser still holds the old cookie.
  const { cookies: logoutCookies } = await cdp.send('Network.getCookies', { urls: [origin] });
  const cookie = logoutCookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
  const intent = await cdp.evaluate(`window.fetch = (request, options) => {
    if (request !== '/api/auth/sign-out') return window.realLogoutFetch(request, options);
    window.sessionIntentForTest = options.headers['x-stenotype-session'];
    window.logoutPosts++;
    return Promise.reject(new TypeError('Response lost'));
  }; true`).then(async () => {
    await clickLogoutAction('Retry sign-out');
    await cdp.waitFor("document.body.textContent.includes('Check sign-out status') && window.logoutPosts === 2");
    return cdp.evaluate('window.sessionIntentForTest');
  });
  const lostResponse = await fetch(origin + '/api/auth/sign-out', {
    method: 'POST', headers: { Origin: origin, Cookie: cookie, 'x-stenotype-session': intent },
  });
  assert.deepEqual(await lostResponse.json(), { success: true, revoked: true });
  await clickLogoutAction('Check sign-out status');
  await cdp.waitFor("document.body.textContent.includes('You are signed out. Your unfinished practice')");
  assert.equal(await cdp.evaluate("document.querySelector('textarea[aria-label=\"Your unsaved transcription\"]').value"), typed);
  await clickLogoutAction('Continue to sign in');
  await cdp.waitFor("location.pathname === '/login' && !!document.querySelector('#email')");

  // Use a separate tab to exercise administrator deletion.
  const debuggerOrigin = new URL(page.webSocketDebuggerUrl.replace(/^ws:/, 'http:')).origin;
  const adminTab = await fetch(debuggerOrigin + '/json/new?about:blank', { method: 'PUT' }).then(response => response.json());
  const adminCdp = connect(adminTab.webSocketDebuggerUrl, t);
  t.after(() => adminCdp.ws.close());
  await adminCdp.ready;
  await adminCdp.send('Page.enable');
  await adminCdp.send('Network.enable');
  const token = admin.slice(admin.indexOf('=') + 1);
  await adminCdp.send('Network.setCookie', { name: 'better-auth.session_token', value: token, url: origin, httpOnly: true });
  await adminCdp.send('Page.navigate', { url: `${origin}/admin/results?q=${encodeURIComponent(title)}` });
  const deleteButton = "Array.from(document.querySelectorAll('main button')).find(button => button.textContent.trim() === 'Delete result')";
  await adminCdp.click(deleteButton);
  await adminCdp.waitFor(`document.querySelector('dialog[open]')?.textContent.includes(${JSON.stringify(title)})`);
  await adminCdp.evaluate(`window.originalDeleteFetch = window.fetch;
    window.fetch = (request, options) => options?.method === 'DELETE'
      ? Promise.resolve(Response.json({ error: 'Indeterminate deletion' }, { status: 503 }))
      : window.originalDeleteFetch(request, options); true`);
  const confirmDelete = "Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent.trim() === 'Delete result')";
  await adminCdp.click(confirmDelete);
  await adminCdp.click("Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent.trim() === 'Check results list')");
  await adminCdp.waitFor("document.querySelector('dialog[open]').textContent.includes('The result still exists')");
  await adminCdp.evaluate('window.fetch = window.originalDeleteFetch');
  await adminCdp.click(confirmDelete);
  await adminCdp.waitFor("document.body.textContent.includes('No results match this view.')");

  const resultFilter = "document.querySelector('input[aria-label=\"Search student or dictation\"]')";
  await adminCdp.focus(resultFilter);
  await adminCdp.evaluate(`(${resultFilter}).select()`);
  await adminCdp.send('Input.insertText', { text: 'New filter' });
  await adminCdp.click("Array.from(document.querySelectorAll('form button')).find(button => button.textContent.trim() === 'Apply filters')");
  await adminCdp.waitFor("new URLSearchParams(location.search).get('q') === 'New filter'");
  await adminCdp.evaluate('history.back()');
  await adminCdp.waitFor(`new URLSearchParams(location.search).get('q') === ${JSON.stringify(title)} && (${resultFilter})?.value === ${JSON.stringify(title)}`);
  saved = false;
});
