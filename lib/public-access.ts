import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser } from './session';
import { getStudentPageProfile } from './student-session';

/** Missing cookies require no database work. Infrastructure errors reach the route error boundary. */
export async function resolvePublicAccess(studentDestination = '/student/dashboard') {
  const jar = await cookies();
  if (!jar.has('better-auth.session_token') && !jar.has('__Secure-better-auth.session_token')) return 'guest';
  const user = await getCurrentUser();
  if (!user) return 'guest';
  if (!user.banned && user.role === 'admin') redirect('/admin');
  if (!user.banned && user.role === 'student' && (await getStudentPageProfile(user.id))?.status === 'ACTIVE') {
    redirect(studentDestination);
  }
  return 'denied';
}
