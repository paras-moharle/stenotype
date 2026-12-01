'use client';

import { WorkspaceLink as Link } from '@/components/ui/workspace-link';
import { usePathname } from 'next/navigation';
import { CircleHelp } from 'lucide-react';
import { Logo } from '@/components/site/logo';
import { ThemeSwitch } from '@/components/ui/theme-switch';

export function Navbar() {
  const pathname = usePathname();
  return (
    <header className="border-b border-border bg-surface">
      <nav aria-label="Main navigation" className="container-typing grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 sm:min-h-16 sm:grid-cols-[1fr_auto_1fr]">
        <Logo size="sm" current={pathname === '/'} className="min-h-11" />
        <div className="flex items-center gap-1">
          <Link href="/" className="shell-nav-link hidden min-h-11 justify-center sm:inline-flex" aria-current={pathname === '/' ? 'page' : undefined}>Practice</Link>
          <Link href="/about" className="shell-nav-link min-h-11 justify-center max-sm:size-11 max-sm:p-0" aria-label="About" aria-current={pathname === '/about' ? 'page' : undefined}><CircleHelp className="size-[18px] sm:hidden" aria-hidden /><span className="max-sm:sr-only">About</span></Link>
        </div>
        <div className="flex min-h-14 items-center justify-end gap-1">
          <ThemeSwitch />
          <Link href="/login" aria-current={pathname === '/login' ? 'page' : undefined}
            className="shell-nav-link min-h-11 bg-brand-soft px-3 text-brand">Sign in</Link>
        </div>
      </nav>
    </header>
  );
}
