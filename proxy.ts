import { NextResponse, type NextRequest } from 'next/server';
import { workspaceHomeEntryHeader, workspacePreferenceCookie } from './lib/workspace-entry';

/**
 * First gate for protected areas (Next.js 16 "proxy" file).
 *
 * Checks for a Better Auth session cookie and redirects to /login
 * when absent, so unauthenticated visitors never see protected
 * pages. This is a presence check only — the authoritative
 * session + role verification happens in the student/admin
 * layouts (server components calling auth.api.getSession), which
 * also catch revoked or banned sessions immediately.
 *
 * The cookie name carries the __Secure- prefix over HTTPS.
 */
const SESSION_COOKIE_NAMES = [
  'better-auth.session_token',
  '__Secure-better-auth.session_token',
];

export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIE_NAMES.some(
    (name) => request.cookies.get(name)?.value
  );

  const path = request.nextUrl.pathname;
  if (path === '/' || path === '/about' || path === '/typing') {
    if (!hasSession) return NextResponse.next();
    const role = request.cookies.get(workspacePreferenceCookie)?.value;
    if (path === '/' && request.nextUrl.searchParams.get('restore') !== 'checked' &&
      (role === 'student' || role === 'admin')) {
      const destination = new URL(role === 'admin' ? '/admin' : '/student/dashboard', request.url);
      destination.searchParams.set('restore', 'home');
      return NextResponse.redirect(destination, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const destination = request.nextUrl.clone();
    destination.pathname = '/session-entry/' + (path.slice(1) || 'home');
    return NextResponse.rewrite(destination, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  if (!hasSession) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const isRestoringHome = (path === '/admin' || path === '/student/dashboard') &&
    request.nextUrl.searchParams.get('restore') === 'home';
  if (!isRestoringHome && !request.headers.has(workspaceHomeEntryHeader)) return NextResponse.next();
  const headers = new Headers(request.headers);
  headers.delete(workspaceHomeEntryHeader);
  if (isRestoringHome) headers.set(workspaceHomeEntryHeader, '1');
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/', '/about', '/typing', '/student', '/student/:path*', '/admin', '/admin/:path*'],
};

