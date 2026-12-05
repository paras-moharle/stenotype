'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from 'react';

import { usePracticeDeparture } from '@/components/typing/practice-departure';
import { withBrowserSessionLock } from './browser-session-lock';
import { signInFailure } from './auth-errors';
import { logoutTraceHeader, sessionIntentHeader } from './session-intent';
import { workspacePreferenceCookie } from './workspace-entry';
import { SESSION_RENEWAL_SECONDS } from './auth-config';

export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'student';
};

type LogoutPhase = 'idle' | 'revoking' | 'checking' | 'unknown' | 'active' | 'different' | 'draft' | 'signed-out';

type LogoutIntent = { sessionId: string; ownerId: string };

type AuthContextValue = {
  user: AppUser | null;
  sessionId?: string;
  signIn: (email: string, password: string) => Promise<AppUser>;
  signOut: () => Promise<void>;
  signingOut: boolean;
  logoutPhase: LogoutPhase;
  logoutSlow: boolean;
  checkLogout: () => void;
  stopWaitingForLogout: () => void;
  leaveAfterLogout: () => void;
  resumeAfterLogout: () => void;
  sessionExpired: boolean;
  recheckSession: () => void;
  sessionCheck: 'idle' | 'pending' | 'valid' | 'unavailable' | 'ended' | 'different';
  guestWorkspaceAvailable: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_CHANGED = 'stenotype:session-changed';

export function notifySessionChanged(change: 'signed-in' | 'signed-out') {
  try {
    localStorage.setItem(SESSION_CHANGED, JSON.stringify({ change, at: Date.now(), id: crypto.randomUUID() }));
  } catch {
    // Session changes still apply through the server cookie.
  }
}

/**
 * Shares the signed-in user across a route area.
 *
 * Protected layouts pass `initialUser` from their server-side session,
 * so signing in already costs one session read — the client does not
 * fetch `/api/auth/get-session` a second time just to paint the header,
 * and there is no "Sign in" flash before the real name appears.
 *
 * Public pages use a guest seed and never fetch identity on mount.
 */
export function AuthProvider({
  children,
  initialUser,
  initialSessionId,
  renewSessionAt,
}: {
  children: ReactNode;
  /**
   * Server-provided user. `null` means "definitely signed out" and also
   * requires no session request.
   */
  initialUser: AppUser | null;
  initialSessionId?: string;
  renewSessionAt?: number;
}) {
  const [logoutPhase, setLogoutPhase] = useState<LogoutPhase>('idle');
  const [logoutSlow, setLogoutSlow] = useState(false);
  const logoutIntent = useRef<LogoutIntent | null>(null);
  const logoutRequest = useRef<AbortController | null>(null);
  const signingOut = logoutPhase === 'revoking' || logoutPhase === 'checking';
  const [guestWorkspaceAvailable, setGuestWorkspaceAvailable] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionCheck, setSessionCheck] = useState<AuthContextValue['sessionCheck']>('idle');
  const departure = usePracticeDeparture();
  const checks = useRef<{ cancel: () => void; check: (manual: boolean) => void } | null>(null);
  const ownerId = initialUser?.id;
  const workspaceRole = initialUser?.role;

  useEffect(() => {
    if (!workspaceRole) return;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${workspacePreferenceCookie}=${workspaceRole}; Max-Age=604800; Path=/; SameSite=Lax${secure}`;
    const url = new URL(window.location.href);
    if (url.searchParams.get('restore') === 'home') {
      url.searchParams.delete('restore');
      window.history.replaceState(null, '', url);
    }
  }, [workspaceRole]);
  const [checkedSession, setCheckedSession] = useState<{ initial: string | undefined; id: string }>();
  const sessionId = checkedSession && checkedSession.initial === initialSessionId ? checkedSession.id : initialSessionId;

  useEffect(() => {
    let eligibleAt = renewSessionAt ?? Infinity;
    let inFlight: AbortController | null = null;
    let ended = false;
    const cancel = () => { inFlight?.abort(); inFlight = null; };

    function sessionChanged(change?: 'signed-in' | 'signed-out') {
      if (!ownerId && change === 'signed-out') {
        setGuestWorkspaceAvailable(false);
        return;
      }
      ended = true;
      if (departure?.isGuarded()) {
        if (ownerId) {
          setSessionExpired(true);
          setSessionCheck(change === 'signed-out' ? 'ended' : 'idle');
        } else if (change === 'signed-in') {
          setGuestWorkspaceAvailable(true);
        }
        return;
      }
      // A document request clears account-specific router state. The server
      // selects the role and destination using the actual cookie.
      if (change === 'signed-in' || (change === 'signed-out' && ownerId)) {
        window.location.replace('/login');
      } else if (ownerId) {
        window.location.reload();
      }
    }

    async function check(manual: boolean) {
      if (!ownerId || logoutIntent.current ||
        (!manual && (inFlight || ended || document.visibilityState !== 'visible' || Date.now() < eligibleAt))) return;
      if (manual) cancel();
      const controller = new AbortController();
      inFlight = controller;
      eligibleAt = Date.now() + 60_000;
      if (manual) setSessionCheck('pending');
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
        const response = await withBrowserSessionLock(() => fetch('/api/auth/get-session', {
          cache: 'no-store', signal,
        }), signal);
        if (!response.ok && response.status !== 401) throw new Error('Session unavailable');
        const data = response.status === 401 ? null : await response.json();
        if (controller.signal.aborted || logoutIntent.current) return;
        if (data === null || data?.user?.banned || (data?.user?.id && data.user.id !== ownerId)) {
          ended = true;
          if (departure?.isGuarded() || manual) {
            setSessionExpired(true);
            setSessionCheck(data?.user?.id && data.user.id !== ownerId ? 'different' : 'ended');
          } else {
            window.location.replace('/login');
          }
          return;
        }
        if (data?.user?.id !== ownerId || typeof data?.session?.id !== 'string' ||
            typeof data?.session?.updatedAt !== 'string') throw new Error('Session unavailable');
        setCheckedSession({ initial: initialSessionId, id: data.session.id });
        ended = false;
        eligibleAt = Date.parse(data.session.updatedAt) + SESSION_RENEWAL_SECONDS * 1000;
        setSessionExpired(false);
        if (manual) setSessionCheck('valid');
      } catch {
        if (manual && !controller.signal.aborted) setSessionCheck('unavailable');
      } finally {
        if (inFlight === controller) inFlight = null;
      }
    }

    checks.current = { cancel, check };
    const renew = () => void check(false);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_CHANGED || !event.newValue) return;
      try {
        const { at, change } = JSON.parse(event.newValue);
        if (!Number.isFinite(at) || Math.abs(Date.now() - at) > 10_000 ||
            (change !== 'signed-in' && change !== 'signed-out')) return;
        cancel();
        sessionChanged(change);
      } catch {
        // Ignore messages from unrelated or older clients.
      }
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) { cancel(); sessionChanged(); }
    };
    if (ownerId) {
      renew();
      document.addEventListener('visibilitychange', renew);
      window.addEventListener('pointerdown', renew, { passive: true });
      window.addEventListener('keydown', renew, { passive: true });
    }
    window.addEventListener('pageshow', restore);
    window.addEventListener('storage', onStorage);
    return () => {
      cancel();
      checks.current = null;
      document.removeEventListener('visibilitychange', renew);
      window.removeEventListener('pointerdown', renew);
      window.removeEventListener('keydown', renew);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('storage', onStorage);
    };
  }, [departure, initialSessionId, ownerId, renewSessionAt]);

  const recheckSession = useCallback(() => checks.current?.check(true), []);

  /**
   * Sign in against the server. Credentials are checked server-side
   * and the session is stored in an HTTP-only cookie — the password
   * never touches client-visible storage or the bundle.
   *
   * A hard redirect guarantees the new cookie is used immediately,
   * so the dashboard renders straight away.
   */
  const signIn = useCallback(async (email: string, password: string) => {
    let res: Response;
    try {
      const request = () => fetch('/api/auth/sign-in/email', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(30_000),
      });
      // Tabs share the cookie jar. Hold the origin-wide lock from the
      // first request through its retry so both tabs observe the same token.
      res = await withBrowserSessionLock(async () => {
        const response = await request();
        return response.status === 428 && navigator.locks ? request() : response;
      });
    } catch {
      throw new Error('Sign-in could not be confirmed. Reload the sign-in page to check your session before trying again.');
    }

    if (!res.ok) throw new Error(signInFailure(res.status, await res.json().catch(() => null), res.headers.get('Retry-After')));

    const data = await res.json();
    const signedIn = data?.user as AppUser | undefined;
    if (!signedIn) {
      throw new Error('Sign-in is temporarily unavailable. Try again shortly.');
    }

    notifySessionChanged('signed-in');
    return signedIn;
  }, []);

  useEffect(() => () => {
    const request = logoutRequest.current;
    logoutRequest.current = null;
    request?.abort();
  }, []);

  const performLogout = useCallback(async (checkOnly: boolean) => {
    if (logoutRequest.current || logoutPhase === 'draft' || logoutPhase === 'different' || logoutPhase === 'signed-out') return;
    let intent = logoutIntent.current;
    if (!intent) {
      if (checkOnly || !sessionId || !ownerId) return;
      if (departure?.isGuarded() &&
          !window.confirm('Sign out and keep your unfinished practice on this page?')) return;
      intent = { sessionId, ownerId };
      logoutIntent.current = intent;
    }

    checks.current?.cancel();
    const controller = new AbortController();
    logoutRequest.current = controller;
    setLogoutPhase(checkOnly ? 'checking' : 'revoking');
    setLogoutSlow(false);
    const slowTimer = window.setTimeout(() => setLogoutSlow(true), 4_000);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
    const trace = globalThis.crypto.randomUUID?.();
    const started = performance.now();
    let requestStarted: number | undefined;

    try {
      await withBrowserSessionLock(async () => {
        signal.throwIfAborted();
        requestStarted = performance.now();
        const response = checkOnly
          ? await fetch('/api/auth/get-session?disableRefresh=true', { cache: 'no-store', signal })
          : await fetch('/api/auth/sign-out', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { [sessionIntentHeader]: intent.sessionId, ...(trace && { [logoutTraceHeader]: trace }) },
            signal,
          });
        signal.throwIfAborted();

        if (!checkOnly && response.status === 409) {
          setSessionExpired(true);
          setLogoutPhase('different');
          return;
        }
        if (!response.ok) {
          setLogoutPhase('unknown');
          return;
        }
        const data = await response.json();
        signal.throwIfAborted();
        if (checkOnly && data !== null) {
          if (typeof data?.session?.id !== 'string' || typeof data?.user?.id !== 'string') {
            setLogoutPhase('unknown');
          } else if (data.session.id === intent.sessionId && data.user.id === intent.ownerId) {
            setLogoutPhase('active');
          } else {
            setSessionExpired(true);
            setLogoutPhase('different');
          }
          return;
        }
        if (!checkOnly && data?.success !== true) {
          setLogoutPhase('unknown');
          return;
        }

        // Act on the confirmed state while still holding the cookie lock.
        // A draft remains in memory until the user explicitly leaves.
        notifySessionChanged('signed-out');
        setSessionExpired(true);
        if (departure?.isGuarded()) {
          setLogoutPhase('draft');
          return;
        }
        setLogoutPhase('signed-out');
        departure?.releaseDocument();
        window.location.replace('/login');
      }, signal);
    } catch {
      if (logoutRequest.current === controller) setLogoutPhase('unknown');
    } finally {
      clearTimeout(slowTimer);
      if (logoutRequest.current === controller) {
        logoutRequest.current = null;
        setLogoutSlow(false);
      }
      performance.clearMeasures('stenotype:logout');
      performance.measure('stenotype:logout', {
        start: started,
        end: performance.now(),
        detail: { trace, checkOnly, lockWaitMs: requestStarted === undefined ? null : requestStarted - started },
      });
    }
  }, [departure, logoutPhase, ownerId, sessionId]);

  const signOut = useCallback(() => performLogout(false), [performLogout]);
  const checkLogout = useCallback(() => void performLogout(true), [performLogout]);
  const stopWaitingForLogout = useCallback(() => logoutRequest.current?.abort(), []);
  const leaveAfterLogout = useCallback(() => {
    if (departure?.confirmDeparture() === false) return;
    departure?.releaseDocument();
    window.location.replace('/login');
  }, [departure]);

  const resumeAfterLogout = useCallback(() => {
    if (logoutPhase !== 'active') return;
    logoutIntent.current = null;
    setLogoutPhase('idle');
  }, [logoutPhase]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: signingOut || sessionExpired ? null : initialUser,
      sessionId,
      signIn,
      signOut,
      signingOut,
      logoutPhase,
      logoutSlow,
      checkLogout,
      stopWaitingForLogout,
      leaveAfterLogout,
      resumeAfterLogout,
      sessionExpired,
      recheckSession,
      sessionCheck,
      guestWorkspaceAvailable,
    }),
    [initialUser, sessionId, signIn, signOut, signingOut, logoutPhase, logoutSlow, checkLogout, stopWaitingForLogout, leaveAfterLogout, resumeAfterLogout, sessionExpired, recheckSession, sessionCheck, guestWorkspaceAvailable]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within <AuthProvider>');
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
