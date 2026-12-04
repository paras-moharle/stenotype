import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const MAX_CUSTOM_PASSAGES = 5;
export type CustomPassage = { id: number; text: string; words: number };

export function CustomQueue({ passages, selected, blind, onSelect, onAdd, onEdit, onMove, onRemove }: {
  passages: CustomPassage[];
  selected: number | null;
  blind: boolean;
  onSelect: (id: number) => void;
  onAdd: () => void;
  onEdit: (id: number) => void;
  onMove: (id: number, step: -1 | 1) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <section aria-label="Custom passage queue" className="panel space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Custom passages <span className="text-sm font-normal text-muted-foreground">{passages.length}/{MAX_CUSTOM_PASSAGES}</span></h2>
        <Button variant="outline" size="sm" disabled={passages.length >= MAX_CUSTOM_PASSAGES} onClick={onAdd} className="gap-1.5">
          <Plus className="size-4" aria-hidden /> Add passage
        </Button>
      </div>
      <ol className="max-h-44 space-y-2 overflow-y-auto overscroll-contain sm:max-h-60">
        {passages.map(({ id, text, words }, index) => {
          const active = id === selected;
          const label = `passage ${index + 1}`;
          return (
            <li key={id} className={cn('flex flex-wrap items-center justify-between gap-1 rounded-lg border p-1.5',
              active && 'border-brand/40 bg-brand-soft')}>
              <button type="button" aria-label={`Select ${label}`} aria-pressed={active}
                className="min-w-0 flex-1 basis-28 rounded-md sm:basis-48 px-2 py-1 text-left hover:bg-muted"
                onClick={() => onSelect(id)}>
                <span className="block text-xs font-medium text-muted-foreground">{index + 1}. {words} words</span>
                <span className="block truncate text-sm font-medium">{active && blind ? 'Reference hidden' : text}</span>
              </button>
              <div className="flex items-center">
                <Button variant="ghost" size="sm" aria-label={`Edit ${label}`} onClick={() => onEdit(id)}>Edit</Button>
                <Button variant="ghost" size="icon" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(id, -1)}><ArrowUp className="size-4" aria-hidden /></Button>
                <Button variant="ghost" size="icon" aria-label={`Move ${label} down`} disabled={index === passages.length - 1} onClick={() => onMove(id, 1)}><ArrowDown className="size-4" aria-hidden /></Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={() => onRemove(id)}><Trash2 className="size-4" aria-hidden /></Button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
