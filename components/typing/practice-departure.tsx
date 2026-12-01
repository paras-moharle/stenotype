'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';

type Departure = {
  register: (confirm: () => boolean) => () => void;
  confirmDeparture: (href?: string) => boolean;
  releaseDocument: () => void;
};

interface HistoryTraversal extends Event {
  navigationType: string;
  destination: { sameDocument: boolean; url: string };
}

const DepartureContext = createContext<Departure | null>(null);

export function PracticeDepartureProvider({ children }: { children: ReactNode }) {
  const guard = useRef<(() => boolean) | null>(null);
  const register = useCallback((confirm: () => boolean) => {
    guard.current = confirm;
    const warn = (event: BeforeUnloadEvent) => {
      if (guard.current === confirm) event.preventDefault();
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
    return () => {
      navigation?.removeEventListener('navigate', onTraverse);
      window.removeEventListener('beforeunload', warn);
      if (guard.current === confirm) guard.current = null;
    };
  }, []);
  const confirmDeparture = useCallback((href?: string) => {
    if (href && new URL(href, window.location.href).href === window.location.href) return true;
    return guard.current?.() ?? true;
  }, []);
  const releaseDocument = useCallback(() => { guard.current = null; }, []);
  const value = useMemo(() => ({ register, confirmDeparture, releaseDocument }), [register, confirmDeparture, releaseDocument]);
  return <DepartureContext.Provider value={value}>{children}</DepartureContext.Provider>;
}

export function usePracticeDeparture() {
  return useContext(DepartureContext);
}

export function usePracticeDepartureGuard(dirty: boolean, confirm: () => boolean) {
  const register = useContext(DepartureContext)?.register;
  useEffect(() => {
    if (dirty) return register?.(confirm);
  }, [dirty, confirm, register]);
}
