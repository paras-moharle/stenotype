'use client';

import Link from 'next/link';
import { usePracticeDeparture } from '@/components/typing/practice-departure';
import { useRouter } from 'next/navigation';
import { forwardRef, useEffect, useRef, useTransition, type ComponentPropsWithoutRef } from 'react';

export const workspaceNavigationEvent = 'stenotype:workspace-navigation';

export function useWorkspaceNavigation(href: string, onStart?: () => () => void) {
  const router = useRouter();
  const departure = usePracticeDeparture();
  const [pending, startTransition] = useTransition();
  const navigation = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!pending) {
      navigation.current?.();
      navigation.current = null;
    }
  }, [pending]);
  useEffect(() => () => navigation.current?.(), []);

  function navigate() {
    if (navigation.current) return;
    const finish = departure ? departure.beginNavigation(href) : () => {};
    if (!finish) return;
    const settle = onStart?.();
    navigation.current = () => { finish(); settle?.(); };
    window.dispatchEvent(new Event(workspaceNavigationEvent));
    if (href.startsWith('/student/results/')) {
      performance.clearMarks('stenotype:result-open');
      performance.mark('stenotype:result-open');
    }
    startTransition(() => router.push(href));
  }

  return { pending, navigate };
}

export const WorkspaceLink = forwardRef<HTMLAnchorElement, ComponentPropsWithoutRef<typeof Link> & { href: string; onNavigationStart?: () => () => void }>(
  function WorkspaceLink({ href, children, onNavigationStart, onMouseEnter, onFocus, ...props }, ref) {
    const router = useRouter();
    const prefetched = useRef<{ href: string; at: number } | null>(null);
    const { pending, navigate } = useWorkspaceNavigation(href, onNavigationStart);
    const warmRoute = () => {
      const previous = prefetched.current;
      const at = performance.now();
      if (pending || (previous?.href === href && at - previous.at < 30_000)) return;
      prefetched.current = { href, at };
      router.prefetch(href);
    };
    return <Link {...props} ref={ref} href={href} prefetch={false} aria-busy={pending || undefined}
      onMouseEnter={event => { warmRoute(); onMouseEnter?.(event); }}
      onFocus={event => { warmRoute(); onFocus?.(event); }}
      onNavigate={event => { event.preventDefault(); navigate(); }}>
      {children}
      {pending && <span role="status" aria-label="Loading" className="inline-block size-3 shrink-0 animate-spin rounded-full border border-current border-r-transparent motion-reduce:animate-none" />}
    </Link>;
  }
);
