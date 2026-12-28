import { NextResponse, type NextRequest } from 'next/server';
import { workspaceHomeEntryHeader, workspacePreferenceCookie, workspaceTraceEnabled, workspaceTraceHeader, workspaceTraceRevision } from './lib/workspace-entry';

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

const DEVICE_COOKIE_LIFETIME = 365 * 24 * 60 * 60;

function isSecureDeviceCookie(request: NextRequest) {
  return process.env.VERCEL === '1' ||
    request.nextUrl.protocol === 'https:' ||
    process.env.BETTER_AUTH_URL?.startsWith('https://') === true;
}

function createDeviceCookieToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === '/login') {
    const response = NextResponse.next();
    if (request.method === 'GET') {
      const secure = isSecureDeviceCookie(request);
      const cookieName = secure ? '__Host-stenotype.device' : 'stenotype.device';
      const existing = request.cookies.get(cookieName)?.value;
      if (!existing || !/^[a-f0-9]{64}$/.test(existing)) {
        response.headers.append(
          'Set-Cookie',
          `${cookieName}=${createDeviceCookieToken()}; Path=/; Max-Age=${DEVICE_COOKIE_LIFETIME}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
        );
        response.headers.set('Cache-Control', 'private, no-store');
      }
    }
    return response;
  }

  const hasSession = SESSION_COOKIE_NAMES.some(
    (name) => request.cookies.get(name)?.value
  );

  const trace = workspaceTraceEnabled && hasSession && (path === '/' || path === '/admin' || path === '/student/dashboard')
    ? crypto.randomUUID() : undefined;
  const responseHeaders = new Headers();
  if (trace) {
    responseHeaders.set(workspaceTraceHeader, trace);
    console.info('Workspace proxy entered', { trace, path, revision: workspaceTraceRevision });
  }
  if (path === '/' || path === '/about' || path === '/typing') {
    if (!hasSession) return NextResponse.next();
    responseHeaders.set('Cache-Control', 'private, no-store');
    const role = request.cookies.get(workspacePreferenceCookie)?.value;
    if (path === '/' && request.nextUrl.searchParams.get('restore') !== 'checked' &&
      (role === 'student' || role === 'admin')) {
      const destination = new URL(role === 'admin' ? '/admin' : '/student/dashboard', request.url);
      destination.searchParams.set('restore', 'home');
      return NextResponse.redirect(destination, { headers: responseHeaders });
    }
    const destination = request.nextUrl.clone();
    destination.pathname = '/session-entry/' + (path.slice(1) || 'home');
    if (!trace) return NextResponse.rewrite(destination, { headers: responseHeaders });
    const headers = new Headers(request.headers);
    headers.set(workspaceTraceHeader, trace);
    return NextResponse.rewrite(destination, { headers: responseHeaders, request: { headers } });
  }

  if (!hasSession) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const isRestoringHome = (path === '/admin' || path === '/student/dashboard') &&
    request.nextUrl.searchParams.get('restore') === 'home';
  if (!trace && !isRestoringHome && !request.headers.has(workspaceHomeEntryHeader)) return NextResponse.next();
  const headers = new Headers(request.headers);
  headers.delete(workspaceHomeEntryHeader);
  if (isRestoringHome) headers.set(workspaceHomeEntryHeader, '1');
  if (trace) headers.set(workspaceTraceHeader, trace);
  return NextResponse.next({ headers: responseHeaders, request: { headers } });
}

export const config = {
  matcher: ['/', '/about', '/typing', '/login', '/student', '/student/:path*', '/admin', '/admin/:path*'],
};

