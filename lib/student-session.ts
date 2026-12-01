import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUser } from './session';
import { findStudentProfile } from './api-guard';

export const getStudentPageProfile = cache(findStudentProfile);

export const requireStudentPage = cache(async () => {
  const started = performance.now();
  const current = await getCurrentUser();
  const sessionMs = performance.now() - started;
  if (!current) redirect('/login');
  if (current.role === 'admin' && !current.banned) redirect('/admin');
  if (current.role !== 'student' || current.banned) redirect('/login?denied=1');
  const profileStarted = performance.now();
  const profile = await getStudentPageProfile(current.id);
  if (profile?.status !== 'ACTIVE') redirect('/login?denied=1');
  return { user: current, profile, sessionMs, profileMs: performance.now() - profileStarted };
});
