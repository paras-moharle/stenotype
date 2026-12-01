import { notFound, redirect } from 'next/navigation';
import { resolvePublicAccess } from '@/lib/public-access';
import { PublicChrome } from '@/components/site/public-chrome';
import Home from '@/app/(public)/page';
import About from '@/app/(public)/about/page';

// Only cookie-bearing public requests are rewritten here. Render a guest view
// in place for an invalid token; redirecting to the same URL would loop.
export const dynamic = 'force-dynamic';

export default async function SessionEntry({ params }: { params: Promise<{ entry: string }> }) {
  const { entry } = await params;
  if (!['home', 'about', 'typing'].includes(entry)) notFound();
  const access = await resolvePublicAccess(entry === 'typing' ? '/student/typing' : '/student/dashboard');
  if (access === 'denied') redirect('/login?denied=1');
  if (entry === 'typing') redirect('/');
  return <PublicChrome initialUser={null}>{entry === 'about' ? <About /> : <Home />}</PublicChrome>;
}
