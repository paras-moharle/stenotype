'use client';

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';

type Departure = {
  register: (confirm: () => boolean) => () => void;
  confirmDeparture: (href?: string) => boolean;
  beginNavigation: (href: string) => (() => void) | null;
  isGuarded: () => boolean;
  releaseDocument: () => void;
};

interface HistoryTraversal extends Event {
  navigationType: string;
  destination: { sameDocument: boolean; url: string };
}

const DepartureContext = createContext<Departure | null>(null);

export function PracticeDepartureProvider({ children }: { children: ReactNode }) {
  const guard = useRef<(() => boolean) | null>(null);
  const approved = useRef<{ guard: () => boolean } | null>(null);
  const register = useCallback((confirm: () => boolean) => {
    guard.current = confirm;
    approved.current = null;
    const warn = (event: BeforeUnloadEvent) => {
      if (guard.current === confirm) event.preventDefault();
    };
    const clearConfirmed = () => {
      if (approved.current?.guard === confirm) approved.current = null;
    };
    // Next.js Back/Forward is frequently a same-document traversal, so
    // beforeunload alone only protects browser navigations to a new document.
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const onTraverse = (raw: Event) => {
      const event = raw as HistoryTraversal;
      if (guard.current !== confirm || event.navigationType !== 'traverse' ||
          !event.cancelable || !event.destination.sameDocument || event.destination.url === window.location.href) return;
      if (!confirm()) event.preventDefault();
    };
    navigation?.addEventListener('navigate', onTraverse);
    window.addEventListener('beforeunload', warn);
    window.addEventListener('input', clearConfirmed, true);
    return () => {
      navigation?.removeEventListener('navigate', onTraverse);
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('input', clearConfirmed, true);
      if (guard.current === confirm) guard.current = null;
      if (approved.current?.guard === confirm) approved.current = null;
    };
  }, []);
  const confirmDeparture = useCallback((href?: string) => {
    if (href && new URL(href, window.location.href).href === window.location.href) return true;
    return guard.current?.() ?? true;
  }, []);
  const beginNavigation = useCallback((href: string) => {
    const current = guard.current;
    if (new URL(href, window.location.href).href === window.location.href) return null;
    if (!current) return () => {};
    if (approved.current?.guard !== current && !current()) return null;
    const intent = { guard: current };
    approved.current = intent;
    return () => { if (approved.current === intent) approved.current = null; };
  }, []);
  const isGuarded = useCallback(() => guard.current !== null, []);
  const releaseDocument = useCallback(() => {
    guard.current = null;
    approved.current = null;
  }, []);
  const value = useMemo(() => ({ register, confirmDeparture, beginNavigation, isGuarded, releaseDocument }), [register, confirmDeparture, beginNavigation, isGuarded, releaseDocument]);
  return <DepartureContext.Provider value={value}>{children}</DepartureContext.Provider>;
}

export function usePracticeDeparture() {
  return useContext(DepartureContext);
}

export function usePracticeDepartureGuard(dirty: boolean, confirm: () => boolean) {
  const register = useContext(DepartureContext)?.register;
  useLayoutEffect(() => {
    if (dirty) return register?.(confirm);
  }, [dirty, confirm, register]);
}
