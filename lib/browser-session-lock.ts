// Session-cookie responses can arrive out of order across tabs. Keep the
// browser's sign-in, renewal and revocation requests in one origin-wide lane.
export function withBrowserSessionLock<T>(operation: () => Promise<T>, signal = AbortSignal.timeout(30_000)) {
  return navigator.locks
    ? navigator.locks.request('stenotype:session-cookie', { signal }, operation)
    : operation();
}
