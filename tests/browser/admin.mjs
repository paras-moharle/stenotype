import assert from 'node:assert/strict';
import { signInRequest } from '../sign-in-request.mjs';
import { URL_UNDER_TEST, skip, localStudent, test, assertAnchored, openBrowser } from './browser.mjs';

test('admin filters and action popovers support keyboard and narrow viewports', {
  skip: skip || (!localStudent || process.env.STENO_DISPOSABLE_DB !== 'YES'
    || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD ? 'requires seeded loopback service' : false),
}, async (t) => {
  const origin = new URL(URL_UNDER_TEST).origin;
  const headers = { Origin: origin, 'Content-Type': 'application/json' };
  const signedIn = await signInRequest(origin + '/api/auth/sign-in/email', {
    method: 'POST', headers,
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  });
  assert.equal(signedIn.status, 200);
  const cookie = signedIn.headers.getSetCookie().find(line => line.includes('better-auth.session_token=')).split(';')[0];
  const title = 'Administration toolbar fixture';
  const created = await fetch(origin + '/api/admin/dictations', {
    method: 'POST', headers: { ...headers, Cookie: cookie, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ title, referenceTranscript: 'A transcript for the administration toolbar browser check.', category: 'LEGAL', status: 'DRAFT' }),
  });
  assert.equal(created.status, 201);
  const { dictation } = await created.json();
  t.after(() => fetch(origin + '/api/admin/dictations/' + dictation.id, { method: 'DELETE', headers: { ...headers, Cookie: cookie } }));

  const { browser: cdp } = await openBrowser(t);
  await cdp.send('Network.enable');
  const listRequests = [];
  const loginRequests = [];
  cdp.ws.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    if (event.method === 'Network.requestWillBeSent' && new URL(event.params.request.url).pathname === '/api/admin/dictations') {
      listRequests.push(event.params.request.url);
    }
    if (event.method === 'Network.requestWillBeSent' && new URL(event.params.request.url).pathname === '/api/admin/login-history') {
      loginRequests.push(event.params.request.url);
    }
  });
  const [name, ...value] = cookie.split('=');
  await cdp.send('Network.setCookie', { name, value: value.join('='), url: origin });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 752, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: origin + '/admin/dictations' });
  const menuButton = 'document.querySelector(\'[aria-label="More actions for Administration toolbar fixture"]\')';
  await cdp.waitFor(`!!(${menuButton})`);
  assert.equal(await cdp.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  assert.equal(await cdp.evaluate(`(${menuButton}).getBoundingClientRect().right <= innerWidth`), true);

  const press = async (key) => {
    const windowsVirtualKeyCode = { Enter: 13, End: 35, Escape: 27 }[key];
    const event = { key, code: key, windowsVirtualKeyCode };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const openWithKeyboard = async (selector) => {
    const control = `document.querySelector(${JSON.stringify(selector)})`;
    await cdp.waitFor(`(${control})?.dataset.choiceReady === 'true'`);
    await cdp.focus(`(${control})`);
    await press('Enter');
    await cdp.waitFor("document.activeElement?.matches('[role=listbox] [role=option]')");
    await assertAnchored(cdp, control, '[role=listbox]');
  };
  await openWithKeyboard('[role=combobox][aria-label=Category]');
  assert.equal(listRequests.length, 0, 'first authorized page is rendered without a list API request');
  await press('End');
  await cdp.waitFor("document.activeElement?.textContent === 'General'");
  await press('Enter');
  await cdp.waitFor("document.querySelector('[role=combobox][aria-label=Category]').textContent.includes('General')");
  await cdp.waitFor(`!(${menuButton})`);
  await cdp.waitFor("performance.getEntriesByType('resource').some(entry => new URL(entry.name).searchParams.get('category') === 'GENERAL')");
  assert.ok(listRequests.some(url => new URL(url).searchParams.get('category') === 'GENERAL'));
  assert.equal(await cdp.evaluate("new URL(location.href).searchParams.get('category')"), 'GENERAL');
  const requestsBeforeRefresh = listRequests.length;
  await cdp.send('Page.reload');
  await cdp.waitFor("document.querySelector('[role=combobox][aria-label=Category]')?.dataset.choiceReady === 'true'");
  assert.equal(await cdp.evaluate("document.querySelector('[role=combobox][aria-label=Category]').textContent.trim()"), 'General');
  assert.equal(listRequests.length, requestsBeforeRefresh, 'refresh serves the selected view in the document');

  await cdp.click("document.querySelector('[role=combobox][aria-label=Category]')");
  await cdp.waitFor("!!document.querySelector('[role=listbox]')");
  await cdp.click("Array.from(document.querySelectorAll('[role=option]')).find(option => option.textContent === 'All categories')");
  await cdp.waitFor(`!!(${menuButton})`);

  await cdp.waitFor(`!(${menuButton}).disabled && !document.querySelector('[role=listbox]')`);
  await cdp.focus(menuButton);
  await cdp.click(menuButton);
  const popup = '.admin-row-actions:popover-open[data-positioned]';
  await cdp.waitFor(`!!document.querySelector('${popup}')`);
  await assertAnchored(cdp, menuButton, popup);
  assert.equal(await cdp.evaluate("document.querySelector('.admin-row-actions:popover-open').textContent.includes('Delete unused dictation')"), true);
  await press('Escape');
  await cdp.waitFor("!document.querySelector('.admin-row-actions:popover-open')");
  assert.equal(await cdp.evaluate(`document.activeElement === (${menuButton})`), true);

  await cdp.send('Page.navigate', { url: origin + '/admin/login-history' });
  await cdp.waitFor("location.pathname === '/admin/login-history' && !!document.querySelector('tbody tr')");
  await openWithKeyboard('[aria-label=Outcome]');
  assert.equal(loginRequests.length, 0, 'login history renders its first page without calling the list API');
  await press('End');
  await cdp.waitFor("document.activeElement?.textContent === 'Failed'");
  await press('Enter');
  await cdp.waitFor("performance.getEntriesByType('resource').some(entry => new URL(entry.name).searchParams.get('success') === 'false')");

  const studentName = 'Disposable action menu fixture';
  const student = await fetch(origin + '/api/admin/students', {
    method: 'POST', headers: { ...headers, Cookie: cookie },
    body: JSON.stringify({ email: crypto.randomUUID() + '@example.test', name: studentName, password: 'local-browser-fixture-password' }),
  });
  assert.equal(student.status, 201);
  const { student: { id } } = await student.json();
  const deleteUrl = '/api/admin/students/' + id;
  t.after(() => fetch(origin + deleteUrl, { method: 'DELETE', headers: { ...headers, Cookie: cookie } }));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 510, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: origin + '/admin/students' });
  await cdp.waitFor("document.querySelector('[aria-label=\"Access status\"]')?.dataset.choiceReady === 'true'");
  const studentMenu = `document.querySelector('[aria-label="More actions for ${studentName}"]')`;
  await cdp.waitFor(`!!(${studentMenu})`);
  const manage = `Array.from((${studentMenu}).parentElement.querySelectorAll('button')).find(button => button.textContent === 'Manage')`;
  await cdp.click(manage);
  const deviceButton = "Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent === 'Registered devices')";
  await cdp.click(deviceButton);
  await cdp.waitFor(`document.querySelector('[aria-label="Device settings"]')?.textContent.includes('No registered devices.')`);
  const limit = `document.querySelector('[aria-label="Device settings"] input[type=number]')`;
  await cdp.focus(limit);
  await cdp.evaluate(`${limit}.select(); true`);
  await cdp.send('Input.insertText', { text: '3' });
  await cdp.click("Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent === 'Save device limit')");
  await cdp.waitFor("document.querySelector('dialog[open]')?.textContent.includes('Device limit saved.')");
  assert.equal(await cdp.evaluate(`${limit}.value`), '3');
  const unlimited = `document.querySelector('[aria-label="Device settings"] input[type=checkbox]')`;
  await cdp.click(unlimited);
  await cdp.click("Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent === 'Save device limit')");
  await cdp.waitFor(`${unlimited}.checked && ${limit}.disabled && document.querySelector('dialog[open]')?.textContent.includes('Device limit saved.')`);
  await cdp.click("Array.from(document.querySelectorAll('dialog[open] button')).find(button => button.textContent === 'Cancel')");
  await cdp.waitFor("!document.querySelector('dialog[open]')");
  await cdp.evaluate(`(${studentMenu}).scrollIntoView({block:'end'})`);
  await cdp.focus(studentMenu);
  await cdp.click(studentMenu);
  await cdp.waitFor(`!!document.querySelector('${popup}')`);
  await assertAnchored(cdp, studentMenu, popup);
  assert.ok(await cdp.evaluate(`document.querySelector('${popup}').getBoundingClientRect().bottom < (${studentMenu}).getBoundingClientRect().top`), 'menu flips above a low trigger');

  const initialTop = await cdp.evaluate(`(${studentMenu}).getBoundingClientRect().top`);
  await cdp.evaluate('scrollBy(0, -40)');
  await cdp.waitFor(`(${studentMenu}).getBoundingClientRect().top > ${initialTop} + 10`);
  await cdp.waitFor(`Math.abs(document.querySelector('${popup}')?.getBoundingClientRect().bottom - (${studentMenu})?.getBoundingClientRect().top) <= 14`);
  await assertAnchored(cdp, studentMenu, popup);

  const nextEvent = (method) => new Promise(resolve => {
    const listener = ({ data }) => {
      const event = JSON.parse(data);
      if (event.method !== method) return;
      cdp.ws.removeEventListener('message', listener);
      resolve(event.params);
    };
    cdp.ws.addEventListener('message', listener);
  });
  await cdp.send('Fetch.enable', { patterns: [
    { urlPattern: '*' + deleteUrl, requestStage: 'Response' },
    { urlPattern: String.raw`*/api/admin/students\?*`, requestStage: 'Request' },
  ] });
  const paused = nextEvent('Fetch.requestPaused');
  const confirmation = nextEvent('Page.javascriptDialogOpening');
  const click = cdp.click("Array.from(document.querySelectorAll('.admin-row-actions:popover-open button')).find(button => button.textContent === 'Delete unused account')");
  await confirmation;
  await cdp.send('Page.handleJavaScriptDialog', { accept: true });
  await click;
  const { requestId, responseStatusCode, request } = await paused;
  assert.equal(request.method, 'DELETE');
  assert.equal(responseStatusCode, 200);
  await cdp.waitFor("Array.from(document.querySelectorAll('[role=status]')).some(node => node.textContent === 'Deleting account…')");
  assert.equal(await cdp.evaluate("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Add Student').disabled"), false);
  assert.equal(await cdp.evaluate(`(${studentMenu}).disabled`), true);
  assert.ok(await cdp.evaluate("Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === 'Manage' && !button.disabled)"), 'another account remains manageable');
  assert.ok(await cdp.evaluate(`!!(${studentMenu})`), 'student remains until deletion is confirmed in the browser');
  const refreshing = nextEvent('Fetch.requestPaused');
  await cdp.send('Fetch.continueResponse', { requestId });
  const refresh = await refreshing;
  assert.match(refresh.request.url, /\/api\/admin\/students\?/);
  await cdp.waitFor(`!(${studentMenu}) && document.body.textContent.includes(${JSON.stringify(studentName + ' deleted.')})`);

  const secondName = 'Independent second account';
  const secondEmail = crypto.randomUUID() + '@example.test';
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Add Student')");
  for (const [id, value] of [['student-name', secondName], ['student-email', secondEmail], ['student-password', 'local-browser-fixture-password']]) {
    await cdp.focus(`document.getElementById(${JSON.stringify(id)})`);
    await cdp.send('Input.insertText', { text: value });
  }
  try {
    await cdp.click("document.querySelector('dialog[open] button[type=submit]')");
    await cdp.waitFor(`!document.querySelector('dialog[open]') && document.body.textContent.includes(${JSON.stringify(secondName + ' created.')})`);
  } finally {
    await cdp.send('Fetch.disable');
    const list = await fetch(origin + '/api/admin/students?q=' + encodeURIComponent(secondEmail), { headers: { ...headers, Cookie: cookie } });
    if (list.ok) {
      const { students } = await list.json();
      for (const student of students) await fetch(origin + '/api/admin/students/' + student.id, { method: 'DELETE', headers: { ...headers, Cookie: cookie } });
    }
  }

});
