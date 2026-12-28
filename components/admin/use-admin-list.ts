import { useCallback, useEffect, useRef, useState } from 'react';

import { workspaceNavigationEvent } from '@/components/ui/workspace-link';
import { useSearchParams } from 'next/navigation';
import { adminListRequest, readAdminListView } from '@/lib/admin/list-view';

const LAST_PAGE = 400;
type View = ReturnType<typeof readAdminListView>;

export type AdminListSeed<Row> = { rows: Row[]; more: boolean; view: View };

export function useAdminList<Row>(resource: 'students' | 'dictations', initial: AdminListSeed<Row>) {
  const url = useSearchParams();
  const view = url ? readAdminListView(url) : initial.view;
  const { page, status, category } = view;
  const committed = view.query;
  const [draft, setDraft] = useState<{ committed: string; value: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const initialScope = adminListRequest(initial.view).toString();
  const scope = adminListRequest(view).toString();
  const key = JSON.stringify([scope, revision]);
  const [settled, setSettled] = useState<{
    key: string;
    scope: string;
    rows: Row[];
    more: boolean;
    error?: string;
  }>(() => ({ ...initial, scope: initialScope, key: JSON.stringify([initialScope, 0]) }));
  const seeded = useRef(true);
  const activeRequest = useRef<AbortController | null>(null);
  const reload = () => {
    activeRequest.current?.abort();
    setRevision(value => value + 1);
  };
  const changeView = useCallback((change: Partial<View>, replace = false) => {
    const target = new URL(window.location.href);
    const next = { ...readAdminListView(target.searchParams), ...change };
    for (const [key, value] of Object.entries({ q: next.query, status: next.status, category: next.category, page: next.page > 1 ? String(next.page) : '' })) {
      if (value) target.searchParams.set(key, value);
      else target.searchParams.delete(key);
    }
    if (target.href !== window.location.href) {
      if (replace) window.history.replaceState(null, '', target);
      else window.history.pushState(null, '', target);
    }
  }, []);
  const query = draft?.committed === committed ? draft.value : committed;
  useEffect(() => {
    if (query.trim() === committed) return;
    const original = window.location.href;
    const timer = window.setTimeout(() => {
      if (window.location.href === original) {
        changeView({ query: query.trim().slice(0, 200), page: 1 });
        setDraft(null);
      }
    }, 250);
    const cancel = () => window.clearTimeout(timer);
    window.addEventListener(workspaceNavigationEvent, cancel);
    return () => {
      cancel();
      window.removeEventListener(workspaceNavigationEvent, cancel);
    };
  }, [query, committed, changeView]);

  useEffect(() => {
    if (seeded.current && key === JSON.stringify([initialScope, 0])) {
      if (initial.view.page > 1 && !initial.rows.length) changeView({ page: 1 }, true);
      return;
    }
    seeded.current = false;

    const controller = new AbortController();
    activeRequest.current = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/admin/${resource}?${scope}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
        if (!response.ok) {
          const message = response.status === 401 ? 'Session ended. Sign in again.'
            : response.status === 403 ? 'Administrator access denied.'
            : response.status === 429 ? 'Too many requests. Wait before retrying.'
            : `Could not load ${resource}. Try again.`;
          if (!controller.signal.aborted) setSettled({ key, scope, rows: [], more: false, error: message });
          return;
        }
        const data = await response.json();
        if (!Array.isArray(data?.[resource]) || typeof data?.page?.hasMore !== 'boolean') throw new TypeError();
        if (!controller.signal.aborted && adminListRequest(readAdminListView(new URLSearchParams(window.location.search))).toString() === scope) {
          if (page > 1 && data[resource].length === 0) {
            changeView({ page: 1 }, true);
            return;
          }
          setSettled({ key, scope, rows: data[resource], more: data.page.hasMore });
        }
      } catch {
        if (!controller.signal.aborted) {
          setSettled({ key, scope, rows: [], more: false, error: `Failed to load ${resource}.` });
        }
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (activeRequest.current === controller) activeRequest.current = null;
    };
  }, [key, scope, page, resource, initialScope, initial.view.page, initial.rows.length, changeView]);

  const current = settled?.scope === scope ? settled : undefined;
  return {
    query,
    status,
    category,
    changeCategory(value: string) { changeView({ category: value, query: query.trim().slice(0, 200), page: 1 }); setDraft(null); },
    changeStatus(value: string) { changeView({ status: value, query: query.trim().slice(0, 200), page: 1 }); setDraft(null); },
    changeQuery(value: string) { setDraft({ committed, value }); },
    page,
    setPage(value: number) {
      const text = query.trim().slice(0, 200);
      changeView({ query: text, page: text === committed ? value : 1 });
      setDraft(null);
    },
    rows: current?.rows ?? [],
    more: Boolean(current?.more && page < LAST_PAGE),
    loading: !current,
    refreshing: Boolean(current && current.key !== key),
    error: current?.error,
    reload,
    updateConfirmed(update: (row: Row) => Row) {
      // Never apply a late mutation response to another filter or revision.
      setSettled(entry => entry.key === key ? { ...entry, rows: entry.rows.map(update) } : entry);
      reload();
    },
    removeConfirmed(predicate: (row: Row) => boolean) {
      setSettled(entry => entry && { ...entry, rows: entry.rows.filter(row => !predicate(row)) });
      reload();
    },
  };
}
