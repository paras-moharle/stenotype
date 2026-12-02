// Emulate the browser's cookie jar for a single sign-in. Distinct calls
// without a cookie model distinct browser profiles.
export async function signInRequest(url, options) {
  const initial = await fetch(url, options);
  if (initial.status !== 428) return initial;
  const device = initial.headers.getSetCookie().find(value => /^(?:__Host-)?stenotype\.device=/.test(value))?.split(';')[0];
  if (!device) return initial;
  const headers = new Headers(options.headers);
  const previous = headers.get('cookie');
  headers.set('cookie', previous ? previous + '; ' + device : device);
  return fetch(url, { ...options, headers });
}
