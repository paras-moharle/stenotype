// Session-cookie responses can arrive out of order across tabs. Keep the
// browser's sign-in, renewal and revocation requests in one origin-wide lane.
export function withBrowserSessionLock<T>(operation: () => Promise<T>, signal = AbortSignal.timeout(30_000)) {
  return navigator.locks
    ? navigator.locks.request('stenotype:session-cookie', { signal }, operation)
    : operation();
}

// Background renewals may yield to an explicit cookie operation. Never
// bypass a held lock or steal it from a request already on the wire.
export function opportunisticRenewal(operation: () => Promise<Response>) {
  return navigator.locks
    ? navigator.locks.request('stenotype:session-cookie', { ifAvailable: true }, lock => lock ? operation() : null)
    : operation();
}

export async function requestSignIn(email: string, password: string, signal = AbortSignal.timeout(30_000)) {
  const request = () => fetch('/api/auth/sign-in/email', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal,
  });
  return withBrowserSessionLock(async () => {
    let response = await request();
    if (response.status === 428 && navigator.locks) {
      signal.throwIfAborted();
      response = await request();
    }
    const data = await response.json().catch(() => null);
    signal.throwIfAborted();
    return { response, data };
  }, signal);
}
