'use client';

import { WorkspaceLink } from '@/components/ui/workspace-link';
import { useAuth } from '@/lib/use-auth';

export function GuestWorkspaceNotice() {
  const { guestWorkspaceAvailable } = useAuth();
  if (!guestWorkspaceAvailable) return null;
  return <aside className="container-page mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
    <span role="status">You signed in in another tab. Your unfinished practice is still here.</span>
    <WorkspaceLink href="/login" className="inline-flex items-center gap-2 underline">Open workspace</WorkspaceLink>
  </aside>;
}
