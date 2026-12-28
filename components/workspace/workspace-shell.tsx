'use client';

import { useRef, useState } from 'react';
import { WorkspaceLink as Link } from '@/components/ui/workspace-link';
import { Activity, BookOpen, Library, Keyboard, LayoutDashboard, Loader2, LogOut, User, Users } from 'lucide-react';
import { Logo } from '@/components/site/logo';
import { ThemeSwitch } from '@/components/ui/theme-switch';
import { useAuth } from '@/lib/use-auth';

const navigation = {
  student: [
    { href: '/student/dashboard', label: 'Overview', icon: LayoutDashboard },
    { href: '/student/typing', label: 'Typing', icon: Keyboard },
    { href: '/student/dictations', label: 'Dictations', icon: Library },
    { href: '/student/results', label: 'Results', icon: Activity },
    { href: '/student/profile', label: 'Profile', icon: User },
  ],
  admin: [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/students', label: 'Students', icon: Users },
    { href: '/admin/dictations', label: 'Dictations', icon: Library },
    { href: '/admin/results', label: 'Results', icon: Activity },
    { href: '/admin/login-history', label: 'Login history', icon: BookOpen },
  ],
};

export function WorkspaceShell({ children, role, pathname, contentClass }: {
  children: React.ReactNode; role: 'student' | 'admin'; pathname: string; contentClass: string;
}) {
  const { user, signOut, signingOut, logoutPhase, checkLogout, stopWaitingForLogout, leaveAfterLogout, resumeAfterLogout, sessionExpired, recheckSession, sessionCheck } = useAuth();
  const links = navigation[role];
  const [navigating, setNavigating] = useState(false);
  const [slowLink, setSlowLink] = useState<{ label: string; href: string } | null>(null);
  const latest = useRef(0);
  function trackDestination(link: { label: string; href: string }) {
    const id = ++latest.current;
    setNavigating(true);
    setSlowLink(null);
    const timer = window.setTimeout(() => {
      if (latest.current === id) setSlowLink(link);
    }, 4_000);
    return () => {
      window.clearTimeout(timer);
      if (latest.current === id) {
        setNavigating(false);
        setSlowLink(null);
      }
    };
  }
  const logoutMessage = {
    busy: 'Another tab is updating your session. This request was not sent. Check sign-out status or retry.',
    idle: null,
    revoking: 'Signing out…',
    checking: 'Checking sign-out status…',
    unknown: 'Sign-out could not be confirmed. Check its status or retry when the connection is available.',
    active: 'This session is still active. You can retry signing out.',
    different: 'This tab has an older session. Open your current workspace before trying again.',
    'signed-out': 'You are signed out.',
    draft: 'You are signed out. Your unfinished practice is still here so you can copy it before leaving.',
  }[logoutPhase];
  const sessionMessage = {
    idle: 'Your session changed. Copy your draft or sign in with the same account in another tab.',
    pending: 'Checking your session…',
    valid: 'Your session is active again.',
    unavailable: 'The server could not verify your session. Your draft is still here. Try checking again.',
    ended: 'Your session ended. Sign in with the same account before saving your draft.',
    different: 'A different account is signed in. Copy your draft or sign in again with the original account.',
  }[sessionCheck];

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border bg-surface">
        {(navigating || signingOut) && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-brand/20"
          >
            <div className="h-full w-1/2 animate-pulse bg-brand motion-reduce:animate-none" />
          </div>
        )}
        <div className="flex min-h-16 items-center justify-between gap-2 px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Logo href={links[0].href} size="sm" />
            <span className="hidden border-l border-border pl-3 text-sm text-muted-foreground sm:inline">
              {role === 'admin' ? 'Administration' : 'Student workspace'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="hidden max-w-40 truncate px-2 text-sm text-muted-foreground sm:inline" title={user?.name}>{user?.name}</span>
            <ThemeSwitch />
            <button type="button" onClick={signOut} className="shell-nav-link size-11 justify-center p-0" disabled={signingOut || sessionExpired} aria-label={signingOut ? 'Signing out…' : 'Sign out'} title={signingOut ? 'Signing out…' : 'Sign out'}>
              {signingOut ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <LogOut className="size-4" aria-hidden />}
            </button>
          </div>
        </div>
      </header>
      <div className="md:grid md:min-h-[calc(100dvh-4rem)] md:grid-cols-[4.5rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={role === 'admin' ? 'Admin workspace' : 'Student workspace'}
          className="grid grid-cols-5 gap-1 border-b border-border bg-surface p-1.5 md:sticky md:top-16 md:flex md:h-[calc(100dvh-4rem)] md:flex-col md:self-start md:border-r md:border-b-0 md:p-2 xl:p-4">
          {links.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} onNavigationStart={() => trackDestination({ href, label })} prefetch={false} title={label} aria-label={label}
              aria-current={(pathname === href || (href !== '/admin' && pathname.startsWith(href + '/'))) ? 'page' : undefined}
              className="shell-nav-link min-w-0 justify-center gap-1 px-1 py-2 text-center text-[.69rem] max-md:flex-col xl:justify-start xl:gap-3 xl:px-3 xl:text-left xl:text-sm">
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate md:hidden xl:inline">{label}</span>
            </Link>
          ))}
        </nav>
        <main id="main-content" tabIndex={-1} className={contentClass}>
          {slowLink && !logoutMessage && !sessionExpired && (
            <div role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl border border-border bg-surface p-4 shadow-lg">
              {slowLink.label} is still loading.{' '}
              <a className="underline" href={slowLink.href} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
              <button type="button" className="ml-3 underline" onClick={() => setSlowLink(null)}>Dismiss</button>
            </div>
          )}
          {logoutMessage && (
            <div role="status" className="mb-4 rounded-2xl border border-border bg-surface p-4 text-sm">
              <p>{logoutMessage}</p>
              <div className="mt-2 flex flex-wrap gap-4">
                {signingOut && <button type="button" className="underline" onClick={stopWaitingForLogout}>Stop waiting</button>}
                {(logoutPhase === 'unknown' || logoutPhase === 'busy') && <button type="button" className="underline" onClick={checkLogout}>Check sign-out status</button>}
                {(logoutPhase === 'unknown' || logoutPhase === 'busy' || logoutPhase === 'active') && (
                  <button type="button" className="underline" onClick={signOut}>Retry sign-out</button>
                )}
                {logoutPhase === 'active' && <button type="button" className="underline" onClick={resumeAfterLogout}>Keep working</button>}
                {(logoutPhase === 'different' || logoutPhase === 'draft' || logoutPhase === 'signed-out') && (
                  <button type="button" className="underline" onClick={leaveAfterLogout}>
                    {logoutPhase === 'different' ? 'Open current workspace' : 'Continue to sign in'}
                  </button>
                )}
              </div>
            </div>
          )}
          {sessionExpired && logoutPhase !== 'draft' && logoutPhase !== 'different' && logoutPhase !== 'signed-out' && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-foreground">
              <span role="status">{sessionMessage}</span>
              <div className="flex flex-wrap gap-3">
                <a href="/login" target="_blank" rel="noopener noreferrer" className="font-medium text-brand underline underline-offset-4">
                  Sign in (new tab)
                </a>
                <button type="button" disabled={sessionCheck === 'pending'} onClick={recheckSession} className="font-medium text-brand underline underline-offset-4">
                  {sessionCheck === 'pending' ? 'Checking…' : 'Check session'}
                </button>
              </div>
            </div>
          )}
          {!sessionExpired && sessionCheck === 'valid' && <p role="status" className="mb-4 text-sm">{sessionMessage}</p>}
          {children}
        </main>
      </div>
    </div>
  );
}
