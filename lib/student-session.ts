import { cache } from 'react';
import { headers } from 'next/headers';
import { workspaceHomeEntryHeader, workspaceHomeFallback } from './workspace-entry';
import { redirect } from 'next/navigation';
import { getCurrentUser, type CurrentUser } from './session';
import { findStudentProfile } from './api-guard';

export const getStudentPageProfile = cache((current: CurrentUser) =>
  current.profile === undefined ? findStudentProfile(current.id) : current.profile,
);

export const requireStudentPage = cache(async () => {
  const started = performance.now();
  const current = await getCurrentUser();
  const sessionMs = performance.now() - started;
  if (!current) redirect((await headers()).has(workspaceHomeEntryHeader) ? workspaceHomeFallback : '/login');
  if (current.role === 'admin' && !current.banned) redirect('/admin');
  if (current.role !== 'student' || current.banned) redirect('/login?denied=1');
  const profileStarted = performance.now();
  const profile = await getStudentPageProfile(current);
  if (profile?.status !== 'ACTIVE') redirect('/login?denied=1');
  return { user: current, profile, sessionMs, profileMs: performance.now() - profileStarted };
});
