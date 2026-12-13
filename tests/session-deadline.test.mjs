import assert from 'node:assert/strict';
import test from 'node:test';
import { opportunisticRenewal, requestSignIn } from '../lib/browser-session-lock.ts';

test('one deadline covers lock, browser setup, password POST and response body', async t => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks');
  t.after(() => {
    if (original) Object.defineProperty(navigator, 'locks', original);
    else delete navigator.locks;
  });
  const deadline = new AbortController();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request: async (_, options, run) => {
      if (options.ifAvailable) return run(null);
      assert.equal(options.signal, deadline.signal);
      return run({});
    },
  } });
  assert.equal(await opportunisticRenewal(() => assert.fail('renewal must yield')), null);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.signal, deadline.signal);
    if (++calls === 1) return new Response(null, { status: 428 });
    return { json: async () => {
      deadline.abort(new DOMException('deadline', 'TimeoutError'));
      return { user: { id: 'late' } };
    } };
  });
  await assert.rejects(requestSignIn('fixture@example.test', 'test', deadline.signal), { name: 'TimeoutError' });
  assert.equal(calls, 2);
});
