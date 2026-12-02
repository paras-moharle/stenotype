import assert from 'node:assert/strict';
import test from 'node:test';
import { deviceLabels } from '../lib/device-labels.ts';
import { deviceDigest, newDeviceCookie, readDeviceCookie, serializeDeviceCookie } from '../lib/device-cookie.ts';

test('user-agent hints produce coarse display labels and prioritize Chromium variants', () => {
  assert.deepEqual(deviceLabels('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0'), {
    browser: 'Edge', operatingSystem: 'Windows',
  });
  assert.deepEqual(deviceLabels('Mozilla/5.0 (Linux; Android 15) Chrome/131.0 SamsungBrowser/28.0'), {
    browser: 'Samsung Internet', operatingSystem: 'Android',
  });
  assert.deepEqual(deviceLabels('Mozilla/5.0 (iPad) Version/18.0 Mobile/15E148 Safari/604.1'), {
    browser: 'Safari', operatingSystem: 'iPadOS',
  });
  assert.deepEqual(deviceLabels('unknown'), { browser: undefined, operatingSystem: undefined });
});

test('HTTPS device cookies are host scoped, expire after one year and use account-specific digests', () => {
  const previous = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = 'https://example.test';
  try {
    const token = newDeviceCookie();
    assert.match(token, /^[a-f0-9]{64}$/);
    const cookie = serializeDeviceCookie(token);
    assert.equal(cookie, `__Host-stenotype.device=${token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure`);
    const pair = cookie.split(';')[0];
    assert.equal(readDeviceCookie(new Headers({ Cookie: pair })), token);
    assert.equal(readDeviceCookie(new Headers({ Cookie: pair + '; ' + pair })), null);
    assert.equal(readDeviceCookie(new Headers({ Cookie: 'stenotype.device=' + token })), null);
    assert.notEqual(deviceDigest('student-one', token), deviceDigest('student-two', token));
  } finally {
    if (previous === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previous;
  }
});
