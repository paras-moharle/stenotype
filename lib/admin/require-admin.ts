import { measureAuthGate } from '@/lib/db-timing';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { workspaceHomeEntryHeader, workspaceHomeFallback } from '@/lib/workspace-entry';
import { getCurrentUser } from '@/lib/session';
import { headers } from 'next/headers';
import { readSession } from '@/lib/auth';

import { rejectCrossOriginMutation } from '@/lib/mutation-request';

// Cookie caching is disabled, so the session user carries the current role.
export type AuthorizedAdmin = { ok: true; userId: string; sessionId: string };

export type AdminGate =
  | AuthorizedAdmin
  | { ok: false; response: Response };

export async function requireAdmin(request?: Request): Promise<AdminGate> {
  if (request) {
    const rejection = rejectCrossOriginMutation(request);
    if (rejection) return { ok: false, response: rejection };
  }
  const session = await measureAuthGate(async () => readSession(await headers()));

  if (!session?.user) {
    return {
      ok: false,
      response: Response.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  // A banned admin must lose API access even if a session survived.
  if (session.user.banned) {
    return {
      ok: false,
      response: Response.json(
        { error: 'This account is suspended.' },
        { status: 403 }
      ),
    };
  }

  if (session.user.role !== 'admin') {
    return {
      ok: false,
      response: Response.json({ error: 'Forbidden' }, { status: 403 }),
    };
  }

  return { ok: true, userId: session.user.id, sessionId: session.session.id };
}


export const requireAdminPage = cache(async () => {
  const user = await getCurrentUser();
  if (!user) redirect((await headers()).has(workspaceHomeEntryHeader) ? workspaceHomeFallback : '/login');
  if (user.role === 'student' && !user.banned) redirect('/student/dashboard');
  if (user.role !== 'admin' || user.banned) redirect('/login?denied=1');
  return user;
});
