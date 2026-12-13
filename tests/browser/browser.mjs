import { signInRequest } from '../sign-in-request.mjs';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';

const URL_UNDER_TEST = process.env.STENO_E2E_URL;

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;

  for (const name of [
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable',
  ]) {
    try {
      return execFileSync('which', [name], { encoding: 'utf8' }).trim();
    } catch {
      // Try the next binary name.
    }
  }

  return null;
}

const CHROME = URL_UNDER_TEST && findChrome();
const skip = !URL_UNDER_TEST
  ? 'set STENO_E2E_URL to a running server'
  : !CHROME
    ? 'no Chromium binary found (set CHROME_BIN)'
    : false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launchChrome() {
  const profile = await mkdtemp(join(tmpdir(), 'stenotype-test-chromium-'));
  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--hide-scrollbars',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  proc.once('exit', () => void rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined));

  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      // Discover only the browser launched with this private profile.
      const [activePort] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
      if (!/^\d+$/.test(activePort)) throw new Error('Waiting for Chromium');
      const response = await fetch(`http://127.0.0.1:${activePort}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((target) => target.type === 'page');
        if (page) return { proc, page };
      }
    } catch {
      // Not listening yet.
    }
    await sleep(100);
  }

  proc.kill('SIGKILL');
  throw new Error('Chromium did not expose a debugging port');
}

const sessions = new WeakMap();

function test(name, options, run) {
  return nodeTest(name, options, async (context) => {
    try {
      await run(context);
    } catch (error) {
      // Await evidence while the browser is still alive. The test's
      // teardown runs only after this callback rejects.
      await sessions.get(context)?.captureFailure(error.stack ?? String(error));
      throw error;
    }
  });
}

function connect(wsUrl, testContext) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let nextId = 0;
  const consoleErrors = [];

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(message.params.args.map(arg => arg.description ?? arg.value ?? arg.type).join(' '));
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      consoleErrors.push(message.params.entry.text);
    }
    if (consoleErrors.length > 20) consoleErrors.shift();
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    }
  });

  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  }).then(async () => {
    await Promise.all([send('Runtime.enable'), send('Log.enable')]);
    if (process.env.STENO_SLOW_BROWSER === '1') {
      await send('Emulation.setCPUThrottlingRate', { rate: 3 });
      await send('Network.enable');
      await send('Network.emulateNetworkConditions', {
        offline: false, latency: 80, downloadThroughput: 1_000_000, uploadThroughput: 500_000,
      });
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(JSON.stringify(result.exceptionDetails));
    }
    return result.result.value;
  };

  const captureFailure = async (reason) => {
    try {
      const directory = process.env.STENO_BROWSER_ARTIFACT_DIR ?? join(tmpdir(), 'stenotype-browser-failures');
      await mkdir(directory, { recursive: true });
      const stem = join(directory, randomUUID());
      const state = await evaluate(`(() => {
        const describe = node => node && ({
          tag: node.tagName, role: node.getAttribute('role'), label: node.getAttribute('aria-label'),
          expanded: node.getAttribute('aria-expanded'), disabled: node.disabled ?? false,
          display: getComputedStyle(node).display, height: getComputedStyle(node).height,
          fontSize: getComputedStyle(node).fontSize, lineHeight: getComputedStyle(node).lineHeight,
          hiddenAncestor: Boolean(node.closest('[hidden]')), rect: node.getBoundingClientRect().toJSON(),
        });
        return {
          url: location.pathname, readyState: document.readyState, fonts: document.fonts.status,
          visibility: document.visibilityState, dimensions: [innerWidth, innerHeight],
          typingReady: Boolean(document.querySelector('[data-typing-ready]')),
          active: describe(document.activeElement), viewport: describe(document.querySelector('.typing-line-window')),
          surface: describe(document.querySelector('.typing-surface')),
          picker: describe(document.querySelector('[aria-label="Passage length"]')),
          menu: describe(document.querySelector('[role=listbox], .admin-row-actions:popover-open')),
          dialog: describe(document.querySelector('dialog[open]')),
        };
      })()`);
      const report = { reason, state, consoleErrors: consoleErrors.map(error => String(error).slice(0, 1200)) };
      await writeFile(stem + '.json', JSON.stringify(report, null, 2));
      testContext?.diagnostic(`Browser diagnostics: ${JSON.stringify(report)}`);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(stem + '.png', Buffer.from(data, 'base64'));
      testContext?.diagnostic(`Browser artifacts: ${stem}.{json,png}`);
    } catch (error) {
      testContext?.diagnostic(`Unable to collect browser diagnostics: ${error.message}`);
    }
  };

  const waitFor = async (expression, timeout = 10_000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  };

  const act = async (expression, action) => {
    // React attaches host props when a server-rendered control mounts.
    // This test-only probe also covers routes without a typing-ready marker.
    const actionable = `(() => {
      const node = (${expression});
      return node instanceof HTMLElement && node.isConnected &&
        Object.keys(node).some(key => key.startsWith('__reactProps$')) &&
        !node.matches(':disabled,[aria-disabled=true]') && !node.closest('[inert]') &&
        node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
    })()`;
    await waitFor(actionable);
    await evaluate(`(${expression}).${action}()`);
  };
  const api = {
    ws, send, evaluate, waitFor, ready, captureFailure,
    click: expression => act(expression, 'click'),
    focus: expression => act(expression, 'focus'),
  };
  sessions.set(testContext, api);
  return api;
}

const typingReady = "Boolean(document.querySelector('[data-typing-ready]'))";

async function waitForTyping(cdp, path) {
  await cdp.waitFor(`location.pathname + location.search === ${JSON.stringify(path)} && ${typingReady}`);
}

async function assertAnchored(cdp, trigger, popup) {
  const geometry = await cdp.evaluate(`(() => {
    const anchor = (${trigger}).getBoundingClientRect().toJSON();
    const menu = document.querySelector(${JSON.stringify(popup)}).getBoundingClientRect().toJSON();
    return { anchor, menu, width: innerWidth, height: innerHeight };
  })()`);
  const { anchor, menu, width, height } = geometry;
  const overlaps = menu.left < anchor.right && menu.right > anchor.left;
  const beside = Math.min(Math.abs(menu.top - anchor.bottom), Math.abs(anchor.top - menu.bottom)) <= 14;
  const fits = menu.left >= 0 && menu.top >= 0 && menu.right <= width + 1 && menu.bottom <= height + 1;
  assert.ok(overlaps && beside && fits, `Popup is not anchored inside the viewport: ${JSON.stringify(geometry)}`);
}

const localStudent = URL_UNDER_TEST && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(URL_UNDER_TEST).hostname)
  && process.env.SMOKE_EMAIL && process.env.SMOKE_PASSWORD;

let studentDeviceCookie;
async function setStudentCookies(browser, auth, origin) {
  const cookies = auth.headers.getSetCookie();
  assert.ok(cookies.some(line => line.includes('better-auth.session_token=')), 'student session cookie was issued');
  const device = cookies.find(line => /^(?:__Host-)?stenotype\.device=/.test(line));
  assert.ok(device, 'student device cookie was issued');
  studentDeviceCookie = device.split(';')[0];
  for (const cookie of cookies) {
    const pair = cookie.split(';')[0];
    const [name, ...value] = pair.split('=');
    await browser.send('Network.setCookie', { name, value: value.join('='), url: origin, httpOnly: /; *HttpOnly/i.test(cookie) });
  }
}

async function openBrowser(t) {
  const { proc, page } = await launchChrome();
  const browser = connect(page.webSocketDebuggerUrl, t);
  t.after(() => { browser.ws.close(); proc.kill('SIGKILL'); });
  await browser.ready;
  await browser.send('Page.enable');
  return { browser, page };
}

async function signInStudent(browser, origin) {
  const auth = await signInRequest(origin + '/api/auth/sign-in/email', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...(studentDeviceCookie && { Cookie: studentDeviceCookie }) },
    body: JSON.stringify({ email: process.env.SMOKE_EMAIL, password: process.env.SMOKE_PASSWORD }),
  });
  assert.equal(auth.status, 200);
  await browser.send('Network.enable');
  await setStudentCookies(browser, auth, origin);
}

export { URL_UNDER_TEST, skip, sleep, localStudent, test, connect, waitForTyping, assertAnchored, openBrowser, signInStudent };
