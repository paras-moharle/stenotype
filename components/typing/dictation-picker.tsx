import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { dictationMetadata, type DictationMetadata } from '@/lib/dictation-catalog';
import { cn } from '@/lib/utils';

type Page = { items: DictationMetadata[]; hasMore: boolean };

export function DictationPicker({ selectedId, onSelect, onClose }: {
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [request, setRequest] = useState({ page: 1, retry: 0 });
  const [result, setResult] = useState<{ key: object; query: string; data: Page | null }>();
  const [active, setActive] = useState(-1);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const current = result?.key === request && result.query === query ? result : undefined;
  const items = current?.data?.items ?? [];
  const activeId = items[active] ? `${listId}-${active}` : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, page: String(request.page) });
        const response = await fetch('/api/dictations?' + params, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        });
        if (!response.ok) throw new Error('Catalog unavailable');
        const data: Page = await response.json();
        if (!controller.signal.aborted) {
          setActive(Math.max(0, data.items.findIndex(item => item.id === selectedId)));
          setResult({ key: request, query, data });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ key: request, query, data: null });
      }
    }, query ? 220 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, query, selectedId]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || items.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(index => Math.min(items.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter' && items[active]) {
      event.preventDefault();
      onSelect(items[active].id);
    }
  }

  function goToPage(page: number) {
    setRequest({ page, retry: 0 });
    input.current?.focus();
  }

  return (
    <Modal title="Select dictation" onClose={onClose} className="max-w-xl">
      <div className="space-y-3 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Select dictation</h2>
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" aria-hidden />
          <input ref={input} type="search" className="field w-full pl-9"
            role="combobox" aria-label="Search published dictations" aria-autocomplete="list"
            aria-expanded={true} aria-controls={listId} aria-activedescendant={activeId}
            placeholder="Search by title or category" maxLength={120} value={query}
            onChange={event => { setQuery(event.target.value); setRequest({ page: 1, retry: 0 }); }}
            onKeyDown={handleKey} />
        </div>
        {!current && <p className="text-sm text-muted-foreground" role="status">Loading dictations…</p>}
        {current?.data === null && <p role="alert" className="text-sm">
          Could not load dictations. <button className="underline" onClick={() => setRequest(value => ({ ...value, retry: value.retry + 1 }))}>Try again</button>
        </p>}
        {current?.data && !items.length && <p className="text-sm text-muted-foreground" role="status">No matching dictations.</p>}
        <ul id={listId} role="listbox" aria-label="Published dictations"
          className="max-h-[min(20rem,45dvh)] space-y-1 overflow-y-auto">
          {items.map((item, index) => (
            <li key={item.id} id={`${listId}-${index}`} role="option" aria-selected={item.id === selectedId}
              className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-transparent px-3 py-2 text-sm hover:bg-muted',
                index === active && 'border-border bg-muted')}
              onPointerDown={event => { if (event.pointerType === 'mouse') event.preventDefault(); }}
              onClick={() => onSelect(item.id)}>
              <span className="min-w-0">
                <span className="block break-words font-medium">{item.title}</span>
                <span className="block text-xs text-muted-foreground">{dictationMetadata(item, true)}</span>
              </span>
              {item.id === selectedId && <Check className="size-4 shrink-0" aria-hidden />}
            </li>
          ))}
        </ul>
        {(request.page > 1 || current?.data?.hasMore) && <div className="flex justify-between gap-2">
          <Button variant="outline" size="sm" disabled={request.page === 1} onClick={() => goToPage(request.page - 1)}>Previous</Button>
          <Button variant="outline" size="sm" disabled={!current?.data?.hasMore} onClick={() => goToPage(request.page + 1)}>Next</Button>
        </div>}
      </div>
    </Modal>
  );
}
