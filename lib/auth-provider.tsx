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
import { sessionChangedMessage, sessionIntentHeader } from './session-intent';
import { workspacePreferenceCookie } from './workspace-entry';
import { SESSION_RENEWAL_SECONDS } from './auth-config';

export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'student';
};

type AuthContextValue = {
  user: AppUser | null;
  sessionId?: string;
  signIn: (email: string, password: string) => Promise<AppUser>;
  signOut: () => Promise<void>;
  signingOut: boolean;
  logoutError: string;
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
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [guestWorkspaceAvailable, setGuestWorkspaceAvailable] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionCheck, setSessionCheck] = useState<AuthContextValue['sessionCheck']>('idle');
  const logoutPending = useRef(false);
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
      if (!ownerId || logoutPending.current ||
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
        if (controller.signal.aborted || logoutPending.current) return;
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

  /**
   * Sign out.
   *
   * The cookie is HttpOnly and (over HTTPS) carries the `__Secure-`
   * prefix, so JavaScript cannot clear it — only the server's
   * `Set-Cookie` can. That is why this must succeed: a swallowed
   * failure leaves the session alive and the login page then bounces
   * the user straight back to their dashboard.
   */
  const signOut = useCallback(async () => {
    if (!sessionId || logoutPending.current || departure?.confirmDeparture() === false) return;
    setLogoutError('');
    logoutPending.current = true;
    setSigningOut(true);
    checks.current?.cancel();
    let signedOut = false;
    let stale = false;
    try {
      const response = await withBrowserSessionLock(() => fetch('/api/auth/sign-out', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', [sessionIntentHeader]: sessionId },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(30_000),
      }));
      signedOut = response.ok;
      stale = response.status === 409;
    } catch {
      // An interrupted response does not confirm server-side revocation.
    }

    if (!signedOut) {
      // Do NOT pretend the session ended. The cookie is HttpOnly, so a
      // live session would silently sign the user straight back in and
      // look like "sign out does nothing".
      logoutPending.current = false;
      setSigningOut(false);
      setLogoutError(stale ? sessionChangedMessage : 'Sign-out could not be confirmed. Check your session before trying again.');
      return;
    }

    departure?.releaseDocument();
    notifySessionChanged('signed-out');
    window.location.replace('/login');
  }, [departure, sessionId]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: signingOut || sessionExpired ? null : initialUser,
      sessionId,
      signIn,
      signOut,
      signingOut,
      logoutError,
      sessionExpired,
      recheckSession,
      sessionCheck,
      guestWorkspaceAvailable,
    }),
    [initialUser, sessionId, signIn, signOut, signingOut, logoutError, sessionExpired, recheckSession, sessionCheck, guestWorkspaceAvailable]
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
